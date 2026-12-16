-- Pilot: one optional, operator-supplied 384-dimensional representation per revision/model.
CREATE TABLE slook.embedding (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    version bigint NOT NULL,
    model text NOT NULL CHECK (model ~ '^[A-Za-z0-9_.-]{1,80}$'),
    value public.vector(384) NOT NULL CHECK (public.vector_norm(value)>0),
    PRIMARY KEY (org_id,model,message_id),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE INDEX embedding_source ON slook.embedding(org_id,message_id);
ALTER TABLE slook.embedding ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.embedding FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.embedding AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.embedding TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY visible_embedding ON slook.embedding FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.id,m.version)=(embedding.org_id,embedding.message_id,embedding.version) AND m.body IS NOT NULL)
);
GRANT SELECT ON slook.embedding TO slook_app;

CREATE FUNCTION slook.validate_embedding() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM FROM slook.message m JOIN slook.conversation c ON (c.org_id,c.id)=(m.org_id,m.conversation_id)
        WHERE (m.org_id,m.conversation_id,m.id,m.version)=(NEW.org_id,NEW.conversation_id,NEW.message_id,NEW.version)
        AND m.body IS NOT NULL AND c.kind IN ('public_channel','private_channel') FOR SHARE OF m;
    IF NOT FOUND THEN RAISE check_violation; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER validate_embedding BEFORE INSERT OR UPDATE ON slook.embedding
    FOR EACH ROW EXECUTE FUNCTION slook.validate_embedding();
CREATE FUNCTION slook.invalidate_embedding() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    DELETE FROM slook.embedding WHERE org_id=NEW.org_id AND message_id=NEW.id;
    RETURN NEW;
END $$;
CREATE TRIGGER invalidate_embedding AFTER UPDATE OF body,version ON slook.message
    FOR EACH ROW EXECUTE FUNCTION slook.invalidate_embedding();
