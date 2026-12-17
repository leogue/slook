-- Private, bounded fan-out. Never copy text into the inbox.
CREATE TABLE slook.inbox (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    message_id uuid NOT NULL,
    reason text NOT NULL CHECK (reason IN ('direct','reply')),
    PRIMARY KEY (org_id,principal_id,message_id),
    FOREIGN KEY (org_id,conversation_id,principal_id) REFERENCES slook.participant ON DELETE CASCADE,
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE INDEX inbox_by_source ON slook.inbox(org_id,conversation_id,message_id);
ALTER TABLE slook.inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.inbox FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.inbox AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.inbox TO slook_migrator USING (true) WITH CHECK (true);
CREATE POLICY unread_self ON slook.inbox FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.participant p JOIN slook.message m ON (p.org_id,p.conversation_id)=(m.org_id,m.conversation_id)
        WHERE (p.org_id,p.conversation_id,p.principal_id)=(inbox.org_id,inbox.conversation_id,inbox.principal_id)
        AND m.id=inbox.message_id AND NOT p.muted AND m.seq>p.read_seq AND m.body IS NOT NULL)
);
GRANT SELECT ON slook.inbox TO slook_app;

-- Only live creates enter the outbox. Imports, revisions and reactions do not notify.
CREATE FUNCTION slook.notify_live() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE msg slook.message; direct boolean; recipient uuid;
BEGIN
    SELECT m.* INTO msg FROM slook.change_log h JOIN slook.message m
        ON (m.org_id,m.conversation_id,m.id)=(h.org_id,h.conversation_id,h.message_id)
        WHERE (h.org_id,h.conversation_id,h.seq)=(NEW.org_id,NEW.conversation_id,NEW.seq) AND h.kind='created';
    IF NOT FOUND THEN RETURN NEW; END IF;
    SELECT kind IN ('direct','group_direct') INTO direct FROM slook.conversation WHERE org_id=msg.org_id AND id=msg.conversation_id;
    IF NOT direct THEN
        SELECT author_id INTO recipient FROM slook.message WHERE org_id=msg.org_id AND conversation_id=msg.conversation_id
            AND thread_id=msg.thread_id ORDER BY seq LIMIT 1;
        IF recipient=msg.author_id THEN RETURN NEW; END IF;
    END IF;
    INSERT INTO slook.inbox
        SELECT p.org_id,p.conversation_id,p.principal_id,msg.id,CASE WHEN direct THEN 'direct' ELSE 'reply' END
        FROM slook.participant p JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
        JOIN identity.account a ON a.id=u.account_id
        WHERE p.org_id=msg.org_id AND p.conversation_id=msg.conversation_id AND p.principal_id<>msg.author_id
          AND (direct OR p.principal_id=recipient) AND u.kind='human' AND u.state='active' AND a.state='active' AND NOT p.muted;
    RETURN NEW;
END $$;
CREATE INDEX thread_order ON slook.message(org_id,conversation_id,thread_id,seq);
CREATE TRIGGER notify_live AFTER INSERT ON slook.outbox FOR EACH ROW EXECUTE FUNCTION slook.notify_live();

CREATE FUNCTION slook.clear_inbox() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME='message' THEN
        DELETE FROM slook.inbox WHERE org_id=NEW.org_id AND conversation_id=NEW.conversation_id AND message_id=NEW.id;
    ELSE
        DELETE FROM slook.inbox i USING slook.message m WHERE i.org_id=NEW.org_id AND i.conversation_id=NEW.conversation_id
            AND i.principal_id=NEW.principal_id AND (m.org_id,m.id)=(i.org_id,i.message_id) AND m.seq<=NEW.read_seq;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER inbox_deleted AFTER UPDATE OF body ON slook.message FOR EACH ROW WHEN (NEW.body IS NULL) EXECUTE FUNCTION slook.clear_inbox();
CREATE TRIGGER inbox_read AFTER UPDATE OF read_seq ON slook.participant FOR EACH ROW WHEN (NEW.read_seq>OLD.read_seq) EXECUTE FUNCTION slook.clear_inbox();
