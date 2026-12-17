-- References never copy source text. Both sides must be readable at lookup time.
CREATE TABLE slook.message_reference (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL,
    source_channel uuid NOT NULL, source_id uuid NOT NULL, source_version bigint NOT NULL,
    kind text NOT NULL CHECK(kind IN ('quote','forward')),
    PRIMARY KEY(org_id,message_id),
    FOREIGN KEY(org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY(org_id,source_channel,source_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE INDEX reference_source ON slook.message_reference(org_id,source_id);
CREATE TABLE slook.mention (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL, principal_id uuid NOT NULL,
    PRIMARY KEY(org_id,message_id,principal_id),
    FOREIGN KEY(org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY(org_id,principal_id) REFERENCES slook.principal
);
CREATE TABLE slook.edit_history (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL, version bigint NOT NULL,
    body text NOT NULL, replaced_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(org_id,message_id,version),
    FOREIGN KEY(org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE TABLE slook.pin (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL, pinned_by uuid NOT NULL,
    PRIMARY KEY(org_id,conversation_id,message_id),
    FOREIGN KEY(org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY(org_id,pinned_by) REFERENCES slook.principal
);
CREATE TABLE slook.bookmark (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL, principal_id uuid NOT NULL,
    PRIMARY KEY(org_id,principal_id,message_id),
    FOREIGN KEY(org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id),
    FOREIGN KEY(org_id,conversation_id,principal_id) REFERENCES slook.participant ON DELETE CASCADE
);
CREATE INDEX bookmark_source ON slook.bookmark(org_id,message_id);
CREATE TABLE slook.thread_watch (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, thread_id uuid NOT NULL, principal_id uuid NOT NULL, following boolean NOT NULL,
    PRIMARY KEY(org_id,principal_id,thread_id,conversation_id),
    FOREIGN KEY(org_id,conversation_id,thread_id) REFERENCES slook.thread,
    FOREIGN KEY(org_id,conversation_id,principal_id) REFERENCES slook.participant ON DELETE CASCADE
);
CREATE INDEX watch_thread ON slook.thread_watch(org_id,conversation_id,thread_id);
CREATE TABLE slook.draft (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, thread_id uuid, principal_id uuid NOT NULL,
    body text NOT NULL CHECK(octet_length(body) BETWEEN 1 AND 16384), revision uuid NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE NULLS NOT DISTINCT(org_id,principal_id,conversation_id,thread_id),
    FOREIGN KEY(org_id,conversation_id,thread_id) REFERENCES slook.thread,
    FOREIGN KEY(org_id,conversation_id,principal_id) REFERENCES slook.participant ON DELETE CASCADE
);
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['message_reference','mention','edit_history','pin','bookmark','thread_watch','draft'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($policy$CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)$policy$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING (true) WITH CHECK (true)',rel);
        EXECUTE format('GRANT SELECT ON slook.%I TO slook_app',rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['bookmark','thread_watch','draft'] LOOP
        EXECUTE format('CREATE POLICY private_state ON slook.%1$I FOR SELECT TO slook_app USING (
            EXISTS(SELECT FROM slook.participant p WHERE (p.org_id,p.conversation_id,p.principal_id)=
                (%1$I.org_id,%1$I.conversation_id,%1$I.principal_id)))',rel);
    END LOOP;
    FOREACH rel IN ARRAY ARRAY['mention','pin','message_reference','edit_history'] LOOP
        EXECUTE format('CREATE POLICY live_message ON slook.%1$I FOR SELECT TO slook_app USING (
            EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.conversation_id,m.id)=
                (%1$I.org_id,%1$I.conversation_id,%1$I.message_id) AND m.body IS NOT NULL))',rel);
    END LOOP;
END $$;
CREATE POLICY current_reference ON slook.message_reference AS RESTRICTIVE FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m WHERE (m.org_id,m.conversation_id,m.id,m.version)=
        (message_reference.org_id,source_channel,source_id,source_version) AND m.body IS NOT NULL));
CREATE POLICY own_edits ON slook.edit_history AS RESTRICTIVE FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.message m JOIN slook.participant p ON (p.org_id,p.conversation_id,p.principal_id)=(m.org_id,m.conversation_id,m.author_id)
        WHERE (m.org_id,m.id)=(edit_history.org_id,edit_history.message_id)));

ALTER TABLE slook.message ADD COLUMN mention_channel boolean NOT NULL DEFAULT false;
ALTER TABLE slook.inbox DROP CONSTRAINT inbox_reason_check,
    ADD CONSTRAINT inbox_reason_check CHECK(reason IN ('direct','reply','mention','thread','channel'));
ALTER TABLE slook.change_log DROP CONSTRAINT change_log_kind_check,
    ADD CONSTRAINT change_log_kind_check CHECK(kind IN ('created','edited','deleted','reactions','attachment','pin'));

-- slook.publish serializes the destination and checks the idempotency receipt.
-- Only a newly allocated message may acquire references and notifications.
CREATE FUNCTION slook.publish_enriched(o uuid,w uuid,c uuid,t uuid,new_thread boolean,mid uuid,
    client_key uuid,fingerprint bytea,content text,mode text,src uuid,src_version bigint,targets uuid[],broadcast boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE result uuid; actor uuid; origin uuid; replay boolean;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    SELECT EXISTS(SELECT FROM slook.receipt r WHERE r.org_id=o AND r.conversation_id=c AND r.author_id=actor AND r.client_key=publish_enriched.client_key) INTO replay;
    result:=slook.publish(o,w,c,t,new_thread,mid,client_key,fingerprint,content);
    IF replay OR result<>mid THEN RETURN result; END IF;
    IF mode IS NOT NULL THEN
        SELECT ch.id INTO origin FROM slook.conversation ch JOIN slook.message m ON (m.org_id,m.conversation_id)=(ch.org_id,ch.id)
            WHERE ch.org_id=o AND ch.workspace_id=w AND m.id=src AND m.id<>mid AND m.version=src_version AND m.body IS NOT NULL
            AND (ch.kind='public_channel' OR EXISTS(SELECT FROM slook.participant p WHERE p.org_id=o AND p.conversation_id=ch.id AND p.principal_id=actor))
            AND (mode='forward' OR (mode='quote' AND ch.id=c));
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        INSERT INTO slook.message_reference VALUES(o,c,mid,origin,src,src_version,mode);
    END IF;
    IF broadcast THEN
        PERFORM FROM slook.conversation WHERE org_id=o AND id=c AND creator_id=actor AND kind IN ('public_channel','private_channel');
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        IF (SELECT count(*) FROM (SELECT FROM slook.participant WHERE org_id=o AND conversation_id=c LIMIT 101) members)>100 THEN RAISE check_violation; END IF;
        UPDATE slook.message SET mention_channel=true WHERE org_id=o AND id=mid;
        INSERT INTO slook.inbox SELECT o,c,p.principal_id,mid,'channel' FROM slook.participant p
            JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id) JOIN identity.account a ON a.id=u.account_id
            WHERE p.org_id=o AND p.conversation_id=c AND p.principal_id<>actor AND NOT p.muted
            AND u.kind='human' AND u.state='active' AND a.state='active' ON CONFLICT DO NOTHING;
    END IF;
    IF cardinality(targets)>20 THEN RAISE check_violation; END IF;
    INSERT INTO slook.mention SELECT o,c,mid,p.principal_id FROM slook.participant p
        JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
        JOIN identity.account a ON a.id=u.account_id
        WHERE p.org_id=o AND p.conversation_id=c AND p.principal_id=ANY(targets) AND u.kind='human' AND u.state='active' AND a.state='active';
    IF (SELECT count(*) FROM slook.mention WHERE org_id=o AND message_id=mid)<>cardinality(targets) THEN RAISE insufficient_privilege; END IF;
    INSERT INTO slook.inbox SELECT o,c,p.principal_id,mid,'mention' FROM slook.participant p
        WHERE p.org_id=o AND p.conversation_id=c AND p.principal_id=ANY(targets) AND p.principal_id<>actor AND NOT p.muted
        ON CONFLICT(org_id,principal_id,message_id) DO UPDATE SET reason='mention';
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION slook.publish_enriched FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.publish_enriched TO slook_app;

CREATE FUNCTION slook.track_edits() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    DELETE FROM slook.message_reference WHERE org_id=NEW.org_id AND source_id=NEW.id;
    IF NEW.body IS NULL THEN
        DELETE FROM slook.edit_history WHERE org_id=NEW.org_id AND message_id=NEW.id;
        DELETE FROM slook.message_reference WHERE org_id=NEW.org_id AND message_id=NEW.id;
        DELETE FROM slook.mention WHERE org_id=NEW.org_id AND message_id=NEW.id;
        DELETE FROM slook.pin WHERE org_id=NEW.org_id AND conversation_id=NEW.conversation_id AND message_id=NEW.id;
        DELETE FROM slook.bookmark WHERE org_id=NEW.org_id AND message_id=NEW.id;
    ELSIF OLD.body IS NOT NULL THEN
        INSERT INTO slook.edit_history(org_id,conversation_id,message_id,version,body)
            VALUES(OLD.org_id,OLD.conversation_id,OLD.id,OLD.version,OLD.body);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER track_edits AFTER UPDATE OF body ON slook.message FOR EACH ROW EXECUTE FUNCTION slook.track_edits();

CREATE FUNCTION slook.tools_actor(o uuid,w uuid,c uuid) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND p.principal_id=actor FOR UPDATE OF ch FOR SHARE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    RETURN actor;
END $$;
REVOKE ALL ON FUNCTION slook.tools_actor FROM PUBLIC;
CREATE FUNCTION slook.mark_message(o uuid,w uuid,c uuid,mid uuid,shared boolean,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; v bigint; pos bigint;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    SELECT version INTO v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF NOT shared THEN
        IF adding THEN INSERT INTO slook.bookmark VALUES(o,c,mid,actor) ON CONFLICT DO NOTHING;
        ELSE DELETE FROM slook.bookmark WHERE org_id=o AND principal_id=actor AND message_id=mid; END IF;
        RETURN;
    END IF;
    IF adding THEN
        INSERT INTO slook.pin VALUES(o,c,mid,actor) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RETURN; END IF;
        IF (SELECT count(*) FROM slook.pin WHERE org_id=o AND conversation_id=c)>100 THEN RAISE check_violation; END IF;
    ELSE
        DELETE FROM slook.pin WHERE org_id=o AND conversation_id=c AND message_id=mid;
        IF NOT FOUND THEN RETURN; END IF;
    END IF;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v,'pin');
    INSERT INTO slook.outbox VALUES(o,c,pos);
END $$;
CREATE FUNCTION slook.watch(o uuid,w uuid,c uuid,t uuid,enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    PERFORM FROM slook.thread WHERE org_id=o AND conversation_id=c AND id=t;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    INSERT INTO slook.thread_watch VALUES(o,c,t,actor,enabled)
        ON CONFLICT(org_id,principal_id,thread_id,conversation_id) DO UPDATE SET following=enabled;
    IF enabled AND (SELECT count(*) FROM slook.thread_watch WHERE org_id=o AND conversation_id=c AND thread_id=t AND following)>256 THEN RAISE check_violation; END IF;
END $$;
CREATE FUNCTION slook.write_draft(o uuid,w uuid,c uuid,t uuid,expected uuid,content text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; current_rev uuid; next_rev uuid;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    IF t IS NOT NULL AND NOT EXISTS(SELECT FROM slook.thread WHERE org_id=o AND conversation_id=c AND id=t) THEN RAISE insufficient_privilege; END IF;
    SELECT revision INTO current_rev FROM slook.draft WHERE org_id=o AND conversation_id=c AND principal_id=actor AND thread_id IS NOT DISTINCT FROM t;
    IF expected IS DISTINCT FROM current_rev THEN RAISE EXCEPTION 'stale draft' USING ERRCODE='SL412'; END IF;
    IF content IS NULL THEN
        DELETE FROM slook.draft WHERE org_id=o AND conversation_id=c AND principal_id=actor AND thread_id IS NOT DISTINCT FROM t;
    ELSE
        next_rev:=gen_random_uuid();
        INSERT INTO slook.draft(org_id,conversation_id,thread_id,principal_id,body,revision) VALUES(o,c,t,actor,content,next_rev)
            ON CONFLICT(org_id,principal_id,conversation_id,thread_id) DO UPDATE SET body=content,revision=next_rev,updated_at=clock_timestamp();
    END IF;
    RETURN next_rev;
END $$;
REVOKE ALL ON FUNCTION slook.mark_message,slook.watch,slook.write_draft FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.mark_message,slook.watch,slook.write_draft TO slook_app;

-- Explicit unfollow overrides automatic root-author replies, not directs or mentions.
CREATE OR REPLACE FUNCTION slook.notify_live() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE msg slook.message; direct boolean; recipient uuid;
BEGIN
    SELECT m.* INTO msg FROM slook.change_log h JOIN slook.message m
        ON (m.org_id,m.conversation_id,m.id)=(h.org_id,h.conversation_id,h.message_id)
        WHERE (h.org_id,h.conversation_id,h.seq)=(NEW.org_id,NEW.conversation_id,NEW.seq) AND h.kind='created';
    IF NOT FOUND THEN RETURN NEW; END IF;
    SELECT kind IN ('direct','group_direct') INTO direct FROM slook.conversation WHERE org_id=msg.org_id AND id=msg.conversation_id;
    SELECT author_id INTO recipient FROM slook.message WHERE org_id=msg.org_id AND conversation_id=msg.conversation_id
        AND thread_id=msg.thread_id ORDER BY seq LIMIT 1;
    INSERT INTO slook.inbox
        SELECT p.org_id,p.conversation_id,p.principal_id,msg.id,CASE WHEN direct THEN 'direct' WHEN p.principal_id=recipient THEN 'reply' ELSE 'thread' END
        FROM slook.participant p JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
        JOIN identity.account a ON a.id=u.account_id
        LEFT JOIN slook.thread_watch f ON (f.org_id,f.conversation_id,f.thread_id,f.principal_id)=(p.org_id,p.conversation_id,msg.thread_id,p.principal_id)
        WHERE p.org_id=msg.org_id AND p.conversation_id=msg.conversation_id AND p.principal_id<>msg.author_id
          AND (direct OR coalesce(f.following,p.principal_id=recipient)) AND u.kind='human' AND u.state='active' AND a.state='active' AND NOT p.muted;
    RETURN NEW;
END $$;

CREATE FUNCTION slook.message_tools(o uuid,c uuid,mid uuid) RETURNS jsonb LANGUAGE sql STABLE
SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object(
        'reference',(SELECT jsonb_build_object('kind',kind,'channel_id',source_channel,'message_id',source_id,'version',source_version)
            FROM slook.message_reference WHERE org_id=o AND conversation_id=c AND message_id=mid),
        'mention_channel',EXISTS(SELECT FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL AND mention_channel),
        'mentions',ARRAY(SELECT principal_id FROM slook.mention WHERE org_id=o AND conversation_id=c AND message_id=mid ORDER BY principal_id),
        'pinned',EXISTS(SELECT FROM slook.pin WHERE org_id=o AND conversation_id=c AND message_id=mid),
        'saved',EXISTS(SELECT FROM slook.bookmark WHERE org_id=o AND conversation_id=c AND message_id=mid));
$$;
REVOKE ALL ON FUNCTION slook.message_tools FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.message_tools TO slook_app;
