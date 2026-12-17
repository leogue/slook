CREATE TABLE slook.pdf_page (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    message_id uuid NOT NULL,
    file_id uuid NOT NULL,
    version bigint NOT NULL,
    page integer NOT NULL CHECK (page BETWEEN 1 AND 8),
    model text NOT NULL CHECK (model ~ '^clipstral-[a-f0-9]{40}$'),
    native_text text NOT NULL CHECK (octet_length(native_text)<=16384),
    search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',native_text)) STORED,
    visual public.vector(1024) NOT NULL CHECK (abs(public.vector_norm(visual)-1)<0.001),
    textual public.vector(1024) CHECK (abs(public.vector_norm(textual)-1)<0.001),
    CHECK ((native_text='')=(textual IS NULL)),
    PRIMARY KEY (org_id,file_id,page),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY (org_id,file_id) REFERENCES slook.file_object(org_id,id) ON DELETE CASCADE
);
CREATE INDEX pdf_by_message ON slook.pdf_page(org_id,message_id);
CREATE INDEX pdf_fts ON slook.pdf_page USING gin(search_vector);
ALTER TABLE slook.pdf_page ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.pdf_page FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.pdf_page AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.pdf_page TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY visible_page ON slook.pdf_page FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.id,m.version)=
        (pdf_page.org_id,pdf_page.message_id,pdf_page.version) AND m.body IS NOT NULL)
    AND EXISTS (SELECT FROM slook.file_object f WHERE (f.org_id,f.id,f.message_id)=
        (pdf_page.org_id,pdf_page.file_id,pdf_page.message_id) AND f.state='ready')
);
GRANT SELECT ON slook.pdf_page TO slook_app;

CREATE FUNCTION slook.project_pdf(o uuid,w uuid,c uuid,mid uuid,v bigint,epoch bigint,f uuid,generation text,pages jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.message m ON (m.org_id,m.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel')
          AND p.principal_id=actor AND m.id=mid AND m.author_id=actor AND m.body IS NOT NULL AND m.version=v AND m.projection_epoch=epoch
        FOR SHARE OF ch,p FOR UPDATE OF m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    PERFORM FROM slook.file_object WHERE org_id=o AND message_id=mid AND id=f AND state='ready' FOR SHARE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF pages IS NULL OR jsonb_array_length(pages) NOT BETWEEN 1 AND 8 THEN RAISE invalid_parameter_value; END IF;
    DELETE FROM slook.pdf_page WHERE org_id=o AND file_id=f;
    INSERT INTO slook.pdf_page(org_id,conversation_id,message_id,file_id,version,page,model,native_text,visual,textual)
        SELECT o,c,mid,f,v,n,generation,item->>'text',(item->>'visual')::public.vector(1024),(item->>'textual')::public.vector(1024)
        FROM jsonb_array_elements(pages) WITH ORDINALITY AS t(item,n);
END $$;
REVOKE ALL ON FUNCTION slook.project_pdf FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.project_pdf TO slook_app;

CREATE FUNCTION slook.clear_pdf() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME='message' THEN
        DELETE FROM slook.pdf_page WHERE org_id=NEW.org_id AND message_id=NEW.id;
    ELSE
        DELETE FROM slook.pdf_page WHERE org_id=NEW.org_id AND file_id=NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invalidate_pdf AFTER UPDATE OF body,version,projection_epoch ON slook.message FOR EACH ROW EXECUTE FUNCTION slook.clear_pdf();
CREATE TRIGGER remove_pdf AFTER UPDATE OF state ON slook.file_object FOR EACH ROW WHEN (NEW.state='garbage') EXECUTE FUNCTION slook.clear_pdf();

-- Keep authorization on the caller's underlying RLS policies, not the view owner.
CREATE VIEW slook.search_projection WITH (security_invoker=true) AS
    SELECT org_id,conversation_id,message_id,version,model,modality,file_id,NULL::integer AS page,value FROM slook.multimodal_embedding
    UNION ALL SELECT org_id,conversation_id,message_id,version,model,'image',file_id,page,visual FROM slook.pdf_page
    UNION ALL SELECT org_id,conversation_id,message_id,version,model,'text',file_id,page,textual FROM slook.pdf_page WHERE textual IS NOT NULL;
GRANT SELECT ON slook.search_projection TO slook_app;
