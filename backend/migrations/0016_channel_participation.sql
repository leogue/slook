-- Participation details are not public just because a channel is readable.
CREATE FUNCTION slook.channel_directory(o uuid,w uuid,c uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.participant WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=actor FOR SHARE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    RETURN QUERY SELECT jsonb_build_object('id',p.id,'display_name',p.display_name,'kind',p.kind,
        'self',p.id=actor,'creator',p.id=ch.creator_id)
        FROM slook.participant x JOIN slook.conversation ch ON (ch.org_id,ch.id)=(x.org_id,x.conversation_id)
        JOIN slook.principal p ON (p.org_id,p.id)=(x.org_id,x.principal_id)
        JOIN slook.workspace_membership m ON (m.org_id,m.workspace_id,m.principal_id)=(x.org_id,x.workspace_id,x.principal_id)
        LEFT JOIN identity.account a ON a.id=p.account_id
        WHERE x.org_id=o AND x.workspace_id=w AND x.conversation_id=c AND m.state='active' AND p.state='active'
          AND ((p.kind='human' AND a.state='active') OR p.kind='agent') ORDER BY p.id;
END $$;

CREATE FUNCTION slook.leave_channel(o uuid,w uuid,c uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation WHERE org_id=o AND workspace_id=w AND id=c AND creator_id<>actor
        AND kind IN ('public_channel','private_channel') FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    DELETE FROM slook.participant WHERE org_id=o AND workspace_id=w AND conversation_id=c AND principal_id=actor;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    UPDATE slook.organization SET access_epoch=access_epoch+1 WHERE org_id=o;
END $$;
REVOKE ALL ON FUNCTION slook.channel_directory,slook.leave_channel FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.channel_directory,slook.leave_channel TO slook_app;
