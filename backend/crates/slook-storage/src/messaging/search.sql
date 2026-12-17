WITH eligible AS NOT MATERIALIZED (
    SELECT m.* FROM slook.message m JOIN slook.conversation c ON (c.org_id,c.id)=(m.org_id,m.conversation_id)
    WHERE m.org_id=$1 AND c.workspace_id=$2 AND m.body IS NOT NULL
      AND ($4::uuid IS NULL OR m.conversation_id=$4)
      AND ($5::uuid IS NULL OR m.author_id=$5)
      AND ($6::uuid IS NULL OR m.thread_id=$6)
), lexical AS (
    SELECT id,row_number() OVER ranked AS rank FROM eligible
    WHERE search_vector @@ plainto_tsquery('simple',$3)
    WINDOW ranked AS (ORDER BY ts_rank_cd(search_vector,plainto_tsquery('simple',$3)) DESC,id)
    ORDER BY rank LIMIT 50
), distances AS (
    SELECT m.id,e.value OPERATOR(public.<=>) $8::real[]::public.vector AS distance
    FROM eligible m JOIN slook.embedding e ON (e.org_id,e.message_id,e.version)=(m.org_id,m.id,m.version)
    WHERE e.model=$7 AND cardinality($8::real[])=384
    UNION ALL
    SELECT m.id,e.value OPERATOR(public.<=>) $8::real[]::public.vector AS distance
    FROM eligible m JOIN slook.multimodal_embedding e ON (e.org_id,e.message_id,e.version)=(m.org_id,m.id,m.version)
    WHERE e.model=$7 AND cardinality($8::real[])=1024
), semantic AS (
    SELECT id,row_number() OVER (ORDER BY min(distance),id) AS rank FROM distances
    GROUP BY id ORDER BY rank LIMIT 50
), fused AS (
    SELECT id,sum(1.0/(60+rank)) AS score FROM (
        SELECT * FROM lexical UNION ALL SELECT * FROM semantic
    ) AS hits GROUP BY id
)
SELECT jsonb_build_object('id',m.id,'channel_id',m.conversation_id,'thread_id',m.thread_id,
    'author_id',m.author_id,'text',m.body,'version',m.version,'created_at',m.created_at)
FROM fused f JOIN eligible m ON m.id=f.id ORDER BY f.score DESC,m.id LIMIT 50
