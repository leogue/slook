-- Durable catch-up for several devices of the same person. One coalesced row per
-- resource, never an event history: the journal is bounded by the resources and
-- carries no text. `xact` orders visibility, `revision` detects any new change.
-- A reader keeps the oldest transaction still running in its snapshot as cursor,
-- so a late commit is repeated rather than lost. No shared counter, hence no
-- extra lock between two publications that notify the same people.
CREATE TABLE slook.sync_mark (
    org_id uuid NOT NULL, workspace_id uuid NOT NULL, principal_id uuid NOT NULL,
    kind text NOT NULL CHECK(kind IN ('channel','inbox','draft','saved','following','preferences')),
    -- No foreign key: it would lock the channel after the participation row.
    conversation_id uuid,
    xact bigint NOT NULL, revision bigint NOT NULL DEFAULT 1,
    UNIQUE NULLS NOT DISTINCT(org_id,workspace_id,principal_id,kind,conversation_id),
    FOREIGN KEY(org_id,workspace_id,principal_id) REFERENCES slook.workspace_membership
);
CREATE INDEX sync_by_cursor ON slook.sync_mark(org_id,workspace_id,principal_id,xact);
-- Names, roles, avatars, memberships and groups: one counter per organization.
CREATE TABLE slook.directory_revision (
    org_id uuid PRIMARY KEY REFERENCES slook.organization, revision bigint NOT NULL DEFAULT 1
);
CREATE TABLE slook.notification_preference (
    org_id uuid NOT NULL, workspace_id uuid NOT NULL, principal_id uuid NOT NULL,
    replies boolean NOT NULL DEFAULT true, threads boolean NOT NULL DEFAULT true,
    channel_mentions boolean NOT NULL DEFAULT true, show_presence boolean NOT NULL DEFAULT true,
    snooze_until timestamptz,
    quiet_from smallint CHECK(quiet_from BETWEEN 0 AND 1439), quiet_to smallint CHECK(quiet_to BETWEEN 0 AND 1439),
    timezone text CHECK(length(timezone) BETWEEN 1 AND 64),
    PRIMARY KEY(org_id,workspace_id,principal_id),
    FOREIGN KEY(org_id,workspace_id,principal_id) REFERENCES slook.workspace_membership,
    CHECK(num_nulls(quiet_from,quiet_to,timezone)=3 OR (num_nulls(quiet_from,quiet_to,timezone)=0 AND quiet_from<>quiet_to))
);
ALTER TABLE slook.participant ADD COLUMN alerts text NOT NULL DEFAULT 'relevant' CHECK(alerts IN ('relevant','all'));
CREATE INDEX all_alerts ON slook.participant(org_id,conversation_id) WHERE alerts='all';
ALTER TABLE slook.inbox DROP CONSTRAINT inbox_reason_check,
    ADD CONSTRAINT inbox_reason_check CHECK(reason IN ('direct','reply','mention','thread','channel','message'));
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['sync_mark','directory_revision','notification_preference'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($rule$CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)$rule$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING(true) WITH CHECK(true)',rel);
        EXECUTE format('GRANT SELECT ON slook.%I TO slook_app',rel);
    END LOOP;
    -- workspace_membership only exposes the caller's own active membership.
    FOREACH rel IN ARRAY ARRAY['sync_mark','notification_preference'] LOOP
        EXECUTE format('CREATE POLICY private_state ON slook.%1$I FOR SELECT TO slook_app USING (
            EXISTS(SELECT FROM slook.workspace_membership m WHERE (m.org_id,m.workspace_id,m.principal_id)=
                (%1$I.org_id,%1$I.workspace_id,%1$I.principal_id)))',rel);
    END LOOP;
END $$;
CREATE POLICY own_organization ON slook.directory_revision FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.organization t WHERE t.org_id=directory_revision.org_id));

CREATE FUNCTION slook.touch(o uuid,w uuid,who uuid,what text,c uuid) RETURNS void
LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
    INSERT INTO slook.sync_mark AS old(org_id,workspace_id,principal_id,kind,conversation_id,xact)
        VALUES(o,w,who,what,c,pg_current_xact_id()::text::bigint)
        ON CONFLICT(org_id,workspace_id,principal_id,kind,conversation_id)
        DO UPDATE SET xact=greatest(old.xact,excluded.xact),revision=old.revision+1;
$$;
REVOKE ALL ON FUNCTION slook.touch FROM PUBLIC;
CREATE FUNCTION slook.mark_personal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE item jsonb:=to_jsonb(CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END); home uuid;
BEGIN
    SELECT workspace_id INTO home FROM slook.conversation WHERE org_id=(item->>'org_id')::uuid AND id=(item->>'conversation_id')::uuid;
    PERFORM slook.touch((item->>'org_id')::uuid,home,(item->>'principal_id')::uuid,TG_ARGV[0],(item->>'conversation_id')::uuid);
    RETURN NULL;
END $$;
CREATE TRIGGER sync_joined AFTER INSERT OR DELETE ON slook.participant FOR EACH ROW EXECUTE FUNCTION slook.mark_personal('channel');
CREATE TRIGGER sync_participation AFTER UPDATE ON slook.participant FOR EACH ROW WHEN(OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION slook.mark_personal('channel');
CREATE TRIGGER sync_inbox AFTER INSERT OR DELETE ON slook.inbox FOR EACH ROW EXECUTE FUNCTION slook.mark_personal('inbox');
CREATE TRIGGER sync_draft AFTER INSERT OR UPDATE OR DELETE ON slook.draft FOR EACH ROW EXECUTE FUNCTION slook.mark_personal('draft');
CREATE TRIGGER sync_saved AFTER INSERT OR DELETE ON slook.bookmark FOR EACH ROW EXECUTE FUNCTION slook.mark_personal('saved');
CREATE TRIGGER sync_following AFTER INSERT OR UPDATE OR DELETE ON slook.thread_watch FOR EACH ROW EXECUTE FUNCTION slook.mark_personal('following');

CREATE FUNCTION slook.mark_directory() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE o uuid:=CASE WHEN TG_OP='DELETE' THEN OLD.org_id ELSE NEW.org_id END;
BEGIN
    INSERT INTO slook.directory_revision AS d(org_id) VALUES(o) ON CONFLICT(org_id) DO UPDATE SET revision=d.revision+1;
    RETURN NULL;
END $$;
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['principal','workspace_membership','team_group','group_member','group_permission'] LOOP
        EXECUTE format('CREATE TRIGGER sync_directory AFTER INSERT OR UPDATE OR DELETE ON slook.%I FOR EACH ROW EXECUTE FUNCTION slook.mark_directory()',rel);
    END LOOP;
END $$;

CREATE FUNCTION slook.set_preferences(o uuid,w uuid,on_reply boolean,on_thread boolean,on_channel boolean,visible boolean,
    snooze integer,change_quiet boolean,starts smallint,ends smallint,zone text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    IF snooze NOT BETWEEN 0 AND 10080 OR (zone IS NOT NULL AND NOT EXISTS(SELECT FROM pg_timezone_names WHERE name=zone)) THEN RAISE check_violation; END IF;
    INSERT INTO slook.notification_preference(org_id,workspace_id,principal_id) VALUES(o,w,actor) ON CONFLICT DO NOTHING;
    UPDATE slook.notification_preference SET replies=coalesce(on_reply,replies),threads=coalesce(on_thread,threads),
        channel_mentions=coalesce(on_channel,channel_mentions),show_presence=coalesce(visible,show_presence),
        snooze_until=CASE WHEN snooze IS NULL THEN snooze_until WHEN snooze=0 THEN NULL ELSE clock_timestamp()+make_interval(mins=>snooze) END,
        quiet_from=CASE WHEN change_quiet THEN starts ELSE quiet_from END,quiet_to=CASE WHEN change_quiet THEN ends ELSE quiet_to END,
        timezone=CASE WHEN change_quiet THEN zone ELSE timezone END
        WHERE org_id=o AND workspace_id=w AND principal_id=actor;
    PERFORM slook.touch(o,w,actor,'preferences',NULL);
END $$;
CREATE FUNCTION slook.quiet_now(p slook.notification_preference) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT coalesce(p.snooze_until>now(),false) OR coalesce((SELECT CASE WHEN p.quiet_from<p.quiet_to
            THEN clock.minute>=p.quiet_from AND clock.minute<p.quiet_to
            ELSE clock.minute>=p.quiet_from OR clock.minute<p.quiet_to END
        FROM (SELECT extract(hour FROM t)*60+extract(minute FROM t) AS minute FROM (SELECT now() AT TIME ZONE p.timezone AS t) AS wall) AS clock),false);
$$;
-- Lock the channel first, like publication and read cursors. The cap bounds the
-- number of notifications written by one message.
CREATE FUNCTION slook.set_alerts(o uuid,w uuid,c uuid,mode text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation WHERE org_id=o AND workspace_id=w AND id=c AND deleted_at IS NULL FOR UPDATE;
    UPDATE slook.participant SET alerts=mode WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=actor;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF mode='all' AND (SELECT count(*) FROM slook.participant WHERE org_id=o AND conversation_id=c AND alerts='all')>256 THEN RAISE check_violation; END IF;
END $$;
-- Online status follows the directory: a guest only sees people sharing a channel.
CREATE FUNCTION slook.visible_people(o uuid,w uuid,targets uuid[]) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    RETURN QUERY SELECT p.id FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id
        LEFT JOIN slook.notification_preference f ON (f.org_id,f.workspace_id,f.principal_id)=(m.org_id,m.workspace_id,m.principal_id)
        WHERE m.org_id=o AND m.workspace_id=w AND p.id=ANY(targets) AND m.state='active' AND p.state='active' AND p.kind='human'
        AND a.state='active' AND (p.id=actor OR coalesce(f.show_presence,true)) AND slook.directory_access(o,w,actor,p.id) ORDER BY p.id;
END $$;
REVOKE ALL ON FUNCTION slook.set_preferences,slook.quiet_now,slook.set_alerts,slook.visible_people FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.set_preferences,slook.quiet_now,slook.set_alerts,slook.visible_people TO slook_app;

-- Personal choices filter the fan-out. Directs and named mentions always notify.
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
    INSERT INTO slook.inbox SELECT x.org_id,x.conversation_id,x.principal_id,msg.id,x.reason FROM (
        SELECT p.org_id,p.conversation_id,p.principal_id,CASE WHEN direct THEN 'direct'
            WHEN p.principal_id=recipient AND f.following IS DISTINCT FROM false AND coalesce(n.replies,true) THEN 'reply'
            WHEN f.following AND coalesce(n.threads,true) THEN 'thread'
            WHEN p.alerts='all' THEN 'message' END AS reason
        FROM slook.participant p JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
        JOIN identity.account a ON a.id=u.account_id
        LEFT JOIN slook.thread_watch f ON (f.org_id,f.conversation_id,f.thread_id,f.principal_id)=(p.org_id,p.conversation_id,msg.thread_id,p.principal_id)
        LEFT JOIN slook.notification_preference n ON (n.org_id,n.workspace_id,n.principal_id)=(p.org_id,p.workspace_id,p.principal_id)
        WHERE p.org_id=msg.org_id AND p.conversation_id=msg.conversation_id AND p.principal_id<>msg.author_id
          AND u.kind='human' AND u.state='active' AND a.state='active' AND NOT p.muted) AS x WHERE x.reason IS NOT NULL;
    RETURN NEW;
END $$;
CREATE FUNCTION slook.filter_broadcast() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF EXISTS(SELECT FROM slook.notification_preference n JOIN slook.conversation c ON (c.org_id,c.workspace_id)=(n.org_id,n.workspace_id)
        WHERE n.org_id=NEW.org_id AND n.principal_id=NEW.principal_id AND c.id=NEW.conversation_id AND NOT n.channel_mentions) THEN RETURN NULL; END IF;
    -- More specific than the generic entry of someone following every message.
    UPDATE slook.inbox SET reason='channel' WHERE org_id=NEW.org_id AND principal_id=NEW.principal_id AND message_id=NEW.message_id AND reason='message';
    RETURN NEW;
END $$;
CREATE TRIGGER filter_broadcast BEFORE INSERT ON slook.inbox FOR EACH ROW WHEN(NEW.reason='channel') EXECUTE FUNCTION slook.filter_broadcast();
