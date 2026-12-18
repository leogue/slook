-- Files up to 1 GiB (ADR-018). Up to 8 MiB, one PUT as before. Above, the client sends
-- 8 MiB parts that the API forwards to an S3 multipart upload; the content is only known,
-- hashed and checked once the upload completes, so a reservation has no digest until then.
ALTER TABLE slook.file_object DROP CONSTRAINT file_object_size_bytes_check;
ALTER TABLE slook.file_object ADD CONSTRAINT file_object_size_bytes_check CHECK (size_bytes BETWEEN 1 AND 1073741824);
ALTER TABLE slook.file_object ALTER COLUMN digest DROP NOT NULL;
-- Identifier S3 gives the multipart upload, needed to send parts, complete or abort it.
ALTER TABLE slook.file_object ADD COLUMN upload_id text CHECK (length(upload_id)<=1024 AND upload_id ~ '^[!-~]+$');
ALTER TABLE slook.file_object ADD CONSTRAINT known_content CHECK (digest IS NOT NULL OR state<>'ready');

CREATE OR REPLACE FUNCTION slook.change_file(o uuid,w uuid,c uuid,mid uuid,f uuid,op text,n integer,hash bytea,label text,kind text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; v bigint; pos bigint; same slook.file_object; target slook.file_object;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    -- Locks the message: concurrent uploads to it are counted one after the other.
    SELECT version INTO v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND author_id=actor
        AND body IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF op='reserve' THEN
        -- Expired reservations free their place first.
        UPDATE slook.file_object SET state='garbage' WHERE org_id=o AND message_id=mid AND state='pending'
            AND expires_at<=clock_timestamp();
        IF hash IS NOT NULL THEN
            SELECT * INTO same FROM slook.file_object WHERE org_id=o AND message_id=mid AND digest=hash AND state<>'garbage';
            IF same.state='ready' AND same.size_bytes=n THEN RETURN same.id; END IF;
            -- The same content still on its way, or a digest collision: let the client retry.
            IF same.id IS NOT NULL THEN RAISE SQLSTATE 'SL409'; END IF;
        END IF;
        IF (SELECT count(*) FROM slook.file_object WHERE org_id=o AND message_id=mid AND state<>'garbage')>=10 THEN
            RAISE SQLSTATE 'SL422';
        END IF;
        -- Without a digest, a multipart upload: it stays open while parts keep coming.
        INSERT INTO slook.file_object(org_id,conversation_id,message_id,id,size_bytes,digest,state,name,media_type,expires_at)
            VALUES(o,c,mid,f,n,hash,'pending',coalesce(label,''),coalesce(kind,'application/octet-stream'),
                clock_timestamp()+CASE WHEN hash IS NULL THEN interval '30 minutes' ELSE interval '10 minutes' END);
        RETURN f;
    END IF;
    SELECT * INTO target FROM slook.file_object WHERE org_id=o AND message_id=mid AND id=f FOR UPDATE;
    IF op='commit' AND target.state='pending' AND target.expires_at>clock_timestamp()
        AND (target.digest IS NULL)=(hash IS NOT NULL) THEN
        IF hash IS NOT NULL THEN
            -- The same content is already on the message: keep that one, release this copy.
            SELECT * INTO same FROM slook.file_object WHERE org_id=o AND message_id=mid AND digest=hash AND state<>'garbage';
            IF same.state='ready' AND same.size_bytes=target.size_bytes THEN
                UPDATE slook.file_object SET state='garbage',expires_at=clock_timestamp() WHERE org_id=o AND id=f;
                RETURN same.id;
            END IF;
            IF same.id IS NOT NULL THEN RAISE SQLSTATE 'SL409'; END IF;
        END IF;
        UPDATE slook.file_object SET state='ready',digest=coalesce(hash,digest),media_type=coalesce(kind,media_type)
            WHERE org_id=o AND id=f;
    ELSIF op='delete' AND target.state='ready' THEN
        UPDATE slook.file_object SET state='garbage',expires_at=clock_timestamp() WHERE org_id=o AND id=f;
    ELSE RAISE insufficient_privilege; END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v,'attachment');
    INSERT INTO slook.outbox VALUES(o,c,pos);
    RETURN f;
END $$;
REVOKE ALL ON FUNCTION slook.change_file FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.change_file TO slook_app;

-- An open multipart upload of the actor's own message, checked before each part and before
-- completion. Records S3's upload identifier once, and keeps the reservation open for
-- another 30 minutes: only an upload left idle that long expires.
CREATE FUNCTION slook.file_upload(o uuid,w uuid,c uuid,mid uuid,f uuid,upload text)
RETURNS TABLE(upload_id text,size_bytes integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; target slook.file_object;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.message m ON (m.org_id,m.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
          AND m.id=mid AND m.author_id=actor AND m.body IS NOT NULL FOR SHARE OF ch,p,m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO target FROM slook.file_object fo WHERE fo.org_id=o AND fo.conversation_id=c AND fo.message_id=mid
        AND fo.id=f AND fo.state='pending' AND fo.digest IS NULL AND fo.expires_at>clock_timestamp() FOR UPDATE;
    IF NOT FOUND OR (upload IS NULL)=(target.upload_id IS NULL) THEN RAISE insufficient_privilege; END IF;
    UPDATE slook.file_object fo SET upload_id=coalesce(fo.upload_id,upload),
        expires_at=clock_timestamp()+interval '30 minutes' WHERE fo.org_id=o AND fo.id=f;
    RETURN QUERY SELECT coalesce(target.upload_id,upload),target.size_bytes;
END $$;
REVOKE ALL ON FUNCTION slook.file_upload FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.file_upload TO slook_app;

-- Collection also returns the multipart upload, to abort it as well as delete the object.
DROP FUNCTION slook.collect_files(uuid,uuid,uuid);
CREATE FUNCTION slook.collect_files(o uuid,w uuid,ack uuid) RETURNS TABLE(id uuid,upload text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM slook.lock_actor(o,w);
    IF ack IS NOT NULL THEN
        DELETE FROM slook.file_object f WHERE f.org_id=o AND f.id=ack AND f.state='garbage' AND f.expires_at<=clock_timestamp();
        RETURN;
    END IF;
    RETURN QUERY WITH candidates AS (
        SELECT f.id FROM slook.file_object f JOIN slook.conversation c ON (c.org_id,c.id)=(f.org_id,f.conversation_id)
        WHERE f.org_id=o AND c.workspace_id=w AND f.state<>'ready' AND f.expires_at<=clock_timestamp()
        ORDER BY f.expires_at LIMIT 8 FOR UPDATE OF f SKIP LOCKED
    ) UPDATE slook.file_object f SET state='garbage' FROM candidates k WHERE f.org_id=o AND f.id=k.id
        RETURNING f.id,f.upload_id;
END $$;
REVOKE ALL ON FUNCTION slook.collect_files FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.collect_files TO slook_app;
