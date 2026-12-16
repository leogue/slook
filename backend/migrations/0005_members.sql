ALTER TABLE slook.principal ADD COLUMN display_name text NOT NULL DEFAULT 'Member'
    CHECK (length(btrim(display_name)) BETWEEN 1 AND 100);
ALTER TABLE slook.conversation DROP CONSTRAINT conversation_kind_check,
    ADD CONSTRAINT conversation_kind_check CHECK (kind IN ('public_channel','private_channel','direct','group_direct')),
    ADD COLUMN direct_members uuid[],
    ADD CONSTRAINT direct_audience CHECK (
        (kind IN ('public_channel','private_channel') AND direct_members IS NULL)
        OR (kind='direct' AND direct_members IS NOT NULL AND cardinality(direct_members)=2)
        OR (kind='group_direct' AND direct_members IS NOT NULL AND cardinality(direct_members) BETWEEN 3 AND 10)
    );
-- Self-reads of principals remain unchanged. The directory exposes only local
-- display names, IDs and roles, not global account bindings or other workspaces.
CREATE FUNCTION slook.members(o uuid,w uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    RETURN QUERY SELECT jsonb_build_object('id',p.id,'display_name',p.display_name,'role',p.org_role,'self',p.id=actor)
        FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id
        WHERE m.org_id=o AND m.workspace_id=w AND m.state='active' AND p.state='active'
          AND p.kind='human' AND a.state='active' ORDER BY p.id;
END $$;
REVOKE ALL ON FUNCTION slook.members FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.members TO slook_app;

-- Operators only stage an invitation. Approval must name the same global
-- account that the applicant shows to the administrator after a passkey login.
CREATE FUNCTION slook.manage_member(o uuid,w uuid,target uuid,verified_account uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    IF actor=target OR NOT EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND org_role IN ('owner','admin')) THEN
        RAISE insufficient_privilege;
    END IF;
    PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=target AND m.state='active'
            AND p.kind='human' AND p.org_role='member' FOR UPDATE OF p,m;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF verified_account IS NULL THEN
        UPDATE slook.workspace_membership SET state='revoked' WHERE org_id=o AND workspace_id=w AND principal_id=target;
    ELSE
        UPDATE slook.principal p SET state='active' WHERE p.org_id=o AND p.id=target AND p.state='pending'
            AND p.account_id=verified_account AND EXISTS(SELECT FROM identity.account a
                WHERE a.id=p.account_id AND a.state='active' AND a.last_authenticated_at IS NOT NULL);
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    END IF;
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
END $$;
REVOKE ALL ON FUNCTION slook.manage_member FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.manage_member TO slook_app;

CREATE FUNCTION slook.channel_member(o uuid,w uuid,c uuid,target uuid,adding boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant x ON (x.org_id,x.conversation_id)=(ch.org_id,ch.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND ch.creator_id=actor AND x.principal_id=actor
        AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel') FOR UPDATE OF ch;
    IF NOT FOUND OR target=actor THEN RAISE insufficient_privilege; END IF;
    IF adding THEN
        PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
            JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=target
            AND m.state='active' AND p.state='active' AND p.kind='human' AND a.state='active' FOR SHARE OF m,p,a;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
        INSERT INTO slook.participant VALUES(o,w,c,target) ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM slook.participant WHERE org_id=o AND conversation_id=c AND principal_id=target;
    END IF;
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
END $$;
REVOKE ALL ON FUNCTION slook.channel_member FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.channel_member TO slook_app;

-- Audience is immutable. If a member was previously revoked, never restore
-- access to that history: starting a direct then creates a fresh conversation.
CREATE FUNCTION slook.start_direct(o uuid,w uuid,c uuid,others uuid[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; audience uuid[]; matched integer; existing uuid;
BEGIN
    IF others IS NULL OR cardinality(others) NOT BETWEEN 1 AND 9 OR array_position(others,NULL) IS NOT NULL THEN
        RAISE insufficient_privilege;
    END IF;
    actor:=slook.lock_actor(o,w);
    SELECT array_agg(DISTINCT member ORDER BY member) INTO audience FROM unnest(others || actor) AS member;
    IF cardinality(audience)<>cardinality(others)+1 THEN RAISE insufficient_privilege; END IF;
    PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.principal_id=ANY(audience)
        AND m.state='active' AND p.state='active' AND p.kind='human' AND a.state='active' FOR SHARE OF m,p,a;
    GET DIAGNOSTICS matched = ROW_COUNT;
    IF matched<>cardinality(audience) THEN RAISE insufficient_privilege; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(o::text || w::text || audience::text,0));
    SELECT ch.id INTO existing FROM slook.conversation ch WHERE ch.org_id=o AND ch.workspace_id=w
        AND ch.direct_members=audience AND NOT ch.archived AND (SELECT count(*) FROM slook.participant x
            WHERE x.org_id=o AND x.conversation_id=ch.id AND x.principal_id=ANY(audience))=matched LIMIT 1;
    IF FOUND THEN RETURN existing; END IF;
    INSERT INTO slook.conversation(org_id,workspace_id,id,title,kind,creator_id,direct_members)
        VALUES(o,w,c,'Direct',CASE WHEN matched=2 THEN 'direct' ELSE 'group_direct' END,actor,audience);
    INSERT INTO slook.participant SELECT o,w,c,member FROM unnest(audience) AS member;
    RETURN c;
END $$;
REVOKE ALL ON FUNCTION slook.start_direct FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.start_direct TO slook_app;
