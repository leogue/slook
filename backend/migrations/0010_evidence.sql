-- Local read-only evidence missions. No external credentials or model calls.
CREATE TABLE slook.mission (
    org_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    id uuid NOT NULL,
    delegator_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    objective tsquery,
    CHECK ((state='queued')=(objective IS NOT NULL)),
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','completed','cancelled','expired')),
    epoch bigint NOT NULL,
    deadline timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
    PRIMARY KEY (org_id,id),
    UNIQUE (org_id,conversation_id,id),
    FOREIGN KEY (org_id,workspace_id,conversation_id) REFERENCES slook.conversation(org_id,workspace_id,id),
    FOREIGN KEY (org_id,workspace_id,delegator_id) REFERENCES slook.workspace_membership,
    FOREIGN KEY (org_id,workspace_id,agent_id) REFERENCES slook.workspace_membership,
    CHECK (agent_id<>delegator_id)
);
CREATE INDEX queued_missions ON slook.mission(org_id,delegator_id,deadline) WHERE state='queued';
CREATE TABLE slook.evidence (
    org_id uuid NOT NULL, conversation_id uuid NOT NULL, mission_id uuid NOT NULL,
    message_id uuid NOT NULL, version bigint NOT NULL,
    PRIMARY KEY (org_id,mission_id,message_id),
    FOREIGN KEY (org_id,conversation_id,mission_id) REFERENCES slook.mission(org_id,conversation_id,id),
    FOREIGN KEY (org_id,conversation_id,message_id) REFERENCES slook.message(org_id,conversation_id,id)
);
CREATE TABLE slook.mission_event (
    org_id uuid NOT NULL, mission_id uuid NOT NULL, state text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (org_id,mission_id,state),
    FOREIGN KEY (org_id,mission_id) REFERENCES slook.mission
);
DO $$
DECLARE rel text;
BEGIN
    FOREACH rel IN ARRAY ARRAY['mission','evidence','mission_event'] LOOP
        EXECUTE format('ALTER TABLE slook.%I ENABLE ROW LEVEL SECURITY',rel);
        EXECUTE format('ALTER TABLE slook.%I FORCE ROW LEVEL SECURITY',rel);
        EXECUTE format($policy$CREATE POLICY tenant_boundary ON slook.%I AS RESTRICTIVE TO PUBLIC
            USING (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)
            WITH CHECK (org_id=NULLIF(current_setting('slook.org_id',true),'')::uuid)$policy$,rel);
        EXECUTE format('CREATE POLICY maintenance ON slook.%I TO slook_migrator USING (true) WITH CHECK (true)',rel);
    END LOOP;
END $$;

-- A channel creator explicitly enables the built-in agent. It has no account,
-- session, or generic access to application queries.
CREATE FUNCTION slook.enable_evidence(o uuid,w uuid,c uuid,agent uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM FROM slook.organization WHERE org_id=o FOR UPDATE;
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant x ON (x.org_id,x.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.principal p ON (p.org_id,p.id)=(x.org_id,x.principal_id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND ch.creator_id=actor AND x.principal_id=actor
        AND p.org_role IN ('admin','owner') AND ch.kind IN ('public_channel','private_channel') AND NOT ch.archived FOR UPDATE OF ch;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    INSERT INTO slook.principal(org_id,id,kind,state,org_role,owner_id,display_name)
        VALUES(o,agent,'agent','active','member',actor,'Evidence');
    INSERT INTO slook.workspace_membership VALUES(o,w,agent,'active');
    INSERT INTO slook.participant(org_id,workspace_id,conversation_id,principal_id) VALUES(o,w,c,agent);
END $$;

-- Called only from the scoped, definer-rights entry points below.
CREATE FUNCTION slook.evidence_access(o uuid,w uuid,c uuid,agent uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.lock_actor(o,w);
    PERFORM FROM slook.conversation ch JOIN slook.participant x ON (x.org_id,x.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.participant y ON (y.org_id,y.conversation_id)=(ch.org_id,ch.id)
        JOIN slook.principal p ON (p.org_id,p.id)=(y.org_id,y.principal_id)
        JOIN slook.workspace_membership m ON (m.org_id,m.workspace_id,m.principal_id)=(y.org_id,y.workspace_id,y.principal_id)
        JOIN slook.principal owner ON (owner.org_id,owner.id)=(p.org_id,p.owner_id)
        JOIN identity.account a ON a.id=owner.account_id
        JOIN slook.workspace_membership om ON (om.org_id,om.workspace_id,om.principal_id)=(ch.org_id,w,owner.id)
        WHERE ch.org_id=o AND ch.workspace_id=w AND ch.id=c AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel')
          AND x.principal_id=actor AND y.principal_id=agent AND p.kind='agent' AND p.state='active' AND m.state='active'
          AND owner.id=ch.creator_id AND owner.state='active' AND owner.org_role IN ('admin','owner') AND a.state='active' AND om.state='active'
        FOR SHARE OF ch,x,y,p,m,owner,a,om;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    RETURN actor;
END $$;
REVOKE ALL ON FUNCTION slook.evidence_access FROM PUBLIC;

CREATE FUNCTION slook.queue_evidence(o uuid,w uuid,c uuid,agent uuid,mid uuid,question text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
    actor:=slook.evidence_access(o,w,c,agent);
    IF octet_length(question) NOT BETWEEN 1 AND 256 OR numnode(plainto_tsquery('simple',question))=0 THEN RAISE check_violation; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(o::text || actor::text,1));
    WITH expired AS (
        UPDATE slook.mission SET state='expired',objective=NULL WHERE org_id=o AND delegator_id=actor AND state='queued'
          AND deadline<=clock_timestamp() RETURNING id
    ) INSERT INTO slook.mission_event SELECT o,id,'expired',clock_timestamp() FROM expired;
    IF (SELECT count(*) FROM slook.mission WHERE org_id=o AND delegator_id=actor AND state='queued')>=16 THEN
        RAISE SQLSTATE 'SL409';
    END IF;
    INSERT INTO slook.mission(org_id,workspace_id,conversation_id,id,delegator_id,agent_id,objective,epoch)
        SELECT o,w,c,mid,actor,agent,plainto_tsquery('simple',question),access_epoch FROM slook.organization WHERE org_id=o;
    INSERT INTO slook.mission_event VALUES(o,mid,'queued');
END $$;

-- One deterministic local step, serialized with cancellation. No network or
-- side effects outside this transaction; a retry returns current references.
CREATE FUNCTION slook.evidence_step(o uuid,w uuid,c uuid,mid uuid,action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE job slook.mission; actor uuid; refs jsonb;
BEGIN
    SELECT * INTO job FROM slook.mission WHERE org_id=o AND workspace_id=w AND conversation_id=c AND id=mid FOR UPDATE;
    IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
    actor:=slook.evidence_access(o,w,c,job.agent_id);
    IF actor<>job.delegator_id THEN RAISE insufficient_privilege; END IF;
    IF job.state='queued' AND action IN ('run','cancel') THEN
        IF job.deadline<=clock_timestamp() OR job.epoch<>(SELECT access_epoch FROM slook.organization WHERE org_id=o) THEN
            job.state:='expired';
        ELSIF action='cancel' THEN job.state:='cancelled';
        ELSE
            INSERT INTO slook.evidence SELECT o,c,mid,m.id,m.version FROM slook.message m
              WHERE m.org_id=o AND m.conversation_id=c AND m.body IS NOT NULL AND m.search_vector @@ job.objective
              ORDER BY ts_rank_cd(m.search_vector,job.objective) DESC,m.id LIMIT 5;
            job.state:='completed';
        END IF;
        UPDATE slook.mission SET state=job.state,objective=NULL WHERE org_id=o AND id=mid;
        INSERT INTO slook.mission_event VALUES(o,mid,job.state);
    END IF;
    IF job.deadline<=clock_timestamp() OR job.epoch<>(SELECT access_epoch FROM slook.organization WHERE org_id=o) THEN
        RETURN jsonb_build_object('state','expired');
    END IF;
    IF job.state='completed' THEN
        SELECT jsonb_agg(jsonb_build_object('message_id',m.id,'version',m.version,'text',m.body) ORDER BY m.id)
          INTO refs FROM slook.evidence e JOIN slook.message m ON (m.org_id,m.id,m.version)=(e.org_id,e.message_id,e.version)
          WHERE e.org_id=o AND e.mission_id=mid AND m.conversation_id=c AND m.body IS NOT NULL;
        IF coalesce(jsonb_array_length(refs),0)<>(SELECT count(*) FROM slook.evidence WHERE org_id=o AND mission_id=mid) THEN
            RETURN jsonb_build_object('state','needs_review');
        END IF;
    END IF;
    RETURN jsonb_build_object('state',job.state,'sources',coalesce(refs,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION slook.enable_evidence,slook.queue_evidence,slook.evidence_step FROM PUBLIC;
GRANT EXECUTE ON FUNCTION slook.enable_evidence,slook.queue_evidence,slook.evidence_step TO slook_app;
