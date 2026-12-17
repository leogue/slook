-- Each row describes a schema object that violates the application's trust boundary.
SELECT 'table: ' || c.relname AS violation FROM pg_class c
WHERE c.relnamespace='slook'::regnamespace AND c.relkind IN ('r','p') AND (
    NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR c.relowner<>'slook_migrator'::regrole
    OR NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='org_id'
                    AND a.attnotnull AND NOT a.attisdropped AND a.atttypid='uuid'::regtype)
    OR NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid=c.oid AND NOT p.polpermissive
                    AND p.polcmd='*' AND p.polname='tenant_boundary' AND 0=ANY(p.polroles)
                    AND p.polqual IS NOT NULL AND p.polwithcheck IS NOT NULL)
    OR has_table_privilege('slook_app',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege('slook_app',c.oid,'UPDATE,INSERT,REFERENCES')
    OR has_table_privilege('slook_identity',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege('slook_identity',c.oid,'SELECT,UPDATE,INSERT,REFERENCES')
)
UNION ALL
SELECT 'foreign key: ' || fk.conname FROM pg_constraint fk
JOIN pg_class src ON src.oid=fk.conrelid JOIN pg_class dst ON dst.oid=fk.confrelid
WHERE fk.contype='f' AND src.relnamespace='slook'::regnamespace AND dst.relnamespace='slook'::regnamespace
AND NOT EXISTS (
    SELECT FROM unnest(fk.conkey,fk.confkey) AS pair(l,r)
    JOIN pg_attribute a ON a.attrelid=src.oid AND a.attnum=pair.l
    JOIN pg_attribute b ON b.attrelid=dst.oid AND b.attnum=pair.r
    WHERE a.attname='org_id' AND b.attname='org_id'
)
UNION ALL
SELECT 'definer: ' || p.oid::regprocedure::text FROM pg_proc p
WHERE p.pronamespace IN ('slook'::regnamespace,'identity'::regnamespace) AND p.prosecdef AND (
    p.proowner<>'slook_migrator'::regrole
    OR NOT coalesce('search_path=pg_catalog, pg_temp'=ANY(p.proconfig),false)
    OR EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
        WHERE acl.privilege_type='EXECUTE' AND acl.grantee NOT IN (p.proowner,
            CASE WHEN p.pronamespace='identity'::regnamespace THEN 'slook_identity'::regrole ELSE 'slook_app'::regrole END))
)
UNION ALL
SELECT 'private data: ' || c.relname FROM pg_class c
WHERE ((c.relnamespace='identity'::regnamespace AND c.relname IN ('session','enrollment','security_event','passkey'))
    OR (c.relnamespace='slook'::regnamespace AND c.relname IN ('mission','mission_event','evidence','slack_stage','slack_publication','outbox','receipt')))
    AND has_any_column_privilege('slook_app',c.oid,'SELECT')
ORDER BY 1
