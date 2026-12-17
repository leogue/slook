-- Channel administration. Direct audiences are never managed as channels.
ALTER TABLE slook.conversation
    ADD COLUMN topic text NOT NULL DEFAULT '' CHECK (length(topic)<=250),
    ADD COLUMN description text NOT NULL DEFAULT '' CHECK (length(description)<=2000),
    ADD COLUMN posting text NOT NULL DEFAULT 'participants' CHECK (posting IN ('participants','managers')),
    ADD COLUMN settings_version bigint NOT NULL DEFAULT 1 CHECK (settings_version>0),
    ADD COLUMN deleted_at timestamptz,
    ADD CONSTRAINT removed_is_archived CHECK (deleted_at IS NULL OR archived);
ALTER TABLE slook.participant
    ADD COLUMN manager boolean NOT NULL DEFAULT false,
    ADD COLUMN favorite boolean NOT NULL DEFAULT false,
    ADD COLUMN section text NOT NULL DEFAULT '' CHECK(length(section)<=60);
CREATE POLICY not_removed ON slook.conversation AS RESTRICTIVE FOR SELECT TO slook_app USING (deleted_at IS NULL);

-- Only personal settings use the caller's row. They do not advance shared cursors.
CREATE FUNCTION slook.organize(o uuid,w uuid,c uuid,star boolean,folder text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    UPDATE slook.participant SET favorite=coalesce(star,favorite),section=coalesce(folder,section)
        WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=actor;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END $$;
REVOKE ALL ON FUNCTION slook.organize FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.organize TO slook_app;

-- Lock order is shared with revocation: organization, identity/membership, channel.
-- creator_id remains the single current holder of ownership, not a second role.
CREATE FUNCTION slook.configure_channel(o uuid,w uuid,c uuid,expected bigint,op text,label text,subject text,details text,
    policy_name text,target uuid,confirmed_seq bigint) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; ch slook.conversation; is_owner boolean; delegated boolean;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    SELECT * INTO ch FROM slook.conversation WHERE org_id=o AND workspace_id=w AND id=c
        AND kind IN ('public_channel','private_channel') AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT manager INTO delegated FROM slook.participant WHERE org_id=o AND conversation_id=c AND principal_id=actor FOR SHARE;
    is_owner:=ch.creator_id=actor;
    IF NOT FOUND OR NOT (is_owner OR (delegated AND op='edit')) THEN RAISE insufficient_privilege; END IF;
    IF expected IS DISTINCT FROM ch.settings_version THEN RAISE SQLSTATE 'SL412'; END IF;
    IF ch.archived AND op NOT IN ('restore','delete') THEN RAISE SQLSTATE 'SL409'; END IF;
    CASE op
    WHEN 'edit' THEN
        UPDATE slook.conversation SET title=coalesce(label,title),topic=coalesce(subject,topic),description=coalesce(details,description)
            WHERE org_id=o AND id=c;
    WHEN 'posting' THEN
        IF policy_name IS NULL OR policy_name NOT IN ('participants','managers') THEN RAISE check_violation; END IF;
        UPDATE slook.conversation SET posting=policy_name WHERE org_id=o AND id=c;
    WHEN 'archive','restore' THEN
        IF op='restore' AND NOT ch.archived THEN RAISE SQLSTATE 'SL409'; END IF;
        UPDATE slook.conversation SET archived=(op='archive') WHERE org_id=o AND id=c;
    WHEN 'private','public' THEN
        IF (op='private')=(ch.kind='private_channel') THEN RAISE SQLSTATE 'SL409'; END IF;
        -- No silent publication of messages posted after the confirmation screen.
        IF op='public' AND confirmed_seq IS DISTINCT FROM ch.last_seq THEN RAISE SQLSTATE 'SL412'; END IF;
        UPDATE slook.conversation SET kind=CASE WHEN op='private' THEN 'private_channel' ELSE 'public_channel' END WHERE org_id=o AND id=c;
    WHEN 'promote','demote','transfer' THEN
        IF target=actor THEN RAISE check_violation; END IF;
        PERFORM FROM slook.participant p JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
            JOIN slook.workspace_membership m ON (m.org_id,m.workspace_id,m.principal_id)=(p.org_id,p.workspace_id,p.principal_id)
            JOIN identity.account a ON a.id=u.account_id
            WHERE p.org_id=o AND p.conversation_id=c AND p.principal_id=target AND u.kind='human' AND u.state='active'
            AND m.state='active' AND a.state='active' FOR UPDATE OF p FOR SHARE OF u,m,a;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        UPDATE slook.participant SET manager=(op='promote') WHERE org_id=o AND conversation_id=c AND principal_id=target;
        IF op='transfer' THEN
            UPDATE slook.conversation SET creator_id=target WHERE org_id=o AND id=c;
            -- Do not carry an agent delegated by the previous owner across transfers.
            DELETE FROM slook.participant p USING slook.principal u WHERE p.org_id=o AND p.conversation_id=c
                AND (u.org_id,u.id)=(p.org_id,p.principal_id) AND u.kind='agent';
        END IF;
    WHEN 'delete' THEN
        IF NOT ch.archived THEN RAISE SQLSTATE 'SL409'; END IF;
        IF confirmed_seq IS DISTINCT FROM ch.last_seq THEN RAISE SQLSTATE 'SL412'; END IF;
        -- Reuse message deletion triggers (documents, vectors, edit history, S3 queue).
        UPDATE slook.message SET body=NULL,version=version+1 WHERE org_id=o AND conversation_id=c AND body IS NOT NULL;
        DELETE FROM slook.participant WHERE org_id=o AND conversation_id=c;
        UPDATE slook.conversation SET deleted_at=clock_timestamp(),title='Deleted',topic='',description='' WHERE org_id=o AND id=c;
    ELSE RAISE check_violation;
    END CASE;
    UPDATE slook.conversation SET settings_version=settings_version+1 WHERE org_id=o AND id=c;
    IF op NOT IN ('edit','posting') THEN UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o; END IF;
    RETURN ch.settings_version+1;
END $$;
REVOKE ALL ON FUNCTION slook.configure_channel FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.configure_channel TO slook_app;

-- A manager may invite or remove ordinary members, never an owner, agent or peer.
CREATE OR REPLACE FUNCTION slook.channel_member(o uuid,w uuid,c uuid,target uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; holder uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    SELECT ch.creator_id INTO holder FROM slook.conversation ch JOIN slook.participant x ON (x.org_id,x.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND (ch.creator_id=actor OR x.manager) AND x.principal_id=actor
        AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel') FOR UPDATE OF ch;
    IF NOT FOUND OR target=actor OR target=holder THEN RAISE insufficient_privilege; END IF;
    IF actor<>holder AND EXISTS(SELECT FROM slook.participant p JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
        WHERE p.org_id=o AND p.conversation_id=c AND p.principal_id=target AND (p.manager OR u.kind<>'human')) THEN RAISE insufficient_privilege; END IF;
    IF adding THEN
        PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
            JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=target
            AND m.state='active' AND p.state='active' AND p.kind='human' AND a.state='active' FOR SHARE OF m,p,a;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        INSERT INTO slook.participant(org_id,workspace_id,conversation_id,principal_id) VALUES(o,w,c,target) ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM slook.participant WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=target;
    END IF;
    IF FOUND THEN UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o; END IF;
END $$;

CREATE OR REPLACE FUNCTION slook.channel_directory(o uuid,w uuid,c uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.participant WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=actor FOR SHARE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    RETURN QUERY SELECT jsonb_build_object('id',p.id,'display_name',p.display_name,'kind',p.kind,
        'self',p.id=actor,'creator',p.id=ch.creator_id,'manager',x.manager)
        FROM slook.participant x JOIN slook.conversation ch ON (ch.org_id,ch.id)=(x.org_id,x.conversation_id)
        JOIN slook.principal p ON (p.org_id,p.id)=(x.org_id,x.principal_id)
        JOIN slook.workspace_membership m ON (m.org_id,m.workspace_id,m.principal_id)=(x.org_id,x.workspace_id,x.principal_id)
        LEFT JOIN identity.account a ON a.id=p.account_id
        WHERE x.org_id=o AND x.workspace_id=w AND x.conversation_id=c AND m.state='active' AND p.state='active'
          AND ((p.kind='human' AND a.state='active') OR p.kind='agent') ORDER BY p.id;
END $$;

-- The publication commands already lock the channel. Enforce the policy at the
-- final write, including replies, edits, and attachments reserved before a change.
CREATE FUNCTION slook.check_posting() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE holder uuid; writer uuid;
BEGIN
    SELECT creator_id INTO holder FROM slook.conversation WHERE org_id=NEW.org_id AND id=NEW.conversation_id AND posting='managers';
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME='message' THEN writer:=NEW.author_id;
    ELSE SELECT author_id INTO writer FROM slook.message WHERE org_id=NEW.org_id AND id=NEW.message_id; END IF;
    IF writer IS DISTINCT FROM holder AND NOT EXISTS(SELECT FROM slook.participant WHERE org_id=NEW.org_id
        AND conversation_id=NEW.conversation_id AND principal_id=writer AND manager) THEN RAISE insufficient_privilege; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER posting_message BEFORE INSERT OR UPDATE OF body ON slook.message FOR EACH ROW WHEN (NEW.body IS NOT NULL) EXECUTE FUNCTION slook.check_posting();
CREATE TRIGGER posting_document BEFORE INSERT ON slook.attachment FOR EACH ROW EXECUTE FUNCTION slook.check_posting();
CREATE TRIGGER posting_file BEFORE INSERT OR UPDATE OF state ON slook.file_object FOR EACH ROW WHEN (NEW.state<>'garbage') EXECUTE FUNCTION slook.check_posting();

-- Moderation has a separate command. No manager can rewrite another person's words.
CREATE FUNCTION slook.moderate(o uuid,w uuid,c uuid,mid uuid,expected bigint) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; holder uuid; writer uuid; v bigint; pos bigint;
BEGIN
    actor:=slook.tools_actor(o,w,c);
    SELECT ch.creator_id INTO holder FROM slook.conversation ch JOIN slook.participant p ON (p.org_id,p.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.id=c AND ch.kind IN ('public_channel','private_channel') AND p.principal_id=actor AND (ch.creator_id=actor OR p.manager);
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    SELECT author_id,version INTO writer,v FROM slook.message WHERE org_id=o AND conversation_id=c AND id=mid AND body IS NOT NULL;
    IF NOT FOUND OR actor=writer OR writer=holder OR (actor<>holder AND EXISTS(SELECT FROM slook.participant WHERE org_id=o
        AND conversation_id=c AND principal_id=writer AND manager)) THEN RAISE insufficient_privilege; END IF;
    IF v IS DISTINCT FROM expected THEN RAISE SQLSTATE 'SL412'; END IF;
    UPDATE slook.message SET body=NULL,version=version+1 WHERE org_id=o AND id=mid;
    UPDATE slook.conversation SET last_seq=last_seq+1 WHERE org_id=o AND id=c RETURNING last_seq INTO pos;
    INSERT INTO slook.change_log VALUES(o,c,pos,mid,v+1,'deleted');
    INSERT INTO slook.outbox VALUES(o,c,pos);
    RETURN v+1;
END $$;
REVOKE ALL ON FUNCTION slook.moderate FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.moderate TO slook_app;
