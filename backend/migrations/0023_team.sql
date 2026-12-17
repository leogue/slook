-- Organization-local identity, not a second login system. Enrolment still uses
-- identity.enrollment; neither its secret nor a global account id is listed.
ALTER TABLE slook.principal ADD COLUMN guest boolean NOT NULL DEFAULT false,
    ADD COLUMN profile_status text NOT NULL DEFAULT '' CHECK(length(profile_status)<=120),
    ADD COLUMN avatar bytea CHECK(octet_length(avatar)=16384),
    ADD CONSTRAINT guest_role CHECK(NOT guest OR (kind='human' AND org_role='member'));
CREATE TABLE slook.team_event (
    org_id uuid NOT NULL, workspace_id uuid NOT NULL, id bigint GENERATED ALWAYS AS IDENTITY,
    actor_id uuid NOT NULL, action text NOT NULL, target_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(org_id,id),
    FOREIGN KEY(org_id,workspace_id,actor_id) REFERENCES slook.workspace_membership
);
CREATE INDEX team_events_by_workspace ON slook.team_event(org_id,workspace_id,id);
CREATE TABLE slook.invitation (
    org_id uuid NOT NULL, workspace_id uuid NOT NULL, principal_id uuid NOT NULL, issuer_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(org_id,principal_id),
    FOREIGN KEY(org_id,workspace_id,principal_id) REFERENCES slook.workspace_membership,
    FOREIGN KEY(org_id,workspace_id,issuer_id) REFERENCES slook.workspace_membership
);
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['team_event','invitation'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($rule$CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)$rule$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING(true) WITH CHECK(true)',rel);
    END LOOP;
END $$;

CREATE FUNCTION slook.team_admin(o uuid,w uuid,owner_only boolean) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    IF NOT EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND
        (org_role='owner' OR (NOT owner_only AND org_role='admin'))) THEN RAISE insufficient_privilege; END IF;
    RETURN actor;
END $$;
CREATE FUNCTION slook.log_team(o uuid,w uuid,actor uuid,event_name text,target uuid) RETURNS void
LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
    INSERT INTO slook.team_event(org_id,workspace_id,actor_id,action,target_id) VALUES(o,w,actor,event_name,target);
$$;
REVOKE ALL ON FUNCTION slook.team_admin,slook.log_team FROM PUBLIC;

CREATE FUNCTION slook.invite(o uuid,w uuid,pid uuid,aid uuid,label text,limited boolean,token_hash bytea) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.team_admin(o,w,false);
    IF (SELECT count(*) FROM slook.invitation WHERE org_id=o)>=100 OR
       (SELECT count(*) FROM slook.team_event WHERE org_id=o AND action='invite' AND occurred_at>now()-interval '1 hour')>=100 THEN RAISE check_violation; END IF;
    INSERT INTO identity.account(id,state) VALUES(aid,'active');
    INSERT INTO identity.enrollment(digest,account_id) VALUES(token_hash,aid);
    INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role,display_name,guest)
        VALUES(o,pid,'human','pending',aid,'member',label,limited);
    INSERT INTO slook.workspace_membership VALUES(o,w,pid,'active');
    INSERT INTO slook.invitation(org_id,workspace_id,principal_id,issuer_id) VALUES(o,w,pid,actor);
    PERFORM slook.log_team(o,w,actor,'invite',pid);
END $$;
CREATE FUNCTION slook.cancel_invitation(o uuid,w uuid,target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; aid uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.team_admin(o,w,false);
    DELETE FROM slook.invitation WHERE org_id=o AND workspace_id=w AND principal_id=target;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    UPDATE slook.principal SET state='suspended' WHERE org_id=o AND id=target AND state='pending' RETURNING account_id INTO aid;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    DELETE FROM identity.enrollment WHERE account_id=aid;
    UPDATE slook.workspace_membership SET state='revoked' WHERE org_id=o AND workspace_id=w AND principal_id=target;
    PERFORM slook.log_team(o,w,actor,'cancel_invitation',target);
END $$;

-- Keep the existing operator provision path. Only approval after an actual
-- passkey login activates a pending identity, never role or suspension changes.
CREATE OR REPLACE FUNCTION slook.manage_member(o uuid,w uuid,target uuid,verified_account uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.team_admin(o,w,false);
    PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=target AND m.state='active' AND target<>actor
        AND p.kind='human' AND p.org_role='member' FOR UPDATE OF p,m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF verified_account IS NULL THEN
        IF EXISTS(SELECT FROM slook.invitation WHERE org_id=o AND principal_id=target) THEN RAISE SQLSTATE 'SL409'; END IF;
        UPDATE slook.workspace_membership SET state='revoked' WHERE org_id=o AND workspace_id=w AND principal_id=target;
        PERFORM slook.log_team(o,w,actor,'revoke',target);
    ELSE
        UPDATE slook.principal p SET state='active' WHERE p.org_id=o AND p.id=target AND p.state='pending'
            AND p.account_id=verified_account AND EXISTS(SELECT FROM identity.account a WHERE a.id=p.account_id AND a.state='active' AND a.last_authenticated_at IS NOT NULL);
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        DELETE FROM slook.invitation WHERE org_id=o AND principal_id=target;
        PERFORM slook.log_team(o,w,actor,'approve',target);
    END IF;
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
END $$;

CREATE FUNCTION slook.team_action(o uuid,w uuid,target uuid,op text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; person slook.principal;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.team_admin(o,w,true);
    SELECT p.* INTO person FROM slook.principal p JOIN slook.workspace_membership m ON (m.org_id,m.principal_id)=(p.org_id,p.id)
        WHERE p.org_id=o AND p.id=target AND p.kind='human' AND p.org_role<>'owner' AND p.id<>actor
          AND m.workspace_id=w AND m.state='active' AND p.state IN ('active','suspended') FOR UPDATE OF p;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    CASE op
    WHEN 'admin','member' THEN
        IF person.guest OR person.state<>'active' THEN RAISE insufficient_privilege; END IF;
        IF person.org_role=op THEN RETURN; END IF;
        UPDATE slook.principal SET org_role=op WHERE org_id=o AND id=target;
    WHEN 'suspend' THEN
        IF person.state<>'active' THEN RAISE SQLSTATE 'SL409'; END IF;
        UPDATE slook.principal SET state='suspended',org_role='member' WHERE org_id=o AND id=target;
        DELETE FROM slook.participant WHERE org_id=o AND principal_id=target;
    WHEN 'reactivate' THEN
        IF person.state<>'suspended' OR NOT EXISTS(SELECT FROM identity.account WHERE id=person.account_id AND state='active' AND last_authenticated_at IS NOT NULL)
            THEN RAISE insufficient_privilege; END IF;
        UPDATE slook.principal SET state='active' WHERE org_id=o AND id=target;
    ELSE RAISE check_violation;
    END CASE;
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
    PERFORM slook.log_team(o,w,actor,op,target);
END $$;
CREATE FUNCTION slook.team_list(o uuid,w uuid,view_name text,cursor_id bigint) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    PERFORM slook.team_admin(o,w,false);
    CASE view_name
    WHEN 'events' THEN
        RETURN QUERY SELECT jsonb_build_object('id',id,'actor_id',actor_id,'action',action,'target_id',target_id,'occurred_at',occurred_at)
            FROM slook.team_event WHERE org_id=o AND workspace_id=w AND (cursor_id IS NULL OR id<cursor_id) ORDER BY id DESC LIMIT 50;
    WHEN 'invitations' THEN
        RETURN QUERY SELECT jsonb_build_object('principal_id',p.id,'display_name',p.display_name,'guest',p.guest,'created_at',i.created_at,
            'state',CASE WHEN a.last_authenticated_at IS NOT NULL THEN 'awaiting_approval'
                WHEN e.expires_at>clock_timestamp() THEN 'pending' WHEN e.account_id IS NULL THEN 'enrolled' ELSE 'expired' END)
            FROM slook.invitation i JOIN slook.principal p ON (p.org_id,p.id)=(i.org_id,i.principal_id)
            JOIN identity.account a ON a.id=p.account_id LEFT JOIN identity.enrollment e ON e.account_id=a.id
            WHERE i.org_id=o AND i.workspace_id=w ORDER BY i.created_at DESC LIMIT 100;
    WHEN 'suspended' THEN
        RETURN QUERY SELECT jsonb_build_object('principal_id',p.id,'display_name',p.display_name,'guest',p.guest)
            FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
            WHERE m.org_id=o AND m.workspace_id=w AND m.state='active' AND p.state='suspended' AND p.kind='human' ORDER BY p.id;
    ELSE RAISE check_violation;
    END CASE;
END $$;

CREATE FUNCTION slook.profile(o uuid,w uuid,label text,blurb text,pixels bytea,clear_avatar boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    UPDATE slook.principal SET display_name=coalesce(label,display_name),profile_status=coalesce(blurb,profile_status),
        avatar=CASE WHEN clear_avatar THEN NULL ELSE coalesce(pixels,avatar) END WHERE org_id=o AND id=actor;
END $$;
CREATE FUNCTION slook.directory_access(o uuid,w uuid,actor uuid,target uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
    SELECT actor=target OR EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND NOT guest)
        OR EXISTS(SELECT FROM slook.participant a JOIN slook.participant b ON (b.org_id,b.conversation_id)=(a.org_id,a.conversation_id)
            WHERE a.org_id=o AND a.workspace_id=w AND a.principal_id=actor AND b.principal_id=target);
$$;
REVOKE ALL ON FUNCTION slook.directory_access FROM PUBLIC;
CREATE OR REPLACE FUNCTION slook.members(o uuid,w uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    RETURN QUERY SELECT jsonb_build_object('id',p.id,'display_name',p.display_name,'role',p.org_role,'self',p.id=actor,
        'guest',p.guest,'status',p.profile_status,'has_avatar',p.avatar IS NOT NULL)
        FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.state='active'
        AND p.state='active' AND p.kind='human' AND a.state='active' AND slook.directory_access(o,w,actor,p.id) ORDER BY p.id;
END $$;
CREATE FUNCTION slook.avatar(o uuid,w uuid,target uuid) RETURNS bytea
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; pixels bytea;
BEGIN
    actor:=slook.lock_actor(o,w);
    SELECT p.avatar INTO pixels FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.state='active' AND p.id=target
        AND p.state='active' AND p.kind='human' AND a.state='active' AND slook.directory_access(o,w,actor,p.id);
    IF pixels IS NULL THEN RAISE insufficient_privilege; END IF;
    RETURN pixels;
END $$;
REVOKE ALL ON FUNCTION slook.invite,slook.cancel_invitation,slook.team_action,slook.team_list,slook.profile,slook.avatar FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.invite,slook.cancel_invitation,slook.team_action,slook.team_list,slook.profile,slook.avatar TO slook_app;

-- Guest access is explicit, even for public channels. RLS propagates this to
-- history, search, attachments, reverse references, exports and live cursors.
CREATE POLICY guest_boundary ON slook.conversation AS RESTRICTIVE FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.principal u WHERE u.org_id=conversation.org_id AND NOT u.guest)
    OR EXISTS(SELECT FROM slook.participant p WHERE (p.org_id,p.conversation_id)=(conversation.org_id,conversation.id)));
CREATE FUNCTION slook.guest_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME='conversation' THEN
        IF EXISTS(SELECT FROM slook.principal WHERE org_id=NEW.org_id AND guest AND (id=NEW.creator_id OR id=ANY(NEW.direct_members))) THEN RAISE insufficient_privilege; END IF;
    ELSIF TG_TABLE_NAME='participant' THEN
        IF EXISTS(SELECT FROM slook.principal WHERE org_id=NEW.org_id AND id=NEW.principal_id AND guest
            AND (NEW.manager OR account_id=NULLIF(current_setting('slook.account_id',true),'')::uuid)) THEN RAISE insufficient_privilege; END IF;
    ELSIF TG_TABLE_NAME='message_reference' THEN
        IF EXISTS(SELECT FROM slook.principal u WHERE u.org_id=NEW.org_id AND u.guest AND u.account_id=NULLIF(current_setting('slook.account_id',true),'')::uuid
            AND NOT EXISTS(SELECT FROM slook.participant WHERE org_id=NEW.org_id AND conversation_id=NEW.source_channel AND principal_id=u.id)) THEN RAISE insufficient_privilege; END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER guest_conversation BEFORE INSERT OR UPDATE OF creator_id ON slook.conversation FOR EACH ROW EXECUTE FUNCTION slook.guest_guard();
CREATE TRIGGER guest_participant BEFORE INSERT OR UPDATE OF manager ON slook.participant FOR EACH ROW EXECUTE FUNCTION slook.guest_guard();
CREATE TRIGGER guest_reference BEFORE INSERT ON slook.message_reference FOR EACH ROW EXECUTE FUNCTION slook.guest_guard();
