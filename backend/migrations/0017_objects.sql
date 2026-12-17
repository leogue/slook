-- Private S3 data plane. A key is always derived from (org_id,id), never user input.
CREATE TABLE slook.file_object (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    id uuid NOT NULL,
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
    digest bytea NOT NULL CHECK (octet_length(digest)=32),
    state text NOT NULL CHECK (state IN ('pending','ready','garbage')),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
    PRIMARY KEY (org_id,id),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE UNIQUE INDEX one_file_per_message ON slook.file_object(org_id,message_id) WHERE state<>'garbage';
CREATE INDEX file_cleanup ON slook.file_object(org_id,expires_at) WHERE state<>'ready';
ALTER TABLE slook.file_object ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.file_object FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.file_object AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.file_object TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY visible_file ON slook.file_object FOR SELECT TO slook_app USING (
    state='ready' AND EXISTS (SELECT FROM slook.message m WHERE (m.org_id,m.conversation_id,m.id)=
        (file_object.org_id,file_object.conversation_id,file_object.message_id) AND m.body IS NOT NULL)
);
GRANT SELECT ON slook.file_object TO slook_app;

CREATE FUNCTION slook.file_info(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object('id',id,'bytes',size_bytes,'sha256',encode(digest,'hex'))
    FROM slook.file_object WHERE org_id=o AND conversation_id=c AND message_id=mid AND state='ready';
$$;

CREATE FUNCTION slook.change_file(o uuid,w uuid,c uuid,mid uuid,f uuid,op text,n integer,hash bytea) RETURNS uuid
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
        INSERT INTO slook.file_object(org_id,conversation_id,message_id,id,size_bytes,digest,state) VALUES(o,c,mid,f,n,hash,'pending');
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

-- If deletion races an upload, keep its original grace period before attempting cleanup.
CREATE FUNCTION slook.queue_file_removal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    UPDATE slook.file_object SET state='garbage',expires_at=CASE WHEN state='ready' THEN clock_timestamp() ELSE expires_at END
        WHERE org_id=NEW.org_id AND message_id=NEW.id AND state<>'garbage';
    RETURN NEW;
END $$;
CREATE TRIGGER queue_file_removal AFTER UPDATE OF body ON slook.message FOR EACH ROW WHEN (NEW.body IS NULL) EXECUTE FUNCTION slook.queue_file_removal();

-- Only irreversible tombstones may be handed to the S3 deletion adapter.
CREATE FUNCTION slook.collect_files(o uuid,w uuid,ack uuid) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM slook.lock_actor(o,w);
    IF ack IS NOT NULL THEN
        DELETE FROM slook.file_object WHERE org_id=o AND id=ack AND state='garbage' AND expires_at<=clock_timestamp();
        RETURN;
    END IF;
    RETURN QUERY WITH candidates AS (
        SELECT f.id FROM slook.file_object f JOIN slook.conversation c ON (c.org_id,c.id)=(f.org_id,f.conversation_id)
        WHERE f.org_id=o AND c.workspace_id=w AND f.state<>'ready' AND f.expires_at<=clock_timestamp()
        ORDER BY f.expires_at LIMIT 8 FOR UPDATE OF f SKIP LOCKED
    ) UPDATE slook.file_object f SET state='garbage' FROM candidates k WHERE f.org_id=o AND f.id=k.id RETURNING f.id;
END $$;
REVOKE ALL ON FUNCTION slook.file_info,slook.change_file,slook.collect_files FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.file_info,slook.change_file,slook.collect_files TO slook_app;
