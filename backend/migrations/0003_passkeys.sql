-- Global identity plane, intentionally independent of membership in any tenant.
-- Only the isolated verifier may access credentials. No grant to slook_app.
DO $$
BEGIN
    IF current_user <> 'slook_migrator' OR EXISTS (
        SELECT FROM pg_roles WHERE rolname = 'slook_identity'
        AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
    ) OR pg_has_role('slook_app','slook_identity','MEMBER')
      OR pg_has_role('slook_identity','slook_migrator','MEMBER')
      OR pg_has_role('slook_identity','slook_app','MEMBER') THEN
        RAISE EXCEPTION 'Unsafe identity role';
    END IF;
END $$;

ALTER TABLE identity.account ADD COLUMN user_handle uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    ADD COLUMN last_authenticated_at timestamptz;
GRANT USAGE ON SCHEMA identity TO slook_identity;
GRANT SELECT, UPDATE(last_authenticated_at) ON identity.account TO slook_identity;
CREATE POLICY verify_account ON identity.account TO slook_identity USING (state = 'active')
    WITH CHECK (state = 'active');

-- A short-lived, operator-issued first-key authorization, never a login token.
CREATE TABLE identity.enrollment (
    digest bytea PRIMARY KEY CHECK (octet_length(digest)=32),
    account_id uuid NOT NULL UNIQUE REFERENCES identity.account(id),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
);
CREATE TABLE identity.passkey (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES identity.account(id),
    credential_id bytea NOT NULL CHECK (octet_length(credential_id) BETWEEN 1 AND 1023),
    rp_id text NOT NULL CHECK (rp_id <> ''),
    public_data jsonb NOT NULL CHECK (jsonb_typeof(public_data) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    UNIQUE (rp_id, credential_id),
    UNIQUE (account_id, id)
);
CREATE TABLE identity.session (
    digest bytea PRIMARY KEY CHECK (octet_length(digest)=32),
    account_id uuid NOT NULL,
    passkey_id uuid NOT NULL,
    issued_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 hours'),
    revoked_at timestamptz,
    FOREIGN KEY (account_id, passkey_id) REFERENCES identity.passkey(account_id, id)
);
CREATE INDEX sessions_by_key ON identity.session(account_id,passkey_id);
CREATE INDEX sessions_by_expiry ON identity.session(expires_at);
CREATE TABLE identity.security_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES identity.account(id),
    kind text NOT NULL CHECK (kind IN ('key_added','key_revoked','login','logout','logout_all')),
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_event_by_account ON identity.security_event(account_id,occurred_at);

GRANT SELECT, DELETE ON identity.enrollment TO slook_identity;
GRANT SELECT, INSERT, UPDATE(public_data, revoked_at) ON identity.passkey TO slook_identity;
GRANT SELECT, INSERT, UPDATE(last_used_at, revoked_at) ON identity.session TO slook_identity;
GRANT INSERT (account_id, kind) ON identity.security_event TO slook_identity;

-- A later reactivation must not resurrect browser sessions or pending enrollments.
CREATE FUNCTION identity.disable_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
    UPDATE identity.session SET revoked_at=now() WHERE account_id=NEW.id AND revoked_at IS NULL;
    DELETE FROM identity.enrollment WHERE account_id=NEW.id;
    RETURN NEW;
END $$;
CREATE TRIGGER account_disabled AFTER UPDATE OF state ON identity.account
    FOR EACH ROW WHEN (NEW.state='disabled') EXECUTE FUNCTION identity.disable_sessions();
