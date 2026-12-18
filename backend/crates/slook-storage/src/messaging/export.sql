-- The channel, visibility, high-water mark and page share one statement snapshot.
SELECT c.last_seq, jsonb_build_object('type','channel','format_version',1,
    'id',c.id,'title',c.title,'kind',c.kind,'archived',c.archived,'snapshot',c.last_seq,'after',$4::bigint),
    coalesce((SELECT jsonb_agg(page.record ORDER BY page.seq) FROM (
        SELECT m.seq,jsonb_build_object('type','message','id',m.id,'channel_id',m.conversation_id,
            'thread_id',m.thread_id,'author_id',m.author_id,'seq',m.seq,'version',m.version,
            'created_at',m.created_at,'text',m.body,'reactions',slook.reactions(m.org_id,m.conversation_id,m.id),
            'file',slook.file_info(m.org_id,m.conversation_id,m.id),
            'files',slook.files_info(m.org_id,m.conversation_id,m.id),
            'attachment',CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('id',a.id,
                'sha256',encode(a.digest,'hex'),'text',convert_from(a.content,'UTF8')) END) AS record
        FROM slook.message m LEFT JOIN slook.attachment a ON (a.org_id,a.message_id)=(m.org_id,m.id)
        WHERE m.org_id=c.org_id AND m.conversation_id=c.id AND m.seq>$4 AND ($5::bigint IS NULL OR c.last_seq=$5)
        ORDER BY m.seq LIMIT 26
    ) page),'[]'::jsonb)
FROM slook.conversation c JOIN slook.participant p ON (p.org_id,p.conversation_id)=(c.org_id,c.id)
WHERE c.org_id=$1 AND c.workspace_id=$2 AND c.id=$3
