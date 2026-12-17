-- At most one initial publication per organization. No historical text in the receipt.
CREATE TABLE slook.slack_publication (
    org_id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    team_id text NOT NULL,
    digest bytea NOT NULL,
    report jsonb NOT NULL,
    published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (org_id,workspace_id,owner_id) REFERENCES slook.workspace_membership
);
ALTER TABLE slook.slack_publication ENABLE ROW LEVEL SECURITY;
ALTER TABLE slook.slack_publication FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_boundary ON slook.slack_publication AS RESTRICTIVE TO PUBLIC
    USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
    WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid);
CREATE POLICY maintenance ON slook.slack_publication TO slook_migrator USING (true) WITH CHECK (true);

CREATE FUNCTION slook.publish_slack(o uuid,w uuid,b uuid,team text,expected text,ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; batch slook.slack_stage; prior slook.slack_publication; result jsonb;
    people jsonb; channels jsonb; n_users integer; n_channels integer; n_messages integer; total integer; inserted integer;
BEGIN
    -- Live conversation creation takes a shared organization lock via lock_actor.
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.import_owner(o,w);
    SELECT * INTO prior FROM slook.slack_publication WHERE org_id=o;
    IF FOUND THEN
        IF prior.workspace_id=w AND prior.batch_id=b AND prior.owner_id=actor AND prior.team_id=team AND encode(prior.digest,'hex')=expected THEN
            RETURN prior.report;
        END IF;
        RAISE SQLSTATE 'SL409';
    END IF;
    SELECT * INTO batch FROM slook.slack_stage WHERE org_id=o AND workspace_id=w AND id=b AND owner_id=actor FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    IF batch.team_id IS DISTINCT FROM team OR encode(batch.digest,'hex') IS DISTINCT FROM expected OR batch.plan->>'version' IS DISTINCT FROM '1' THEN
        RAISE SQLSTATE 'SL412';
    END IF;
    IF EXISTS(SELECT FROM slook.conversation WHERE org_id=o) THEN RAISE SQLSTATE 'SL409'; END IF;
    SELECT count(*) INTO n_users FROM jsonb_object_keys(batch.plan->'users');
    SELECT count(*) INTO n_channels FROM jsonb_object_keys(batch.plan->'channels');
    n_messages:=jsonb_array_length(batch.plan->'messages');
    total:=n_users+n_channels+2*n_messages;
    IF total IS NULL OR total NOT BETWEEN 1 AND 40000 OR n_channels=0 THEN RAISE check_violation; END IF;
    -- The adapter supplies a bounded pool of fresh UUIDv7s inside this transaction.
    IF ids IS NULL THEN RETURN jsonb_build_object('required',total); END IF;
    IF cardinality(ids)<>total THEN RAISE check_violation; END IF;
    SELECT jsonb_object_agg(k,ids[i]) INTO people FROM jsonb_object_keys(batch.plan->'users') WITH ORDINALITY AS u(k,i);
    SELECT jsonb_object_agg(k,ids[n_users+i]) INTO channels FROM jsonb_object_keys(batch.plan->'channels') WITH ORDINALITY AS ch(k,i);
    INSERT INTO slook.principal(org_id,id,kind,state,org_role,display_name)
        SELECT o,v::uuid,CASE WHEN batch.plan->'users'->k='true'::jsonb THEN 'service' ELSE 'human' END,
            'historical','member','Slack '||k FROM jsonb_each_text(people) AS u(k,v);
    INSERT INTO slook.conversation(org_id,workspace_id,id,title,kind,creator_id)
        SELECT o,w,v::uuid,batch.plan->'channels'->>k,'private_channel',actor FROM jsonb_each_text(channels) AS ch(k,v);
    INSERT INTO slook.participant(org_id,workspace_id,conversation_id,principal_id)
        SELECT o,w,v::uuid,actor FROM jsonb_each_text(channels) AS ch(k,v);
    INSERT INTO slook.thread(org_id,conversation_id,id)
        SELECT o,(channels->>(msg->>'channel'))::uuid,ids[n_users+n_channels+n_messages+i]
        FROM jsonb_array_elements(batch.plan->'messages') WITH ORDINALITY AS src(msg,i) WHERE msg->>'root'=msg->>'ts';
    WITH src AS MATERIALIZED (
        SELECT msg, i, msg->>'channel' AS channel, msg->>'ts' AS stamp
        FROM jsonb_array_elements(batch.plan->'messages') WITH ORDINALITY AS t(msg,i)
    ) INSERT INTO slook.message(org_id,conversation_id,thread_id,id,author_id,seq,body,created_at)
        SELECT o,(channels->>s.channel)::uuid,ids[n_users+n_channels+n_messages+r.i],ids[n_users+n_channels+s.i],
            (people->>(s.msg->>'user'))::uuid,row_number() OVER (PARTITION BY s.channel ORDER BY s.stamp COLLATE "C"),s.msg->>'text',
            to_timestamp(split_part(s.stamp,'.',1)::bigint)+split_part(s.stamp,'.',2)::integer*interval '1 microsecond'
        FROM src s JOIN src r ON r.channel=s.channel AND r.stamp=s.msg->>'root' AND r.stamp=r.msg->>'root';
    GET DIAGNOSTICS inserted=ROW_COUNT;
    IF inserted<>n_messages THEN RAISE check_violation; END IF;
    UPDATE slook.conversation ch SET last_seq=counts.n FROM (
        SELECT conversation_id,count(*) AS n FROM slook.message WHERE org_id=o GROUP BY conversation_id
    ) counts WHERE ch.org_id=o AND ch.id=counts.conversation_id;
    UPDATE slook.participant p SET read_seq=ch.last_seq FROM slook.conversation ch
        WHERE p.org_id=o AND ch.org_id=o AND p.conversation_id=ch.id AND p.principal_id=actor;
    -- Replayable history, deliberately no live outbox delivery.
    INSERT INTO slook.change_log SELECT o,conversation_id,seq,id,version,'created' FROM slook.message WHERE org_id=o;
    result:=jsonb_build_object('id',b,'sha256',expected,'users',n_users,'channels',n_channels,'messages',n_messages,
        'skipped_events',batch.plan->'skipped_events','state','published');
    INSERT INTO slook.slack_publication(org_id,workspace_id,batch_id,owner_id,team_id,digest,report)
        VALUES(o,w,b,actor,team,batch.digest,result);
    DELETE FROM slook.slack_stage WHERE org_id=o AND id=b;
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION slook.publish_slack FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.publish_slack TO slook_app;
