-- Workspace groups are not conversations: membership alone grants no read access.
CREATE TABLE slook.team_group (
    org_id uuid NOT NULL,workspace_id uuid NOT NULL,id uuid NOT NULL,
    handle text NOT NULL CHECK(handle ~ '^[a-z][a-z0-9_-]{0,39}$' AND handle NOT IN ('here','channel','everyone')),
    PRIMARY KEY(org_id,workspace_id,id), UNIQUE(org_id,workspace_id,handle),
    FOREIGN KEY(org_id,workspace_id) REFERENCES slook.workspace
);
CREATE TABLE slook.group_member (
    org_id uuid NOT NULL,workspace_id uuid NOT NULL,group_id uuid NOT NULL,principal_id uuid NOT NULL,
    PRIMARY KEY(org_id,workspace_id,group_id,principal_id),
    FOREIGN KEY(org_id,workspace_id,group_id) REFERENCES slook.team_group ON DELETE CASCADE,
    FOREIGN KEY(org_id,workspace_id,principal_id) REFERENCES slook.workspace_membership
);
CREATE INDEX groups_by_member ON slook.group_member(org_id,principal_id,workspace_id);
CREATE TABLE slook.group_permission (
    org_id uuid NOT NULL,workspace_id uuid NOT NULL,conversation_id uuid NOT NULL,group_id uuid NOT NULL,
    publish boolean NOT NULL,moderate boolean NOT NULL,CHECK(publish OR moderate),
    PRIMARY KEY(org_id,conversation_id,group_id),
    FOREIGN KEY(org_id,workspace_id,conversation_id) REFERENCES slook.conversation(org_id,workspace_id,id),
    FOREIGN KEY(org_id,workspace_id,group_id) REFERENCES slook.team_group ON DELETE CASCADE
);
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['team_group','group_member','group_permission'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($rule$CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK(org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)$rule$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING(true) WITH CHECK(true)',rel);
        EXECUTE format('CREATE POLICY group_directory ON slook.%1$I FOR SELECT TO slook_app USING (
            EXISTS(SELECT FROM slook.workspace_membership m JOIN slook.principal u ON (u.org_id,u.id)=(m.org_id,m.principal_id)
                WHERE (m.org_id,m.workspace_id)=(%1$I.org_id,%1$I.workspace_id) AND NOT u.guest))',rel);
        EXECUTE format('GRANT SELECT ON slook.%I TO slook_app',rel);
    END LOOP;
END $$;
CREATE POLICY current_channel ON slook.group_permission AS RESTRICTIVE FOR SELECT TO slook_app USING (
    EXISTS(SELECT FROM slook.participant p WHERE (p.org_id,p.conversation_id)=(group_permission.org_id,group_permission.conversation_id)));

CREATE FUNCTION slook.group_cleanup() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF TG_TABLE_NAME='workspace_membership' THEN
        DELETE FROM slook.group_member WHERE org_id=NEW.org_id AND workspace_id=NEW.workspace_id AND principal_id=NEW.principal_id;
    ELSIF TG_TABLE_NAME='principal' THEN
        DELETE FROM slook.group_member WHERE org_id=NEW.org_id AND principal_id=NEW.id;
    ELSE
        DELETE FROM slook.group_permission WHERE org_id=NEW.org_id AND conversation_id=NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER remove_workspace_groups AFTER UPDATE OF state ON slook.workspace_membership FOR EACH ROW WHEN(NEW.state='revoked') EXECUTE FUNCTION slook.group_cleanup();
CREATE TRIGGER remove_suspended_groups AFTER UPDATE OF state ON slook.principal FOR EACH ROW WHEN(NEW.state='suspended') EXECUTE FUNCTION slook.group_cleanup();
CREATE TRIGGER remove_channel_grants AFTER UPDATE OF deleted_at ON slook.conversation FOR EACH ROW WHEN(NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION slook.group_cleanup();

CREATE FUNCTION slook.change_group(o uuid,w uuid,g uuid,op text,label text,target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.team_admin(o,w,false);
    IF op='create' THEN
        IF (SELECT count(*) FROM slook.team_group WHERE org_id=o AND workspace_id=w)>=100 THEN RAISE check_violation; END IF;
        INSERT INTO slook.team_group VALUES(o,w,g,label) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RAISE SQLSTATE 'SL409'; END IF;
    ELSE
        PERFORM FROM slook.team_group WHERE org_id=o AND workspace_id=w AND id=g FOR UPDATE;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        CASE op
        WHEN 'delete' THEN DELETE FROM slook.team_group WHERE org_id=o AND workspace_id=w AND id=g;
        WHEN 'rename' THEN
            IF EXISTS(SELECT FROM slook.team_group WHERE org_id=o AND workspace_id=w AND handle=label AND id<>g) THEN RAISE SQLSTATE 'SL409'; END IF;
            UPDATE slook.team_group SET handle=label WHERE org_id=o AND workspace_id=w AND id=g;
        WHEN 'add' THEN
            PERFORM FROM slook.workspace_membership m JOIN slook.principal u ON (u.org_id,u.id)=(m.org_id,m.principal_id)
                JOIN identity.account a ON a.id=u.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=target AND m.state='active'
                AND u.state='active' AND u.kind='human' AND NOT u.guest AND a.state='active';
            IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
            INSERT INTO slook.group_member VALUES(o,w,g,target) ON CONFLICT DO NOTHING;
            IF NOT FOUND THEN RETURN; END IF;
            IF (SELECT count(*) FROM slook.group_member WHERE org_id=o AND workspace_id=w AND group_id=g)>100 THEN RAISE check_violation; END IF;
        WHEN 'remove' THEN
            DELETE FROM slook.group_member WHERE org_id=o AND workspace_id=w AND group_id=g AND principal_id=target;
            IF NOT FOUND THEN RETURN; END IF;
        ELSE RAISE check_violation;
        END CASE;
    END IF;
    PERFORM slook.log_team(o,w,actor,'group_'||op,g);
END $$;
CREATE FUNCTION slook.grant_group(o uuid,w uuid,c uuid,g uuid,post_right boolean,mod_right boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.tools_actor(o,w,c);
    PERFORM FROM slook.conversation WHERE org_id=o AND id=c AND creator_id=actor AND kind IN ('private_channel','public_channel');
    IF NOT FOUND OR NOT EXISTS(SELECT FROM slook.team_group WHERE org_id=o AND workspace_id=w AND id=g) THEN RAISE insufficient_privilege; END IF;
    IF post_right OR mod_right THEN
        INSERT INTO slook.group_permission VALUES(o,w,c,g,post_right,mod_right) ON CONFLICT(org_id,conversation_id,group_id)
            DO UPDATE SET publish=post_right,moderate=mod_right;
    ELSE
        DELETE FROM slook.group_permission WHERE org_id=o AND conversation_id=c AND group_id=g;
    END IF;
    -- Do not leak a private channel identifier to workspace administrators.
    PERFORM slook.log_team(o,w,actor,CASE WHEN post_right OR mod_right THEN 'group_grant' ELSE 'group_revoke' END,g);
END $$;
REVOKE ALL ON FUNCTION slook.change_group,slook.grant_group FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.change_group,slook.grant_group TO slook_app;

-- Invoker rights: the application sees only its participation. Inside a locked
-- definer command we still require the specific actor to be a participant.
CREATE FUNCTION slook.group_right(o uuid,c uuid,actor uuid,moderating boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
    SELECT EXISTS(SELECT FROM slook.group_permission g JOIN slook.group_member m USING(org_id,workspace_id,group_id)
        JOIN slook.participant p ON (p.org_id,p.conversation_id,p.principal_id)=(g.org_id,g.conversation_id,m.principal_id)
        WHERE g.org_id=o AND g.conversation_id=c AND m.principal_id=actor AND CASE WHEN moderating THEN g.moderate ELSE g.publish END);
$$;
REVOKE ALL ON FUNCTION slook.group_right FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.group_right TO slook_app;
CREATE OR REPLACE FUNCTION slook.check_posting() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE holder uuid; writer uuid;
BEGIN
    SELECT creator_id INTO holder FROM slook.conversation WHERE org_id=NEW.org_id AND id=NEW.conversation_id AND posting='managers';
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME='message' THEN writer:=NEW.author_id;
    ELSE SELECT author_id INTO writer FROM slook.message WHERE org_id=NEW.org_id AND id=NEW.message_id; END IF;
    IF writer IS DISTINCT FROM holder AND NOT EXISTS(SELECT FROM slook.participant WHERE org_id=NEW.org_id
        AND conversation_id=NEW.conversation_id AND principal_id=writer AND manager)
        AND NOT slook.group_right(NEW.org_id,NEW.conversation_id,writer,false) THEN RAISE insufficient_privilege; END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION slook.moderate(o uuid,w uuid,c uuid,mid uuid,expected bigint) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; holder uuid; writer uuid; v bigint; pos bigint;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    SELECT ch.creator_id INTO holder FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.id=c AND ch.kind IN ('public_channel','private_channel') AND p.principal_id=actor
        AND (ch.creator_id=actor OR p.manager OR slook.group_right(o,c,actor,true));
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT author_id,version INTO writer,v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL;
    IF NOT FOUND OR actor=writer OR writer=holder OR (actor<>holder AND (slook.group_right(o,c,writer,true) OR EXISTS(SELECT FROM slook.participant WHERE org_id=o
        AND conversation_id=c AND principal_id=writer AND manager))) THEN RAISE insufficient_privilege; END IF;
    IF v IS DISTINCT FROM expected THEN RAISE SQLSTATE 'SL412'; END IF;
    UPDATE slook.message SET body=NULL,version=version+1 WHERE org_id=o AND id=mid;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v+1,'deleted');
    INSERT INTO slook.outbox VALUES(o,c,pos);
    RETURN v+1;
END $$;

-- Expand the handle's stable ID only once, inside the publication transaction.
CREATE FUNCTION slook.publish_group(o uuid,w uuid,c uuid,t uuid,new_thread boolean,mid uuid,
    client_key uuid,fingerprint bytea,content text,mode text,src uuid,src_version bigint,targets uuid[],broadcast boolean,g uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; audience uuid[];
BEGIN
    IF g IS NULL THEN
        RETURN slook.publish_enriched(o,w,c,t,new_thread,mid,client_key,fingerprint,content,mode,src,src_version,targets,broadcast);
    END IF;
    actor:=slook.tools_actor(o,w,c);
    IF NOT EXISTS(SELECT FROM slook.receipt r WHERE r.org_id=o AND r.conversation_id=c AND r.author_id=actor AND r.client_key=publish_group.client_key) THEN
        IF broadcast OR cardinality(targets)<>0 OR NOT EXISTS(SELECT FROM slook.team_group WHERE org_id=o AND workspace_id=w AND id=g)
            OR EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND guest)
            OR NOT EXISTS(SELECT FROM slook.conversation WHERE org_id=o AND id=c AND kind IN ('public_channel','private_channel')) THEN RAISE insufficient_privilege; END IF;
        audience:=ARRAY(SELECT m.principal_id FROM slook.group_member m JOIN slook.participant p ON (p.org_id,p.workspace_id,p.principal_id)=(m.org_id,m.workspace_id,m.principal_id)
            WHERE m.org_id=o AND m.workspace_id=w AND m.group_id=g AND p.conversation_id=c ORDER BY m.principal_id LIMIT 21);
        IF cardinality(audience)>20 THEN RAISE check_violation; END IF;
    END IF;
    RETURN slook.publish_enriched(o,w,c,t,new_thread,mid,client_key,fingerprint,content,mode,src,src_version,coalesce(audience,'{}'::uuid[]),false);
END $$;
REVOKE ALL ON FUNCTION slook.publish_group FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.publish_group TO slook_app;
