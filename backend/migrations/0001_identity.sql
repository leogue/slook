-- Run as slook_migrator, not the cluster administrator. The application role
-- must already exist. Authentication credentials are deliberately out of scope.
DO $$
BEGIN
    IF current_user <> 'slook_migrator' OR EXISTS (
        SELECT FROM pg_roles WHERE rolname IN ('slook_app', 'slook_migrator')
            AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
    ) OR pg_has_role('slook_app', 'slook_migrator', 'MEMBER') THEN
        RAISE EXCEPTION 'Unsafe migration or application role';
    END IF;
END $$;

CREATE SCHEMA identity;
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
GRANT USAGE ON SCHEMA identity TO slook_app;

CREATE TABLE identity.account (
    id uuid PRIMARY KEY,
    state text NOT NULL CHECK (state IN ('active', 'disabled')),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Accounts are global. The collaboration reader only sees its own live account.
ALTER TABLE identity.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.account FORCE ROW LEVEL SECURITY;
CREATE POLICY manage_accounts ON identity.account TO slook_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY read_own_account ON identity.account FOR SELECT TO slook_app
    USING (state = 'active' AND id = NULLIF(current_setting('slook.account_id', true), '')::uuid);
GRANT SELECT (id, state) ON identity.account TO slook_app;
