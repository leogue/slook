-- Reading state needed by a client to draw a timeline without one request per row.
CREATE OR REPLACE FUNCTION slook.message_tools(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object(
        'reference',(SELECT jsonb_build_object('kind',kind,'channel_id',source_channel,'message_id',source_id,'version',source_version)
            FROM slook.message_reference WHERE org_id=o AND conversation_id=c AND message_id=mid),
        'mention_channel',EXISTS(SELECT FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL AND mention_channel),
        'mentions',ARRAY(SELECT principal_id FROM slook.mention WHERE org_id=o AND conversation_id=c AND message_id=mid ORDER BY principal_id),
        'pinned',EXISTS(SELECT FROM slook.pin WHERE org_id=o AND conversation_id=c AND message_id=mid),
        'saved',EXISTS(SELECT FROM slook.bookmark WHERE org_id=o AND conversation_id=c AND message_id=mid),
        -- workspace_membership only exposes the reader's own row.
        'reacted',ARRAY(SELECT r.emoji FROM slook.reaction r WHERE r.org_id=o AND r.conversation_id=c AND r.message_id=mid
            AND EXISTS(SELECT FROM slook.workspace_membership me WHERE me.org_id=o AND me.principal_id=r.principal_id) ORDER BY r.emoji),
        -- Only the first message of a thread carries its summary; a reply has NULL.
        'thread',(SELECT jsonb_build_object(
                'reply_count',(SELECT count(*) FROM slook.message r WHERE r.org_id=o AND r.conversation_id=c
                    AND r.thread_id=root.thread_id AND r.seq>root.seq AND r.body IS NOT NULL),
                'last_reply_at',(SELECT r.created_at FROM slook.message r WHERE r.org_id=o AND r.conversation_id=c
                    AND r.thread_id=root.thread_id AND r.seq>root.seq AND r.body IS NOT NULL ORDER BY r.seq DESC LIMIT 1),
                'author_ids',ARRAY(SELECT r.author_id FROM slook.message r WHERE r.org_id=o AND r.conversation_id=c
                    AND r.thread_id=root.thread_id AND r.seq>root.seq AND r.body IS NOT NULL
                    GROUP BY r.author_id ORDER BY max(r.seq) DESC LIMIT 3))
            FROM slook.message root WHERE root.org_id=o AND root.conversation_id=c AND root.id=mid
                AND NOT EXISTS(SELECT FROM slook.message first WHERE first.org_id=o AND first.conversation_id=c
                    AND first.thread_id=root.thread_id AND first.seq<root.seq)));
$$;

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
