-- Private preparation only: no reads or writes on the table by the API role.
CREATE TABLE slook.slack_stage (
    org_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    team_id text NOT NULL CHECK (team_id ~ '^T[A-Z0-9]{1,63}$'),
    digest bytea NOT NULL CHECK (octet_length(digest)=32),
    plan jsonb NOT NULL CHECK (plan->>'version'='1' AND octet_length(plan::text)<=10485760),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,workspace_id),
    FOREIGN KEY (org_id,workspace_id,owner_id) REFERENCES slook.workspace_membership
);
ALTER TABLE slook.slack_stage ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.slack_stage FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.slack_stage AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.slack_stage TO slook_migrator USING (true) WITH CHECK (true);

CREATE FUNCTION slook.import_owner(o uuid,w uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    IF NOT EXISTS(SELECT FROM slook.principal WHERE org_id=o AND id=actor AND org_role='owner') THEN
        RAISE insufficient_privilege;
    END IF;
    RETURN actor;
END $$;

CREATE FUNCTION slook.slack_batch(o uuid,w uuid,b uuid,team text,fingerprint bytea,payload jsonb,discard boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; batch slook.slack_stage;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.import_owner(o,w);
    SELECT * INTO batch FROM slook.slack_stage WHERE org_id=o AND workspace_id=w FOR UPDATE;
    IF payload IS NOT NULL THEN
        IF FOUND THEN
            IF batch.owner_id<>actor OR batch.team_id IS DISTINCT FROM team OR batch.digest IS DISTINCT FROM fingerprint OR batch.plan IS DISTINCT FROM payload THEN
                RAISE SQLSTATE 'SL409';
            END IF;
        ELSE
            IF EXISTS (SELECT FROM slook.conversation WHERE org_id=o AND workspace_id=w) THEN RAISE SQLSTATE 'SL409'; END IF;
            INSERT INTO slook.slack_stage(org_id,workspace_id,id,owner_id,team_id,digest,plan)
                VALUES(o,w,b,actor,team,fingerprint,payload) RETURNING * INTO batch;
        END IF;
    ELSIF batch.id IS DISTINCT FROM b OR batch.owner_id IS DISTINCT FROM actor THEN
        RAISE insufficient_privilege;
    ELSIF discard THEN
        DELETE FROM slook.slack_stage WHERE org_id=o AND id=b;
        RETURN '{}'::jsonb;
    END IF;
    RETURN jsonb_build_object('id',batch.id,'sha256',encode(batch.digest,'hex'),'version',1,
        'users',(SELECT count(*) FROM jsonb_object_keys(batch.plan->'users')),
        'channels',(SELECT count(*) FROM jsonb_object_keys(batch.plan->'channels')),
        'messages',jsonb_array_length(batch.plan->'messages'),'skipped_events',batch.plan->'skipped_events');
END $$;
REVOKE ALL ON FUNCTION slook.import_owner,slook.slack_batch FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.import_owner,slook.slack_batch TO slook_app;
