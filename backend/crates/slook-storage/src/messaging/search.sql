WITH wanted AS MATERIALIZED (
    -- Each word: a word starting with it, or the same French stem; accents and case aside.
    SELECT slook.search_query($3) AS query
), eligible AS NOT MATERIALIZED (
    SELECT m.* FROM slook.message m JOIN slook.conversation c ON (c.org_id,c.id)=(m.org_id,m.conversation_id)
    WHERE m.org_id=$1 AND c.workspace_id=$2 AND m.body IS NOT NULL
      AND ($4::uuid IS NULL OR m.conversation_id=$4)
      AND ($5::uuid IS NULL OR m.author_id=$5)
      AND ($6::uuid IS NULL OR m.thread_id=$6)
), matches AS (
    SELECT id,NULL::uuid AS file_id,NULL::integer AS page,ts_rank_cd(search_vector,(SELECT query FROM wanted)) AS weight
    FROM eligible WHERE search_vector @@ (SELECT query FROM wanted)
    UNION ALL
    SELECT m.id,p.file_id,p.page,ts_rank_cd(p.search_vector,(SELECT query FROM wanted))
    FROM eligible m JOIN slook.pdf_page p ON (p.org_id,p.message_id,p.version)=(m.org_id,m.id,m.version)
    WHERE p.search_vector @@ (SELECT query FROM wanted)
), lexical AS (
    SELECT id,file_id,page,row_number() OVER (ORDER BY weight DESC,id) AS rank FROM (
        SELECT DISTINCT ON (id) * FROM matches ORDER BY id,weight DESC,page
    ) best ORDER BY rank LIMIT 50
), distances AS (
    SELECT m.id,NULL::uuid AS file_id,NULL::integer AS page,e.value OPERATOR(public.<=>) $8::real[]::public.vector AS distance
    FROM eligible m JOIN slook.embedding e ON (e.org_id,e.message_id,e.version)=(m.org_id,m.id,m.version)
    WHERE e.model=$7 AND cardinality($8::real[])=384
    UNION ALL
    SELECT m.id,e.file_id,e.page,e.value OPERATOR(public.<=>) $8::real[]::public.vector AS distance
    FROM eligible m JOIN slook.search_projection e ON (e.org_id,e.message_id,e.version)=(m.org_id,m.id,m.version)
    WHERE e.model=$7 AND cardinality($8::real[])=1024
), semantic AS (
    SELECT id,file_id,page,row_number() OVER (ORDER BY distance,id) AS rank FROM (
        SELECT DISTINCT ON (id) * FROM distances ORDER BY id,distance,page
    ) best ORDER BY rank LIMIT 50
), fused AS (
    SELECT coalesce(l.id,s.id) AS id,coalesce(l.page,s.page) AS page,coalesce(l.file_id,s.file_id) AS file_id,
        coalesce(1.0/(60+l.rank),0)+coalesce(1.0/(60+s.rank),0) AS score
    FROM lexical l FULL JOIN semantic s USING (id)
)
SELECT jsonb_build_object('id',m.id,'channel_id',m.conversation_id,'thread_id',m.thread_id,
    'author_id',m.author_id,'text',m.body,'version',m.version,'created_at',m.created_at)
    || CASE WHEN f.page IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('file_id',f.file_id,'page',f.page) END
FROM fused f JOIN eligible m ON m.id=f.id ORDER BY f.score DESC,m.id LIMIT 50
