-- Release a failed PUT without reusing its key. Retain the original expiry so a
-- late S3 write can settle before garbage collection. Never discard a ready file.
CREATE FUNCTION slook.abandon_file(o uuid,w uuid,c uuid,mid uuid,f uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.message m ON (m.org_id,m.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND p.principal_id=actor
          AND m.id=mid AND m.author_id=actor AND m.body IS NOT NULL FOR SHARE OF ch,p,m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    UPDATE slook.file_object SET state='garbage' WHERE org_id=o AND conversation_id=c AND message_id=mid AND id=f AND state='pending';
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END $$;
REVOKE ALL ON FUNCTION slook.abandon_file FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.abandon_file TO slook_app;
