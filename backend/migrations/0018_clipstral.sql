-- Clipstral is a different space from the 384-dimensional pilot. Keep both.
ALTER TABLE slook.message ADD COLUMN projection_epoch bigint NOT NULL DEFAULT 0;
CREATE TABLE slook.multimodal_embedding (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    version bigint NOT NULL,
    model text NOT NULL CHECK (model ~ '^clipstral-[a-f0-9]{40}$'),
    modality text NOT NULL CHECK (modality IN ('text','image')),
    file_id uuid,
    value public.vector(1024) NOT NULL CHECK (abs(public.vector_norm(value)-1)<0.001),
    PRIMARY KEY (org_id,message_id,modality),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY (org_id,file_id) REFERENCES slook.file_object(org_id,id) ON DELETE CASCADE,
    CHECK ((modality='image')=(file_id IS NOT NULL))
);
CREATE INDEX multimodal_by_file ON slook.multimodal_embedding(org_id,file_id) WHERE file_id IS NOT NULL;
ALTER TABLE slook.multimodal_embedding ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.multimodal_embedding FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.multimodal_embedding AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.multimodal_embedding TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY visible_projection ON slook.multimodal_embedding FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.id,m.version)=
        (multimodal_embedding.org_id,multimodal_embedding.message_id,multimodal_embedding.version) AND m.body IS NOT NULL)
    AND (file_id IS NULL OR EXISTS (SELECT FROM slook.file_object f WHERE (f.org_id,f.id,f.message_id)=
        (multimodal_embedding.org_id,multimodal_embedding.file_id,multimodal_embedding.message_id) AND f.state='ready'))
);
GRANT SELECT ON slook.multimodal_embedding TO slook_app;

-- Only an active author in a non-direct channel may opt their live message in.
CREATE FUNCTION slook.project_message(o uuid,w uuid,c uuid,mid uuid,v bigint,f uuid,generation text,features real[],epoch bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.message m ON (m.org_id,m.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel')
          AND p.principal_id=actor AND m.id=mid AND m.author_id=actor AND m.body IS NOT NULL AND m.version=v AND m.projection_epoch=epoch FOR SHARE OF ch,p FOR UPDATE OF m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF f IS NOT NULL THEN
        PERFORM FROM slook.file_object WHERE org_id=o AND message_id=mid AND id=f AND state='ready' FOR SHARE;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    END IF;
    IF features IS NULL THEN
        -- An encoder started before withdrawal cannot restore its projection.
        UPDATE slook.message SET projection_epoch=projection_epoch+1 WHERE org_id=o AND id=mid;
        DELETE FROM slook.multimodal_embedding WHERE org_id=o AND message_id=mid;
        RETURN;
    END IF;
    INSERT INTO slook.multimodal_embedding VALUES(o,c,mid,v,generation,CASE WHEN f IS NULL THEN 'text' ELSE 'image' END,f,features::public.vector(1024))
        ON CONFLICT (org_id,message_id,modality) DO UPDATE SET version=excluded.version,model=excluded.model,file_id=excluded.file_id,value=excluded.value;
END $$;
REVOKE ALL ON FUNCTION slook.project_message FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.project_message TO slook_app;
CREATE FUNCTION slook.clear_multimodal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME='message' THEN
        DELETE FROM slook.multimodal_embedding WHERE org_id=NEW.org_id AND message_id=NEW.id;
    ELSE
        DELETE FROM slook.multimodal_embedding WHERE org_id=NEW.org_id AND file_id=NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invalidate_multimodal AFTER UPDATE OF body,version ON slook.message FOR EACH ROW EXECUTE FUNCTION slook.clear_multimodal();
CREATE TRIGGER invalidate_visual AFTER UPDATE OF state ON slook.file_object FOR EACH ROW WHEN (NEW.state='garbage') EXECUTE FUNCTION slook.clear_multimodal();
