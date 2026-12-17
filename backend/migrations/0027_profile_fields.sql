-- Directory fields expected by companies. The e-mail address identifies and lets people
-- reach a colleague: it never signs anyone in and never recovers an account.
ALTER TABLE slook.principal
    ADD COLUMN given_name text NOT NULL DEFAULT '' CHECK(length(given_name)<=100),
    ADD COLUMN family_name text NOT NULL DEFAULT '' CHECK(length(family_name)<=100),
    ADD COLUMN email text NOT NULL DEFAULT '' CHECK(email='' OR (length(email)<=254 AND email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]+$')),
    ADD COLUMN job_title text NOT NULL DEFAULT '' CHECK(length(job_title)<=100);

DROP FUNCTION slook.profile(uuid,uuid,text,text,bytea,boolean);
CREATE FUNCTION slook.profile(o uuid,w uuid,label text,blurb text,pixels bytea,clear_avatar boolean,
    first_name text,last_name text,mail text,title text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    UPDATE slook.principal SET display_name=coalesce(label,display_name),profile_status=coalesce(blurb,profile_status),
        avatar=CASE WHEN clear_avatar THEN NULL ELSE coalesce(pixels,avatar) END,
        given_name=coalesce(first_name,given_name),family_name=coalesce(last_name,family_name),
        email=coalesce(lower(mail),email),job_title=coalesce(title,job_title)
        WHERE org_id=o AND id=actor;
END $$;
REVOKE ALL ON FUNCTION slook.profile FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.profile TO slook_app;

-- Same audience as before: a guest still only sees the people sharing a conversation.
CREATE OR REPLACE FUNCTION slook.members(o uuid,w uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    RETURN QUERY SELECT jsonb_build_object('id',p.id,'display_name',p.display_name,'role',p.org_role,'self',p.id=actor,
        'guest',p.guest,'status',p.profile_status,'has_avatar',p.avatar IS NOT NULL,
        'given_name',p.given_name,'family_name',p.family_name,'email',p.email,'title',p.job_title)
        FROM slook.workspace_membership m JOIN slook.principal p ON (p.org_id,p.id)=(m.org_id,m.principal_id)
        JOIN identity.account a ON a.id=p.account_id WHERE m.org_id=o AND m.workspace_id=w AND m.state='active'
        AND p.state='active' AND p.kind='human' AND a.state='active' AND slook.directory_access(o,w,actor,p.id) ORDER BY p.id;
END $$;
