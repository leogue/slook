-- Text search that finds what people type. Until now the index held each word as
-- written (`simple`): « maquette » missed « maquettes », « reunion » missed « réunion », and
-- « maquet » found nothing. Now a message is indexed three ways: words as written (exact
-- references such as INC-427 and the missions' questions keep matching), the same without
-- accents or case, and their French stems. A query asks, for each word, either a word
-- starting with it (three letters or more) or the same stem.

-- Case and accents aside: « Réunion » and « REUNION » give « reunion ».
CREATE FUNCTION slook.fold(t text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET search_path=pg_catalog,pg_temp AS $$
    SELECT lower(regexp_replace(normalize(t,NFD),'[\u0300-\u036f]','','g'))
$$;

CREATE FUNCTION slook.search_document(t text) RETURNS tsvector LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET search_path=pg_catalog,pg_temp AS $$
    -- Cut the folded text where the query is cut: « INC-427 » gives « inc » and « 427 ».
    SELECT to_tsvector('simple'::regconfig,t) || to_tsvector('simple'::regconfig,w)
        || to_tsvector('french'::regconfig,w)
    FROM (SELECT regexp_replace(slook.fold(t),'[^[:alnum:]]+',' ','g') AS w) words
$$;

-- Every word must match (at most 16 are kept). An empty query matches nothing.
CREATE FUNCTION slook.search_query(q text) RETURNS tsquery LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
SET search_path=pg_catalog,pg_temp SET client_min_messages=warning AS $$
DECLARE word text; part tsquery; result tsquery;
BEGIN
    FOR word IN SELECT w FROM regexp_split_to_table(slook.fold(q),'[^[:alnum:]]+') AS w WHERE w<>'' LIMIT 16 LOOP
        part:=to_tsquery('simple'::regconfig,quote_literal(word) || CASE WHEN length(word)>=3 THEN ':*' ELSE '' END);
        -- A stop word has no stem: the word itself is enough.
        IF numnode(plainto_tsquery('french'::regconfig,word))>0 THEN
            part:=part || plainto_tsquery('french'::regconfig,word);
        END IF;
        result:=CASE WHEN result IS NULL THEN part ELSE result && part END;
    END LOOP;
    RETURN coalesce(result,''::tsquery);
END $$;

ALTER TABLE slook.message ALTER COLUMN search_vector SET EXPRESSION AS (slook.search_document(coalesce(body,'')));
ALTER TABLE slook.pdf_page ALTER COLUMN search_vector SET EXPRESSION AS (slook.search_document(native_text));
