-- Public management handle, unrelated to the bearer token and its digest.
ALTER TABLE identity.session ADD COLUMN management_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid();
ALTER TABLE identity.security_event DROP CONSTRAINT security_event_kind_check,
    ADD CONSTRAINT security_event_kind_check CHECK (kind IN ('key_added','key_revoked','login','logout','logout_all','session_revoked'));

-- Keep the verifier's audit table grant append-only. Scope history to a live,
-- recently authenticated session; never return token digests or credential IDs.
CREATE FUNCTION identity.recent_events(proof bytea,rp text) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    SELECT jsonb_build_object('kind',e.kind,'occurred_at',e.occurred_at)
    FROM identity.session s JOIN identity.account a ON a.id=s.account_id
    JOIN identity.passkey k ON k.id=s.passkey_id AND k.account_id=s.account_id
    JOIN identity.security_event e ON e.account_id=s.account_id
    WHERE s.digest=proof AND k.rp_id=rp AND a.state='active' AND k.revoked_at IS NULL AND s.revoked_at IS NULL
      AND s.issued_at>statement_timestamp()-interval '5 minutes' AND s.expires_at>statement_timestamp()
      AND s.last_used_at>statement_timestamp()-interval '30 minutes'
    ORDER BY e.occurred_at DESC,e.id DESC LIMIT 50;
$$;
REVOKE ALL ON FUNCTION identity.recent_events FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.recent_events TO slook_identity;
