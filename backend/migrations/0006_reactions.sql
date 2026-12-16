ALTER TABLE slook.change_log DROP CONSTRAINT change_log_kind_check,
    ADD CONSTRAINT change_log_kind_check CHECK (kind IN ('created','edited','deleted','reactions'));
CREATE TABLE slook.reaction (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    emoji text NOT NULL CHECK (octet_length(emoji) BETWEEN 1 AND 64 AND btrim(emoji) <> ''),
    PRIMARY KEY (org_id,conversation_id,message_id,principal_id,emoji),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY (org_id,principal_id) REFERENCES slook.principal
);
CREATE INDEX reactions_by_user ON slook.reaction(org_id,principal_id);
ALTER TABLE slook.reaction ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.reaction FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.reaction AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.reaction TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY visible_reactions ON slook.reaction FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.conversation c WHERE (c.org_id,c.id)=(reaction.org_id,reaction.conversation_id))
);
GRANT SELECT ON slook.reaction TO slook_app;

CREATE FUNCTION slook.react(o uuid,w uuid,c uuid,mid uuid,symbol text,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; position_id bigint; current_version bigint;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT version INTO current_version FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF adding THEN
        INSERT INTO slook.reaction VALUES(o,c,mid,actor,symbol) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RETURN; END IF;
        IF (SELECT count(DISTINCT emoji) FROM slook.reaction WHERE org_id=o AND conversation_id=c AND message_id=mid)>64 THEN
            RAISE check_violation;
        END IF;
    ELSE
        DELETE FROM slook.reaction WHERE org_id=o AND conversation_id=c AND message_id=mid AND principal_id=actor AND emoji=symbol;
    END IF;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO position_id;
    INSERT INTO slook.change_log VALUES(o,c,position_id,mid,current_version,'reactions');
    INSERT INTO slook.outbox VALUES(o,c,position_id);
END $$;
REVOKE ALL ON FUNCTION slook.react FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.react TO slook_app;

CREATE FUNCTION slook.drop_deleted_reactions() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    DELETE FROM slook.reaction WHERE org_id=NEW.org_id AND conversation_id=NEW.conversation_id AND message_id=NEW.id;
    RETURN NEW;
END $$;
CREATE TRIGGER message_deleted AFTER UPDATE OF body ON slook.message
    FOR EACH ROW WHEN (NEW.body IS NULL) EXECUTE FUNCTION slook.drop_deleted_reactions();

-- Invoker rights: raw history and aggregation share exactly the same RLS.
CREATE FUNCTION slook.reactions(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT coalesce(jsonb_object_agg(emoji,total),'{}'::jsonb) FROM (
        SELECT emoji,count(*) AS total FROM slook.reaction
        WHERE org_id=o AND conversation_id=c AND message_id=mid GROUP BY emoji
    ) AS counts;
$$;
REVOKE ALL ON FUNCTION slook.reactions FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.reactions TO slook_app;
