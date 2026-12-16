-- Participant SELECT is already limited by RLS to the current account.
-- Removing participation also removes its private cursor and preferences.
ALTER TABLE slook.participant
    ADD COLUMN read_seq bigint NOT NULL DEFAULT 0 CHECK (read_seq >= 0),
    ADD COLUMN muted boolean NOT NULL DEFAULT false;

CREATE FUNCTION slook.set_read_state(o uuid,w uuid,c uuid,position_id bigint,silent boolean)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; latest bigint; result bigint;
BEGIN
    actor:=slook.lock_actor(o,w);
    SELECT ch.last_seq INTO latest FROM slook.conversation ch JOIN slook.participant p
        ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND p.principal_id=actor
        FOR SHARE OF ch FOR UPDATE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF position_id<0 OR position_id>latest OR (position_id IS NULL AND silent IS NULL) THEN
        RAISE check_violation;
    END IF;
    UPDATE slook.participant SET read_seq=greatest(read_seq,position_id), muted=coalesce(silent,muted)
        WHERE org_id=o AND conversation_id=c AND principal_id=actor RETURNING read_seq INTO result;
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION slook.set_read_state FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.set_read_state TO slook_app;

CREATE INDEX unread_messages ON slook.message(org_id,conversation_id,seq) INCLUDE (author_id) WHERE body IS NOT NULL;
