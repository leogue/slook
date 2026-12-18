-- What a file is and how it is shown. The type is decided by the server from the bytes
-- (slook_domain::file); the name is the one given at upload, checked, display only.
ALTER TABLE slook.file_object
    ADD COLUMN name text NOT NULL DEFAULT '' CHECK(length(name)<=200
        AND name !~ '[[:cntrl:]/\\\u202a-\u202e\u2066-\u2069]'),
    ADD COLUMN media_type text NOT NULL DEFAULT 'application/octet-stream' CHECK(media_type IN
        ('application/pdf','image/png','image/jpeg','image/gif','image/webp','application/zip','text/plain','application/octet-stream')),
    -- First page of a PDF as a PNG, rendered by the isolated PDFium service on first view.
    ADD COLUMN preview bytea CHECK(preview IS NULL OR (octet_length(preview)<=1048576
        AND substr(preview,1,8)='\x89504e470d0a1a0a'::bytea));

DROP FUNCTION slook.change_file(uuid,uuid,uuid,uuid,uuid,text,integer,bytea);
CREATE FUNCTION slook.change_file(o uuid,w uuid,c uuid,mid uuid,f uuid,op text,n integer,hash bytea,label text,kind text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; v bigint; pos bigint; old_file slook.file_object;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT version INTO v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND author_id=actor AND body IS NOT NULL;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO old_file FROM slook.file_object WHERE org_id=o AND message_id=mid AND state<>'garbage' FOR UPDATE;
    IF op='reserve' THEN
        IF old_file.state='ready' AND old_file.digest=hash AND old_file.size_bytes=n THEN RETURN old_file.id; END IF;
        IF old_file.state='pending' AND old_file.expires_at<=clock_timestamp() THEN
            UPDATE slook.file_object SET state='garbage' WHERE org_id=o AND id=old_file.id;
        ELSIF old_file.id IS NOT NULL THEN RAISE SQLSTATE 'SL409'; END IF;
        INSERT INTO slook.file_object(org_id,conversation_id,message_id,id,size_bytes,digest,state,name,media_type)
            VALUES(o,c,mid,f,n,hash,'pending',coalesce(label,''),coalesce(kind,'application/octet-stream'));
        RETURN f;
    ELSIF op='commit' AND old_file.id=f AND old_file.state='pending' AND old_file.expires_at>clock_timestamp() THEN
        UPDATE slook.file_object SET state='ready' WHERE org_id=o AND id=f;
    ELSIF op='delete' AND old_file.id=f AND old_file.state='ready' THEN
        UPDATE slook.file_object SET state='garbage',expires_at=clock_timestamp() WHERE org_id=o AND id=f;
    ELSE RAISE insufficient_privilege; END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v,'attachment');
    INSERT INTO slook.outbox VALUES(o,c,pos);
    RETURN f;
END $$;
REVOKE ALL ON FUNCTION slook.change_file FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.change_file TO slook_app;

CREATE OR REPLACE FUNCTION slook.file_info(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object('id',id,'bytes',size_bytes,'sha256',encode(digest,'hex'),'name',name,'media_type',media_type)
    FROM slook.file_object WHERE org_id=o AND conversation_id=c AND message_id=mid AND state='ready';
$$;

-- Keeps the first preview only. The caller must be able to read the conversation, as for
-- message_details, and the file must be a ready PDF of a live message.
CREATE FUNCTION slook.keep_preview(o uuid,w uuid,c uuid,mid uuid,f uuid,png bytea) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation cv JOIN slook.principal p ON p.org_id=o AND p.id=actor
        WHERE cv.org_id=o AND cv.workspace_id=w AND cv.id=c AND cv.deleted_at IS NULL
          AND ((cv.kind='public_channel' AND NOT p.guest)
            OR EXISTS(SELECT FROM slook.participant x WHERE x.org_id=o AND x.conversation_id=c AND x.principal_id=actor));
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    UPDATE slook.file_object fo SET preview=png
        FROM slook.message m
        WHERE fo.org_id=o AND fo.conversation_id=c AND fo.message_id=mid AND fo.id=f AND fo.state='ready'
          AND fo.media_type='application/pdf' AND fo.preview IS NULL
          AND (m.org_id,m.conversation_id,m.id)=(o,c,mid) AND m.body IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION slook.keep_preview FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.keep_preview TO slook_app;

CREATE OR REPLACE FUNCTION slook.message_details(o uuid,c uuid,ids uuid[]) RETURNS TABLE(id uuid,view jsonb)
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
        'file',(SELECT jsonb_build_object('id',f.id,'bytes',f.size_bytes,'sha256',encode(f.digest,'hex'),
                'name',f.name,'media_type',f.media_type)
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
