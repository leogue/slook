-- Reading state needed by a client to draw a timeline without one request per row.
-- One call for a whole page: every table starts its row level security checks once, not
-- once per message. Callers give identifiers; only the visible ones come back.
DROP FUNCTION slook.message_tools(uuid,uuid,uuid);
CREATE FUNCTION slook.message_views(o uuid,c uuid,ids uuid[]) RETURNS TABLE(id uuid,view jsonb) LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT m.id,jsonb_build_object(
        'reactions',(SELECT coalesce(jsonb_object_agg(emoji,total),'{}'::jsonb) FROM (SELECT r.emoji,count(*) AS total
            FROM slook.reaction r WHERE r.org_id=o AND r.conversation_id=c AND r.message_id=m.id GROUP BY r.emoji) counts),
        -- workspace_membership only exposes the reader's own row.
        'reacted',ARRAY(SELECT r.emoji FROM slook.reaction r WHERE r.org_id=o AND r.conversation_id=c AND r.message_id=m.id
            AND EXISTS(SELECT FROM slook.workspace_membership me WHERE me.org_id=o AND me.principal_id=r.principal_id) ORDER BY r.emoji),
        'attachment',(SELECT jsonb_build_object('id',a.id,'bytes',octet_length(a.content),'sha256',encode(a.digest,'hex'))
            FROM slook.attachment a WHERE a.org_id=o AND a.conversation_id=c AND a.message_id=m.id),
        'file',(SELECT jsonb_build_object('id',f.id,'bytes',f.size_bytes,'sha256',encode(f.digest,'hex'))
            FROM slook.file_object f WHERE f.org_id=o AND f.conversation_id=c AND f.message_id=m.id AND f.state='ready'),
        'reference',(SELECT jsonb_build_object('kind',x.kind,'channel_id',x.source_channel,'message_id',x.source_id,'version',x.source_version)
            FROM slook.message_reference x WHERE x.org_id=o AND x.conversation_id=c AND x.message_id=m.id),
        'mention_channel',m.body IS NOT NULL AND m.mention_channel,
        'mentions',ARRAY(SELECT n.principal_id FROM slook.mention n WHERE n.org_id=o AND n.conversation_id=c AND n.message_id=m.id ORDER BY n.principal_id),
        'pinned',EXISTS(SELECT FROM slook.pin x WHERE x.org_id=o AND x.conversation_id=c AND x.message_id=m.id),
        'saved',EXISTS(SELECT FROM slook.bookmark b WHERE b.org_id=o AND b.conversation_id=c AND b.message_id=m.id),
        -- Only the first message of a thread carries its summary; a reply has NULL.
        'thread',CASE WHEN NOT EXISTS(SELECT FROM slook.message first WHERE first.org_id=o AND first.conversation_id=c
                AND first.thread_id=m.thread_id AND first.seq<m.seq) THEN
            (SELECT jsonb_build_object('reply_count',count(*),'last_reply_at',(array_agg(r.created_at ORDER BY r.seq DESC))[1],
                'author_ids',ARRAY(SELECT w.author_id FROM slook.message w WHERE w.org_id=o AND w.conversation_id=c
                    AND w.thread_id=m.thread_id AND w.seq>m.seq AND w.body IS NOT NULL
                    GROUP BY w.author_id ORDER BY max(w.seq) DESC LIMIT 3))
            FROM slook.message r WHERE r.org_id=o AND r.conversation_id=c AND r.thread_id=m.thread_id
                AND r.seq>m.seq AND r.body IS NOT NULL) END)
    FROM slook.message m WHERE m.org_id=o AND m.conversation_id=c AND m.id=ANY(ids);
$$;
REVOKE ALL ON FUNCTION slook.message_views FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.message_views TO slook_app;

-- Routing hint, never an authorization: which organizations to ask after login.
-- Each one still checks the person's state and memberships under its own RLS.
CREATE TABLE identity.account_organization (
    account_id uuid NOT NULL REFERENCES identity.account, org_id uuid NOT NULL REFERENCES slook.organization,
    PRIMARY KEY(account_id,org_id)
);
ALTER TABLE identity.account_organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.account_organization FORCE ROW LEVEL SECURITY;
CREATE POLICY manage_links ON identity.account_organization TO slook_migrator USING(true) WITH CHECK(true);
CREATE POLICY own_links ON identity.account_organization FOR SELECT TO slook_app
    USING(account_id=NULLIF(current_setting('slook.account_id',true),'')::uuid);
GRANT SELECT ON identity.account_organization TO slook_app;
CREATE FUNCTION slook.link_account() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    INSERT INTO identity.account_organization VALUES(NEW.account_id,NEW.org_id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER link_account AFTER INSERT OR UPDATE OF account_id ON slook.principal
    FOR EACH ROW WHEN(NEW.account_id IS NOT NULL) EXECUTE FUNCTION slook.link_account();
-- Backfill across tenants: only the owner, only inside this transaction.
ALTER TABLE slook.principal NO FORCE ROW LEVEL SECURITY;
INSERT INTO identity.account_organization SELECT account_id,org_id FROM slook.principal WHERE account_id IS NOT NULL;
ALTER TABLE slook.principal FORCE ROW LEVEL SECURITY;
