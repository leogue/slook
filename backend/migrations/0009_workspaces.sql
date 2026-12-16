CREATE FUNCTION slook.create_workspace(o uuid,source_id uuid,destination uuid,title text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,source_id);
    IF NOT EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND org_role IN ('admin','owner')) THEN
        RAISE insufficient_privilege;
    END IF;
    IF length(btrim(title)) NOT BETWEEN 1 AND 100 THEN RAISE check_violation; END IF;
    INSERT INTO slook.workspace(org_id,id,name) VALUES(o,destination,btrim(title));
    INSERT INTO slook.workspace_membership VALUES(o,destination,actor,'active');
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
END $$;
REVOKE ALL ON FUNCTION slook.create_workspace FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.create_workspace TO slook_app;

-- The administrator must belong to both workspaces. The target must be an
-- active human in the shared source; no account or directory lookup by UUID.
CREATE FUNCTION slook.share_workspace(o uuid,source_id uuid,destination uuid,target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,source_id);
    IF actor=target OR source_id=destination OR NOT EXISTS(
        SELECT FROM slook.principal WHERE org_id=o AND id=actor AND org_role IN ('admin','owner')
    ) THEN RAISE insufficient_privilege; END IF;
    PERFORM slook.lock_actor(o,destination);
    PERFORM FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id
        WHERE m.org_id=o AND m.workspace_id=source_id AND m.principal_id=target AND m.state='active'
          AND p.state='active' AND p.kind='human' AND p.org_role='member' AND a.state='active' FOR SHARE OF m,p,a;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    INSERT INTO slook.workspace_membership AS existing VALUES(o,destination,target,'active')
        ON CONFLICT (org_id,workspace_id,principal_id) DO UPDATE SET state='active' WHERE existing.state='revoked';
    IF FOUND THEN UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o; END IF;
END $$;
REVOKE ALL ON FUNCTION slook.share_workspace FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.share_workspace TO slook_app;
