-- The reference and candidates share one authorization snapshot. Neither the
-- reference vector nor the distances are returned to the caller.
WITH reference AS MATERIALIZED (
    SELECT e.value,e.model FROM slook.multimodal_embedding e
    JOIN slook.conversation c ON (c.org_id,c.id)=(e.org_id,e.conversation_id)
    WHERE e.org_id=$1 AND c.workspace_id=$2 AND e.conversation_id=$3
      AND e.message_id=$4 AND e.file_id=$5 AND e.modality='image'
), ranked AS (
    SELECT DISTINCT ON (e.message_id) e.message_id,e.modality,e.file_id,e.page,
        e.value OPERATOR(public.<=>) r.value AS distance
    FROM reference r JOIN slook.search_projection e ON e.model=r.model
    JOIN slook.conversation c ON (c.org_id,c.id)=(e.org_id,e.conversation_id)
    WHERE e.org_id=$1 AND c.workspace_id=$2 AND e.message_id<>$4
    ORDER BY e.message_id,distance,e.page,e.modality
), hits AS (
    SELECT * FROM ranked ORDER BY distance,message_id LIMIT 25
)
SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'channel_id',m.conversation_id,
    'thread_id',m.thread_id,'author_id',m.author_id,'version',m.version,'text',m.body,
    'matched_on',h.modality,'file_id',h.file_id) || CASE WHEN h.page IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('page',h.page) END ORDER BY h.distance,m.id)
    FROM hits h JOIN slook.message m ON m.org_id=$1 AND m.id=h.message_id WHERE m.body IS NOT NULL), '[]'::jsonb)
FROM reference
