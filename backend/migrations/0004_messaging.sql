-- Workspace-bound text channels. Live traffic only: imports and agents must use
-- separate commands. No direct writes are granted to the HTTP reader.
CREATE TABLE slook.conversation (
    org_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    id uuid NOT NULL,
    title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
    kind text NOT NULL CHECK (kind IN ('public_channel','private_channel')),
    creator_id uuid NOT NULL,
    archived boolean NOT NULL DEFAULT false,
    last_seq bigint NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,workspace_id,id),
    FOREIGN KEY (org_id,workspace_id,creator_id) REFERENCES slook.workspace_membership
);
CREATE TABLE slook.participant (
    org_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    PRIMARY KEY (org_id,conversation_id,principal_id),
    FOREIGN KEY (org_id,workspace_id,conversation_id) REFERENCES slook.conversation(org_id,workspace_id,id),
    FOREIGN KEY (org_id,workspace_id,principal_id) REFERENCES slook.workspace_membership
);
CREATE INDEX participant_by_actor ON slook.participant(org_id,workspace_id,principal_id);
CREATE TABLE slook.thread (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    id uuid NOT NULL,
    PRIMARY KEY (org_id,conversation_id,id),
    FOREIGN KEY (org_id,conversation_id) REFERENCES slook.conversation
);
CREATE TABLE slook.message (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    id uuid NOT NULL,
    author_id uuid NOT NULL,
    seq bigint NOT NULL CHECK (seq > 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    body text CHECK (octet_length(body) BETWEEN 1 AND 16384),
    search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',coalesce(body,''))) STORED,
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,conversation_id,id),
    UNIQUE (org_id,conversation_id,seq),
    FOREIGN KEY (org_id,author_id) REFERENCES slook.principal,
    FOREIGN KEY (org_id,conversation_id,thread_id) REFERENCES slook.thread
);
CREATE INDEX thread_history ON slook.message(org_id,conversation_id,thread_id,seq);
CREATE INDEX message_by_author ON slook.message(org_id,author_id);
CREATE INDEX message_fts ON slook.message USING gin(search_vector);
CREATE TABLE slook.receipt (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    author_id uuid NOT NULL,
    client_key uuid NOT NULL,
    message_id uuid NOT NULL,
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
    PRIMARY KEY (org_id,conversation_id,author_id,client_key),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY (org_id,author_id) REFERENCES slook.principal
);
-- Cursor stream contains references, never deleted text. Delivery can be retried
-- from this log without replaying the client request.
CREATE TABLE slook.change_log (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    seq bigint NOT NULL,
    message_id uuid NOT NULL,
    version bigint NOT NULL,
    kind text NOT NULL CHECK (kind IN ('created','edited','deleted')),
    PRIMARY KEY (org_id,conversation_id,seq),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE TABLE slook.outbox (
    org_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    seq bigint NOT NULL,
    PRIMARY KEY (org_id,conversation_id,seq),
    FOREIGN KEY (org_id,conversation_id,seq) REFERENCES slook.change_log
);

DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['conversation','participant','thread','message','receipt','change_log','outbox'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($policy$
            CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING (org_id = NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK (org_id = NULLIF(current_setting('slook.org_id',true),'')::uuid)
        $policy$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING (true) WITH CHECK (true)',rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['thread','message','change_log'] LOOP
        EXECUTE format('CREATE POLICY visible_history ON slook.%1$I FOR SELECT TO slook_app USING (
            EXISTS (SELECT FROM slook.conversation c WHERE (c.org_id,c.id)=(%1$I.org_id,%1$I.conversation_id)))',rel);
    END LOOP;
END $$;
CREATE POLICY own_participation ON slook.participant FOR SELECT TO slook_app USING (
    EXISTS (SELECT FROM slook.workspace_membership m WHERE (m.org_id,m.workspace_id,m.principal_id)=
        (participant.org_id,participant.workspace_id,participant.principal_id))
);
CREATE POLICY visible_channels ON slook.conversation FOR SELECT TO slook_app USING (
    EXISTS (SELECT FROM slook.workspace w WHERE (w.org_id,w.id)=(conversation.org_id,conversation.workspace_id))
    AND (kind='public_channel' OR EXISTS (SELECT FROM slook.participant p
        WHERE (p.org_id,p.conversation_id)=(conversation.org_id,conversation.id)))
);
GRANT SELECT ON slook.conversation,slook.participant,slook.message,slook.thread,slook.change_log TO slook_app;

-- The definer still obeys FORCE RLS. Recheck the account and all memberships
-- explicitly because the maintenance role does not inherit the reader policies.
CREATE FUNCTION slook.lock_actor(o uuid,w uuid) RETURNS uuid LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    SELECT p.id INTO actor FROM slook.workspace_membership m
        JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN slook.organization t ON t.org_id=m.org_id
        JOIN identity.account a ON a.id=p.account_id
        WHERE m.org_id=o AND m.workspace_id=w AND m.state='active'
          AND p.state='active' AND p.kind='human' AND a.state='active' AND t.state='active'
          AND a.id=NULLIF(current_setting('slook.account_id',true),'')::uuid
        FOR SHARE OF a,t,p,m;
    IF actor IS NULL THEN RAISE insufficient_privilege; END IF;
    RETURN actor;
END $$;
REVOKE ALL ON FUNCTION slook.lock_actor FROM PUBLIC;

CREATE FUNCTION slook.open_channel(o uuid,w uuid,c uuid,label text,private boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    IF label IS NULL THEN
        PERFORM FROM slook.conversation WHERE org_id=o AND workspace_id=w AND id=c
            AND kind='public_channel' AND NOT archived FOR UPDATE;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    ELSE
        INSERT INTO slook.conversation(org_id,workspace_id,id,title,kind,creator_id)
            VALUES(o,w,c,label,CASE WHEN private THEN 'private_channel' ELSE 'public_channel' END,actor);
    END IF;
    INSERT INTO slook.participant VALUES(o,w,c,actor) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION slook.open_channel FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.open_channel TO slook_app;

CREATE FUNCTION slook.publish(o uuid,w uuid,c uuid,t uuid,new_thread boolean,mid uuid,
    client_key uuid,fingerprint bytea,content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; position_id bigint; previous slook.receipt%ROWTYPE;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT r.* INTO previous FROM slook.receipt r WHERE r.org_id=o AND r.conversation_id=c
        AND r.author_id=actor AND r.client_key=publish.client_key;
    IF FOUND THEN
        IF previous.fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'conflict' USING ERRCODE='SL409'; END IF;
        RETURN previous.message_id;
    END IF;
    IF new_thread THEN
        INSERT INTO slook.thread VALUES(o,c,t);
    ELSIF NOT EXISTS(SELECT FROM slook.thread WHERE org_id=o AND conversation_id=c AND id=t) THEN
        RAISE insufficient_privilege;
    END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO position_id;
    INSERT INTO slook.message(org_id,conversation_id,thread_id,id,author_id,seq,body) VALUES(o,c,t,mid,actor,position_id,content);
    INSERT INTO slook.receipt VALUES(o,c,actor,client_key,mid,fingerprint);
    INSERT INTO slook.change_log VALUES(o,c,position_id,mid,1,'created');
    INSERT INTO slook.outbox VALUES(o,c,position_id);
    RETURN mid;
END $$;
REVOKE ALL ON FUNCTION slook.publish FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.publish TO slook_app;

CREATE FUNCTION slook.revise(o uuid,w uuid,c uuid,mid uuid,expected bigint,content text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; position_id bigint; current_version bigint;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor
        FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT version INTO current_version FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND author_id=actor AND body IS NOT NULL;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF expected IS DISTINCT FROM current_version THEN RAISE EXCEPTION 'stale version' USING ERRCODE='SL412'; END IF;
    UPDATE slook.message SET body=content,version=version+1 WHERE org_id=o AND id=mid;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO position_id;
    INSERT INTO slook.change_log VALUES(o,c,position_id,mid,current_version+1,CASE WHEN content IS NULL THEN 'deleted' ELSE 'edited' END);
    INSERT INTO slook.outbox VALUES(o,c,position_id);
    RETURN current_version+1;
END $$;
REVOKE ALL ON FUNCTION slook.revise FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.revise TO slook_app;

-- Leaving a workspace must not restore private access on a future rejoin.
CREATE FUNCTION slook.clear_participation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    DELETE FROM slook.participant WHERE org_id=NEW.org_id AND workspace_id=NEW.workspace_id AND principal_id=NEW.principal_id;
    RETURN NEW;
END $$;
CREATE TRIGGER membership_revoked AFTER UPDATE OF state ON slook.workspace_membership
    FOR EACH ROW WHEN (NEW.state='revoked') EXECUTE FUNCTION slook.clear_participation();
