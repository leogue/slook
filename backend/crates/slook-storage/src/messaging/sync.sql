-- $1 organization, $2 workspace, $3 previous cursor, $4 optional channel filter.
SELECT coalesce($3<=s.newest,true), jsonb_build_object(
    'cursor',s.oldest_running,
    'directory_revision',coalesce((SELECT revision FROM slook.directory_revision WHERE org_id=$1),0),
    'do_not_disturb',coalesce((SELECT slook.quiet_now(n) FROM slook.notification_preference n WHERE n.org_id=$1 AND n.workspace_id=$2),false),
    'channels',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'last_seq',c.last_seq,'settings_version',c.settings_version) ORDER BY c.id),'[]'::jsonb)
        FROM slook.conversation c WHERE c.org_id=$1 AND c.workspace_id=$2 AND ($4::uuid[] IS NULL OR c.id=ANY($4))),
    'changes',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',m.kind,'channel_id',m.conversation_id,'revision',m.revision) ORDER BY m.xact,m.kind,m.conversation_id),'[]'::jsonb)
        FROM slook.sync_mark m WHERE m.org_id=$1 AND m.workspace_id=$2 AND m.xact>=$3))
FROM (SELECT pg_snapshot_xmin(pg_current_snapshot())::text::bigint AS oldest_running,
             pg_snapshot_xmax(pg_current_snapshot())::text::bigint AS newest) AS s
WHERE EXISTS(SELECT FROM slook.workspace w WHERE w.org_id=$1 AND w.id=$2)
