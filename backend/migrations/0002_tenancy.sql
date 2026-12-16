CREATE SCHEMA slook;
REVOKE ALL ON SCHEMA slook FROM PUBLIC;
GRANT USAGE ON SCHEMA slook TO slook_app;

CREATE TABLE slook.organization (
    org_id uuid PRIMARY KEY,
    name text NOT NULL CHECK (btrim(name) <> ''),
    state text NOT NULL CHECK (state IN ('active', 'suspended')),
    default_workspace_id uuid NOT NULL,
    access_epoch bigint NOT NULL DEFAULT 0 CHECK (access_epoch >= 0)
);

CREATE TABLE slook.principal (
    org_id uuid NOT NULL REFERENCES slook.organization (org_id),
    id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('human', 'agent', 'service')),
    state text NOT NULL CHECK (state IN ('historical', 'pending', 'active', 'suspended')),
    account_id uuid REFERENCES identity.account (id),
    org_role text NOT NULL CHECK (org_role IN ('owner', 'admin', 'member')),
    owner_id uuid,
    PRIMARY KEY (org_id, id),
    UNIQUE (org_id, account_id),
    FOREIGN KEY (org_id, owner_id) REFERENCES slook.principal (org_id, id),
    CHECK (state <> 'historical' OR account_id IS NULL),
    CHECK (
        (kind = 'human' AND owner_id IS NULL AND (state <> 'active' OR account_id IS NOT NULL))
        OR (kind IN ('agent', 'service') AND account_id IS NULL AND org_role = 'member'
            AND owner_id IS DISTINCT FROM id AND (state = 'historical' OR owner_id IS NOT NULL))
    )
);
CREATE INDEX principal_by_account ON slook.principal (account_id) WHERE account_id IS NOT NULL;
CREATE INDEX principal_by_owner ON slook.principal (org_id, owner_id) WHERE owner_id IS NOT NULL;

CREATE TABLE slook.workspace (
    org_id uuid NOT NULL REFERENCES slook.organization (org_id),
    id uuid NOT NULL,
    name text NOT NULL CHECK (btrim(name) <> ''),
    PRIMARY KEY (org_id, id)
);
-- An organization and its first workspace must be created in one transaction.
ALTER TABLE slook.organization ADD CONSTRAINT default_workspace_in_organization
    FOREIGN KEY (org_id, default_workspace_id) REFERENCES slook.workspace (org_id, id)
    DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE slook.workspace_membership (
    org_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    state text NOT NULL CHECK (state IN ('active', 'revoked')),
    PRIMARY KEY (org_id, workspace_id, principal_id),
    FOREIGN KEY (org_id, workspace_id) REFERENCES slook.workspace (org_id, id),
    FOREIGN KEY (org_id, principal_id) REFERENCES slook.principal (org_id, id)
);
CREATE INDEX workspace_membership_by_principal ON slook.workspace_membership (org_id, principal_id);

-- Restrictive policies are ANDed with every permissive policy, including future
-- ones. A custom setting can be empty (not NULL) after local transaction reset.
DO $$
DECLARE
    rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['organization', 'principal', 'workspace', 'workspace_membership'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY', rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY', rel);
        EXECUTE format($policy$
            CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE FOR ALL TO PUBLIC
                USING (org_id = NULLIF(current_setting('slook.org_id', true), '')::uuid)
                WITH CHECK (org_id = NULLIF(current_setting('slook.org_id', true), '')::uuid)
        $policy$, rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING (true) WITH CHECK (true)', rel);
    END LOOP;
END $$;

-- One-way policy dependencies avoid recursion: account -> principal ->
-- organization -> membership -> workspace. Only human self-reads at this stage.
CREATE POLICY current_human ON slook.principal FOR SELECT TO slook_app USING (
    kind = 'human' AND state = 'active'
    AND EXISTS (SELECT 1 FROM identity.account a WHERE a.id = principal.account_id)
);
CREATE POLICY active_tenant ON slook.organization FOR SELECT TO slook_app USING (
    state = 'active' AND EXISTS (
        SELECT 1 FROM slook.principal p WHERE p.org_id = organization.org_id
    )
);
CREATE POLICY current_membership ON slook.workspace_membership FOR SELECT TO slook_app USING (
    state = 'active' AND EXISTS (
        SELECT 1 FROM slook.principal p JOIN slook.organization o USING (org_id)
        WHERE (p.org_id, p.id) = (workspace_membership.org_id, workspace_membership.principal_id)
    )
);
CREATE POLICY joined_workspaces ON slook.workspace FOR SELECT TO slook_app USING (
    EXISTS (SELECT 1 FROM slook.workspace_membership m
            WHERE (m.org_id, m.workspace_id) = (workspace.org_id, workspace.id))
);

GRANT SELECT ON slook.organization, slook.principal, slook.workspace, slook.workspace_membership TO slook_app;
