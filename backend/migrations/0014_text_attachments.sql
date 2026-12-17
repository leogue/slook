-- Pilot: one small UTF-8 document per message, never served inline.
CREATE TABLE slook.attachment (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    id uuid NOT NULL,
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 65536),
    digest bytea GENERATED ALWAYS AS (sha256(content)) STORED,
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,message_id),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
ALTER TABLE slook.attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.attachment FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.attachment AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.attachment TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY readable_document ON slook.attachment FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.conversation_id,m.id)=(attachment.org_id,attachment.conversation_id,attachment.message_id)
        AND m.body IS NOT NULL)
);
GRANT SELECT ON slook.attachment TO slook_app;
ALTER TABLE slook.change_log DROP CONSTRAINT change_log_kind_check,
    ADD CONSTRAINT change_log_kind_check CHECK (kind IN ('created','edited','deleted','reactions','attachment'));

CREATE FUNCTION slook.document(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object('id',id,'bytes',octet_length(content),'sha256',encode(digest,'hex'))
    FROM slook.attachment WHERE org_id=o AND conversation_id=c AND message_id=mid;
$$;
CREATE FUNCTION slook.attach(o uuid,w uuid,c uuid,mid uuid,doc uuid,data bytea) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; v bigint; pos bigint; current_doc slook.attachment;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT version INTO v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND author_id=actor AND body IS NOT NULL;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO current_doc FROM slook.attachment WHERE org_id=o AND message_id=mid;
    IF data IS NULL THEN
        IF current_doc.id IS DISTINCT FROM doc OR doc IS NULL THEN RAISE insufficient_privilege; END IF;
        DELETE FROM slook.attachment WHERE org_id=o AND id=doc;
    ELSE
        IF FOUND THEN
            IF current_doc.content=data THEN RETURN current_doc.id; END IF;
            RAISE SQLSTATE 'SL409';
        END IF;
        PERFORM convert_from(data,'UTF8');
        INSERT INTO slook.attachment(org_id,conversation_id,message_id,id,content) VALUES(o,c,mid,doc,data);
    END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v,'attachment');
    INSERT INTO slook.outbox VALUES(o,c,pos);
    RETURN doc;
END $$;
REVOKE ALL ON FUNCTION slook.attach,slook.document FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.attach,slook.document TO slook_app;
CREATE FUNCTION slook.remove_document() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    DELETE FROM slook.attachment WHERE org_id=NEW.org_id AND message_id=NEW.id;
    RETURN NEW;
END $$;
CREATE TRIGGER remove_document AFTER UPDATE OF body ON slook.message FOR EACH ROW WHEN (NEW.body IS NULL) EXECUTE FUNCTION slook.remove_document();
