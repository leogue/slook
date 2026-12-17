-- message_views ran every nested policy (message, conversation, workspace, membership,
-- principal, account) once per detail row: about 0.75 s for a page of ten messages.
-- message_details checks the reader's access to the conversation once, with the same
-- conditions as those policies, then reads the details without re-checking each row.
-- It authorizes itself: calling it directly gives nothing more than message_views.
CREATE FUNCTION slook.message_details(o uuid,c uuid,ids uuid[]) RETURNS TABLE(id uuid,view jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    WITH reader AS (
        -- Same chain as the policies: own active account, active human principal,
        -- active organization, active membership of the conversation's workspace.
        SELECT p.id FROM identity.account a
        JOIN slook.principal p ON p.account_id=a.id AND p.org_id=o
        JOIN slook.organization t ON t.org_id=o
        JOIN slook.conversation cv ON cv.org_id=o AND cv.id=c
        JOIN slook.workspace_membership m ON (m.org_id,m.workspace_id,m.principal_id)=(o,cv.workspace_id,p.id)
        WHERE a.id=NULLIF(current_setting('slook.account_id',true),'')::uuid
          AND o=NULLIF(current_setting('slook.org_id',true),'')::uuid
          AND a.state='active' AND p.kind='human' AND p.state='active' AND t.state='active'
          AND m.state='active' AND cv.deleted_at IS NULL
          -- visible_channels and guest_boundary: a public channel for a non-guest,
          -- otherwise a participation.
          AND ((cv.kind='public_channel' AND NOT p.guest)
            OR EXISTS(SELECT FROM slook.participant x WHERE x.org_id=o AND x.conversation_id=c AND x.principal_id=p.id)))
    SELECT m.id,jsonb_build_object(
        'reactions',(SELECT coalesce(jsonb_object_agg(emoji,total),'{}'::jsonb) FROM (SELECT r.emoji,count(*) AS total
            FROM slook.reaction r WHERE r.org_id=o AND r.conversation_id=c AND r.message_id=m.id GROUP BY r.emoji) counts),
        'reacted',ARRAY(SELECT r.emoji FROM slook.reaction r WHERE r.org_id=o AND r.conversation_id=c AND r.message_id=m.id
            AND r.principal_id=reader.id ORDER BY r.emoji),
        -- The policies of these tables hide what belongs to a deleted message.
        'attachment',(SELECT jsonb_build_object('id',a.id,'bytes',octet_length(a.content),'sha256',encode(a.digest,'hex'))
            FROM slook.attachment a WHERE a.org_id=o AND a.conversation_id=c AND a.message_id=m.id AND m.body IS NOT NULL),
        'file',(SELECT jsonb_build_object('id',f.id,'bytes',f.size_bytes,'sha256',encode(f.digest,'hex'))
            FROM slook.file_object f WHERE f.org_id=o AND f.conversation_id=c AND f.message_id=m.id AND f.state='ready'
            AND m.body IS NOT NULL),
        -- Only a flag: whether the quoted source is visible is left to the reader's policies.
        'quoted',m.body IS NOT NULL AND EXISTS(SELECT FROM slook.message_reference x WHERE x.org_id=o
            AND x.conversation_id=c AND x.message_id=m.id),
        'mention_channel',m.body IS NOT NULL AND m.mention_channel,
        'mentions',ARRAY(SELECT n.principal_id FROM slook.mention n WHERE n.org_id=o AND n.conversation_id=c AND n.message_id=m.id
            AND m.body IS NOT NULL ORDER BY n.principal_id),
        'pinned',m.body IS NOT NULL AND EXISTS(SELECT FROM slook.pin x WHERE x.org_id=o AND x.conversation_id=c AND x.message_id=m.id),
        'saved',EXISTS(SELECT FROM slook.bookmark b WHERE b.org_id=o AND b.conversation_id=c AND b.message_id=m.id
            AND b.principal_id=reader.id),
        'thread',CASE WHEN NOT EXISTS(SELECT FROM slook.message first WHERE first.org_id=o AND first.conversation_id=c
                AND first.thread_id=m.thread_id AND first.seq<m.seq) THEN
            (SELECT jsonb_build_object('reply_count',count(*),'last_reply_at',(array_agg(r.created_at ORDER BY r.seq DESC))[1],
                'author_ids',ARRAY(SELECT w.author_id FROM slook.message w WHERE w.org_id=o AND w.conversation_id=c
                    AND w.thread_id=m.thread_id AND w.seq>m.seq AND w.body IS NOT NULL
                    GROUP BY w.author_id ORDER BY max(w.seq) DESC LIMIT 3))
            FROM slook.message r WHERE r.org_id=o AND r.conversation_id=c AND r.thread_id=m.thread_id
                AND r.seq>m.seq AND r.body IS NOT NULL) END)
    FROM reader JOIN slook.message m ON m.org_id=o AND m.conversation_id=c AND m.id=ANY(ids);
$$;
REVOKE ALL ON FUNCTION slook.message_details FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.message_details TO slook_app;

-- Same contract. The ids still go through the reader's policies first. A quote is read
-- under them too, and only for a message that has one: the policy on its source can span
-- the whole organization and costs tens of milliseconds even when nothing matches.
-- PL/pgSQL keeps these plans for the session; a SQL function planned them on every call.
CREATE OR REPLACE FUNCTION slook.message_views(o uuid,c uuid,ids uuid[]) RETURNS TABLE(id uuid,view jsonb) LANGUAGE plpgsql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
#variable_conflict use_column
DECLARE
    visible uuid[];
    detail record;
    quote jsonb;
BEGIN
    visible:=ARRAY(SELECT m.id FROM slook.message m WHERE m.org_id=o AND m.conversation_id=c AND m.id=ANY(ids));
    FOR detail IN SELECT d.id,d.view FROM slook.message_details(o,c,visible) d LOOP
        quote:=NULL;
        IF (detail.view->>'quoted')::boolean THEN
            SELECT jsonb_build_object('kind',x.kind,'channel_id',x.source_channel,'message_id',x.source_id,
                'version',x.source_version) INTO quote
                FROM slook.message_reference x WHERE x.org_id=o AND x.conversation_id=c AND x.message_id=detail.id;
        END IF;
        id:=detail.id;
        view:=(detail.view-'quoted')||jsonb_build_object('reference',quote);
        RETURN NEXT;
    END LOOP;
END $$;
