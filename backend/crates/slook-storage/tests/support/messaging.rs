use super::{A, ACTOR, B, HUMAN, OTHER, WORKSPACE, key, migrations, pool, scope, seed};
use slook_domain::ids::WorkspaceKey;
use slook_storage::messaging::{Error, Workspace};
use uuid::Uuid;
#[path = "channels.rs"]
mod channels;
#[path = "sync.rs"]
mod sync;
#[path = "team.rs"]
mod team;
#[path = "tools.rs"]
mod tools;

fn workspace(org: Uuid) -> WorkspaceKey {
    WorkspaceKey {
        org: org.try_into().unwrap(),
        id: WORKSPACE.try_into().unwrap(),
    }
}

async fn setup(db: &str) -> (sqlx::PgPool, sqlx::PgPool, sqlx::PgPool) {
    let owner = pool(db, true).await;
    migrations().await.run(&owner).await.unwrap();
    seed(&owner).await;
    let app = pool(db, false).await;
    let app2 = pool(db, false).await;
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role) VALUES ($1,$2,'human','active',$3,'admin')")
        .bind(A).bind(key(10)).bind(OTHER).execute(&mut *tx).await.unwrap();
    sqlx::query("INSERT INTO slook.workspace_membership VALUES ($1,$2,$3,'active')")
        .bind(A)
        .bind(WORKSPACE)
        .bind(key(10))
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    (owner, app, app2)
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn message_tools() {
    let (_owner, app, app2) = setup("slook_tools_test").await;
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let bob = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    Box::pin(tools::exercise(&app, &alice, &bob, &other)).await;
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn search_finds_what_people_type() {
    let (_owner, app, _) = setup("slook_search_test").await;
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    let public = alice.create("Public", false).await.unwrap();
    // What people type: plural or singular, accents and case aside, the start of a word.
    let mockups = alice
        .post(
            public,
            key(91),
            None,
            "Les maquettes de la Réunion INC-427".into(),
        )
        .await
        .unwrap();
    for query in [
        "maquette",
        "MAQUETTES",
        "maq",
        "reunion",
        "réunions",
        "inc-427",
        "INC 427",
        "maquette réunion",
    ] {
        let found = alice.search(query, None, None, None, None).await.unwrap();
        assert_eq!(found.len(), 1, "{query}");
        assert_eq!(found[0]["id"], mockups.to_string(), "{query}");
    }
    for query in ["maquette absente", "ma", "zz", "!!!"] {
        assert!(
            alice
                .search(query, None, None, None, None)
                .await
                .unwrap()
                .is_empty(),
            "{query}"
        );
    }
    assert!(
        other
            .search("maquette", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn posts_replies_revisions_and_revocation() {
    // A long scenario: keep its state on the heap, not on the test thread's stack.
    Box::pin(posts_scenario()).await;
}

async fn posts_scenario() {
    let (owner, app, app2) = setup("slook_chat_test").await;
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let repeat = Workspace::new(&app2, HUMAN.try_into().unwrap(), workspace(A));
    let bob = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    let plan = serde_json::json!({"version":1,"users":{"UA":false},"channels":{"CA":"Demo"},"messages":[{"text":"hidden"}],"skipped_events":0});
    assert_eq!(bob.stage_slack("TA", &plan).await, Err(Error::Invisible));
    let (a, b) = tokio::join!(
        alice.stage_slack("TA", &plan),
        repeat.stage_slack("TA", &plan)
    );
    let report = a.unwrap();
    assert_eq!(report, b.unwrap());
    assert!(!report.to_string().contains("hidden"));
    let batch: Uuid = serde_json::from_value(report["id"].clone()).unwrap();
    assert_eq!(other.slack_batch(batch, false).await, Err(Error::Invisible));
    assert_eq!(bob.slack_batch(batch, true).await, Err(Error::Invisible));
    assert_eq!(alice.stage_slack("TB", &plan).await, Err(Error::Conflict));
    assert_eq!(alice.slack_batch(batch, false).await.unwrap(), report);
    assert!(alice.channels().await.unwrap().is_empty());
    alice.slack_batch(batch, true).await.unwrap();
    assert_eq!(alice.slack_batch(batch, false).await, Err(Error::Invisible));
    let public = alice.create("Public", false).await.unwrap();
    assert_eq!(alice.stage_slack("TA", &plan).await, Err(Error::Conflict));
    let private = alice.create("Private", true).await.unwrap();
    assert_eq!(bob.channels().await.unwrap().len(), 1);
    assert!(other.channels().await.unwrap().is_empty());
    assert_eq!(bob.join(private).await, Err(Error::Invisible));
    assert_eq!(bob.participants(public).await, Err(Error::Invisible));
    assert_eq!(other.participants(private).await, Err(Error::Invisible));
    assert_eq!(alice.leave(private).await, Err(Error::Invisible));
    assert_eq!(
        bob.post(public, key(11), None, "unauthorized".into()).await,
        Err(Error::Invisible)
    );
    let private_post = alice
        .post(private, key(12), None, "restricted".into())
        .await
        .unwrap();
    assert_eq!(
        bob.messages(private, 0, None, Some("restricted")).await,
        Err(Error::Invisible)
    );
    assert_eq!(other.changes(private, 0).await, Err(Error::Invisible));
    assert_eq!(
        alice.attach(private, private_post, b"\x00").await,
        Err(Error::Invalid)
    );
    assert_eq!(
        alice.attach(private, private_post, &[b'x'; 65537]).await,
        Err(Error::Invalid)
    );
    let doc = alice.attach(private, private_post, b"draft").await.unwrap();
    assert_eq!(alice.attach(private, private_post, b"draft").await, Ok(doc));
    assert_eq!(
        alice.attach(private, private_post, b"different").await,
        Err(Error::Conflict)
    );
    assert_eq!(alice.head(private).await, Ok(2));
    assert_eq!(
        other.download(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.download(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert!(bob.channel_member(private, key(10), true).await.is_err());
    alice.channel_member(private, key(10), true).await.unwrap();
    assert_eq!(bob.messages(private, 0, None, None).await.unwrap().len(), 1);
    assert_eq!(
        bob.download(private, private_post, doc).await.unwrap(),
        b"draft"
    );
    assert_eq!(
        bob.detach(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.changes(private, 1).await.unwrap()[0]["attachment"]["bytes"],
        5
    );
    use slook_storage::messaging::files::Reservation;
    assert!(
        bob.reserve_file(
            private,
            private_post,
            3,
            &[1; 32],
            "",
            "application/octet-stream"
        )
        .await
        .is_err()
    );
    let Reservation::Pending(failed) = alice
        .reserve_file(
            private,
            private_post,
            3,
            &[1; 32],
            "",
            "application/octet-stream",
        )
        .await
        .unwrap()
    else {
        panic!()
    };
    assert!(
        other
            .abandon_file(private, private_post, failed)
            .await
            .is_err()
    );
    assert!(
        bob.abandon_file(private, private_post, failed)
            .await
            .is_err()
    );
    alice
        .abandon_file(private, private_post, failed)
        .await
        .unwrap();
    assert!(alice.collect_files(None).await.unwrap().is_empty());
    let Reservation::Pending(blob) = alice
        .reserve_file(
            private,
            private_post,
            3,
            &[1; 32],
            "",
            "application/octet-stream",
        )
        .await
        .unwrap()
    else {
        panic!()
    };
    assert!(
        alice
            .file_metadata(private, private_post, blob)
            .await
            .is_err()
    );
    assert!(
        alice
            .reserve_file(
                private,
                private_post,
                3,
                &[1; 32],
                "",
                "application/octet-stream"
            )
            .await
            .is_err()
    );
    assert!(
        bob.finish_file(private, private_post, blob, false)
            .await
            .is_err()
    );
    assert_ne!(failed, blob);
    assert!(
        alice
            .finish_file(private, private_post, failed, false)
            .await
            .is_err()
    );
    alice
        .finish_file(private, private_post, blob, false)
        .await
        .unwrap();
    assert!(
        alice
            .abandon_file(private, private_post, blob)
            .await
            .is_err()
    );
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("UPDATE slook.file_object SET expires_at=now()-interval '1 minute' WHERE id=$1")
        .bind(failed)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(alice.collect_files(None).await.unwrap(), vec![failed]);
    alice.collect_files(Some(failed)).await.unwrap();
    assert!(
        matches!(alice.reserve_file(private,private_post,3,&[1;32], "", "application/octet-stream").await.unwrap(),Reservation::Existing(id) if id==blob)
    );
    assert_eq!(
        bob.file_metadata(private, private_post, blob)
            .await
            .unwrap(),
        (3, vec![1; 32])
    );
    assert_eq!(
        other.file_metadata(private, private_post, blob).await,
        Err(Error::Invisible)
    );
    Box::pin(previews(&alice, &bob, &other, private, private_post, blob)).await;
    Box::pin(several_files(&alice, &bob, &other, private)).await;
    Box::pin(uploads_in_parts(&alice, &bob, &other, private)).await;
    let generation = "clipstral-0123456789abcdef0123456789abcdef01234567";
    let embedding = [0.03125_f32; 1024];
    let multimodal = Some((generation, embedding.as_slice()));
    use slook_storage::messaging::PdfPage;
    let pdf = [
        PdfPage {
            text: String::new(),
            visual: embedding.to_vec(),
            textual: None,
        },
        PdfPage {
            text: "syntheticpdf".into(),
            visual: embedding.to_vec(),
            textual: Some(embedding.to_vec()),
        },
    ];
    for denied in [&other, &bob] {
        assert!(
            denied
                .project_pdf(private, private_post, (1, 0), blob, generation, &pdf)
                .await
                .is_err()
        );
    }
    alice
        .project_pdf(private, private_post, (1, 0), blob, generation, &pdf)
        .await
        .unwrap();
    let pages = bob
        .search("syntheticpdf", None, None, None, multimodal)
        .await
        .unwrap();
    assert_eq!(pages.len(), 1);
    assert_eq!(pages[0]["page"], 2);
    assert_eq!(pages[0]["file_id"], blob.to_string());
    assert!(
        other
            .search("syntheticpdf", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        bob.search("syntheticpdf", Some(public), None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        bob.search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()[0]["page"],
        1
    );
    assert!(
        other
            .projection_source(private, private_post)
            .await
            .is_err()
    );
    assert!(bob.projection_source(private, private_post).await.is_err());
    assert!(
        bob.project(private, private_post, (1, 0), Some(blob), multimodal)
            .await
            .is_err()
    );
    alice
        .project(private, private_post, (1, 0), Some(blob), multimodal)
        .await
        .unwrap();
    assert_eq!(
        bob.search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(
        other
            .search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        bob.similar(private, private_post, blob)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        other.similar(private, private_post, blob).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.similar(public, private_post, blob).await,
        Err(Error::Invisible)
    );
    let page = bob.export_page(private, 0, None).await.unwrap();
    assert_eq!(page[1]["attachment"]["text"], "draft");
    assert!(page[1].get("account_id").is_none());
    assert_eq!(
        other.export_page(private, 0, None).await,
        Err(Error::Invisible)
    );
    alice.channel_member(private, key(10), false).await.unwrap();
    assert_eq!(
        bob.export_page(private, 0, Some(2)).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.download(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert_eq!(bob.participants(private).await, Err(Error::Invisible));
    alice.channel_member(private, key(10), true).await.unwrap();
    let participants = bob.participants(private).await.unwrap();
    assert_eq!(participants.len(), 2);
    assert!(
        participants
            .iter()
            .all(|p| p.get("account_id").is_none() && p.get("read_seq").is_none())
    );
    assert_eq!(participants.iter().filter(|p| p["self"] == true).count(), 1);
    bob.leave(private).await.unwrap();
    assert_eq!(bob.participants(private).await, Err(Error::Invisible));
    assert_eq!(
        bob.download(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.file_metadata(private, private_post, blob).await,
        Err(Error::Invisible)
    );
    assert!(
        bob.search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        bob.similar(private, private_post, blob).await,
        Err(Error::Invisible)
    );
    assert!(
        bob.search("syntheticpdf", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    alice
        .project(private, private_post, (1, 0), None, None)
        .await
        .unwrap();
    assert!(
        alice
            .search("syntheticpdf", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        alice
            .project_pdf(private, private_post, (1, 0), blob, generation, &pdf)
            .await
            .is_err()
    );
    alice
        .project_pdf(private, private_post, (1, 1), blob, generation, &pdf)
        .await
        .unwrap();
    alice
        .finish_file(private, private_post, blob, true)
        .await
        .unwrap();
    assert!(
        alice
            .file_metadata(private, private_post, blob)
            .await
            .is_err()
    );
    assert!(other.collect_files(None).await.unwrap().is_empty());
    assert!(
        alice
            .search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        alice
            .search("syntheticpdf", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(alice.collect_files(None).await.unwrap(), vec![blob]);
    alice.collect_files(Some(blob)).await.unwrap();
    assert!(alice.collect_files(None).await.unwrap().is_empty());
    alice.detach(private, private_post, doc).await.unwrap();
    assert_eq!(
        alice.download(private, private_post, doc).await,
        Err(Error::Invisible)
    );
    assert_eq!(bob.changes(private, 0).await, Err(Error::Invisible));
    assert!(other.direct(&[key(10)]).await.is_err());
    assert!(alice.direct(&[ACTOR]).await.is_err());
    assert!(alice.direct(&[key(10), key(10)]).await.is_err());
    let direct = alice.direct(&[key(10)]).await.unwrap();
    assert_eq!(bob.direct(&[ACTOR]).await.unwrap(), direct);
    assert_eq!(bob.leave(direct).await, Err(Error::Invisible));
    assert_eq!(
        alice.channel_member(direct, key(10), false).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        other.messages(direct, 0, None, None).await,
        Err(Error::Invisible)
    );
    let dm = alice
        .post(direct, key(19), None, "DM".into())
        .await
        .unwrap();
    assert_eq!(bob.messages(direct, 0, None, None).await.unwrap().len(), 1);
    assert!(alice.projection_source(direct, dm).await.is_err());
    assert!(
        alice
            .project(direct, dm, (1, 0), None, multimodal)
            .await
            .is_err()
    );
    let inbox = bob.inbox(None).await.unwrap();
    assert_eq!(inbox.len(), 1);
    assert_eq!(inbox[0]["reason"], "direct");
    assert!(inbox[0].get("text").is_none());
    let cursor = serde_json::from_value(inbox[0]["message_id"].clone()).unwrap();
    assert!(bob.inbox(Some(cursor)).await.unwrap().is_empty());
    assert!(other.inbox(None).await.unwrap().is_empty());
    assert!(alice.inbox(None).await.unwrap().is_empty());
    bob.read_state(direct, None, Some(true)).await.unwrap();
    assert!(bob.inbox(None).await.unwrap().is_empty());
    bob.read_state(direct, Some(1), Some(false)).await.unwrap();
    assert!(bob.inbox(None).await.unwrap().is_empty());
    assert_eq!(
        other
            .post(public, key(11), None, "cross tenant".into())
            .await,
        Err(Error::Invisible)
    );
    let (a, b) = tokio::join!(
        alice.post(public, key(13), None, "First".into()),
        repeat.post(public, key(13), None, "First".into())
    );
    let root = a.unwrap();
    assert_eq!(b.unwrap(), root);
    assert_eq!(
        alice.post(public, key(13), None, "Changed".into()).await,
        Err(Error::Conflict)
    );
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("INSERT INTO slook.embedding SELECT org_id,conversation_id,id,version,'fixture-v1',array_fill(0.05::real,ARRAY[384])::public.vector FROM slook.message WHERE org_id=$1 AND conversation_id IN ($2,$3) AND body IS NOT NULL")
        .bind(A).bind(public).bind(private).execute(&mut *tx).await.unwrap();
    tx.commit().await.unwrap();
    let vector = [0.05_f32; 384];
    let semantic = Some(("fixture-v1", vector.as_slice()));
    assert_eq!(
        alice
            .search("absent", None, None, None, semantic)
            .await
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        bob.search("restricted", None, None, None, semantic)
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(
        bob.search("restricted", Some(private), None, None, semantic)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        other
            .search("First", None, None, None, semantic)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        alice
            .search("First", None, None, None, semantic)
            .await
            .unwrap()[0]["id"],
        root.to_string()
    );
    assert_eq!(
        alice
            .search("First", None, None, None, None)
            .await
            .unwrap()
            .len(),
        1
    );
    assert_eq!(alice.projection_source(public, root).await.unwrap().0, 1);
    alice
        .project(public, root, (1, 0), None, None)
        .await
        .unwrap();
    assert!(
        alice
            .project(public, root, (1, 0), None, multimodal)
            .await
            .is_err()
    );
    alice
        .project(public, root, (1, 1), None, multimodal)
        .await
        .unwrap();
    assert_eq!(
        bob.search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        alice
            .project(public, root, (1, 1), None, Some((generation, &[0.0; 1024])))
            .await,
        Err(Error::Invalid)
    );
    let history = bob.messages(public, 0, None, None).await.unwrap();
    assert_eq!(history.len(), 1);
    let thread: Uuid = serde_json::from_value(history[0]["thread_id"].clone()).unwrap();
    assert_eq!(
        alice
            .post(private, key(14), Some(thread), "wrong thread".into())
            .await,
        Err(Error::Invisible)
    );
    assert_eq!(other.head(public).await, Err(Error::Invisible));
    assert_eq!(
        other.react(public, root, "👍", true).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.react(public, root, "👍", true).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.read_state(public, Some(1), None).await,
        Err(Error::Invisible)
    );
    bob.join(public).await.unwrap();
    let channel = |rows: Vec<serde_json::Value>| {
        rows.into_iter()
            .find(|row| row["id"] == public.to_string())
            .unwrap()
    };
    assert_eq!(channel(bob.channels().await.unwrap())["unread"], 1);
    assert_eq!(channel(alice.channels().await.unwrap())["unread"], 0);
    assert_eq!(
        bob.read_state(public, Some(2), None).await,
        Err(Error::Invalid)
    );
    assert_eq!(bob.read_state(public, Some(1), Some(true)).await, Ok(1));
    assert_eq!(bob.read_state(public, Some(0), None).await, Ok(1));
    let state = channel(bob.channels().await.unwrap());
    assert_eq!(state["muted"], true);
    assert_eq!(state["unread"], 0);
    assert_eq!(channel(alice.channels().await.unwrap())["muted"], false);
    bob.post(public, key(14), Some(thread), "Reply".into())
        .await
        .unwrap();
    assert_eq!(
        bob.revise(public, root, 1, None).await,
        Err(Error::Invisible)
    );
    for _ in 0..2 {
        bob.react(public, root, "👍", true).await.unwrap();
    }
    assert_eq!(alice.head(public).await, Ok(3));
    let inbox = alice.inbox(None).await.unwrap();
    assert_eq!(inbox.len(), 1);
    assert_eq!(inbox[0]["reason"], "reply");
    assert!(bob.inbox(None).await.unwrap().is_empty());
    assert!(other.inbox(None).await.unwrap().is_empty());
    assert_eq!(channel(alice.channels().await.unwrap())["unread"], 1);
    assert_eq!(channel(bob.channels().await.unwrap())["unread"], 0);
    assert_eq!(
        alice.messages(public, 0, None, None).await.unwrap()[0]["reactions"]["👍"],
        1
    );
    for _ in 0..2 {
        bob.react(public, root, "👍", false).await.unwrap();
    }
    assert_eq!(alice.head(public).await, Ok(4));
    alice.react(public, root, "eyes", true).await.unwrap();
    use slook_domain::mission::EvidenceAction::{Cancel, Inspect, Run};
    assert!(bob.enable_evidence(public).await.is_err());
    assert!(alice.enable_evidence(direct).await.is_err());
    let agent = alice.enable_evidence(public).await.unwrap();
    assert!(alice.queue_evidence(private, agent, "First").await.is_err());
    assert!(other.queue_evidence(public, agent, "First").await.is_err());
    let mission = bob.queue_evidence(public, agent, "First").await.unwrap();
    assert!(alice.evidence(public, mission, Inspect).await.is_err());
    let answer = bob.evidence(public, mission, Run).await.unwrap();
    assert_eq!(answer["sources"][0]["message_id"], root.to_string());
    assert_eq!(answer, bob.evidence(public, mission, Run).await.unwrap());
    let cancelled = bob.queue_evidence(public, agent, "First").await.unwrap();
    bob.evidence(public, cancelled, Cancel).await.unwrap();
    assert_eq!(
        bob.evidence(public, cancelled, Run).await.unwrap()["state"],
        "cancelled"
    );
    assert_eq!(alice.revise(public, root, 1, Some("Edited")).await, Ok(2));
    assert!(
        alice
            .project(public, root, (1, 1), None, multimodal)
            .await
            .is_err()
    );
    assert!(
        bob.search("unrelated", None, None, None, multimodal)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        bob.evidence(public, mission, Inspect).await.unwrap(),
        serde_json::json!({"state":"needs_review"})
    );
    alice.channel_member(public, agent, false).await.unwrap();
    assert!(bob.evidence(public, mission, Inspect).await.is_err());
    assert!(
        bob.search("First", None, None, None, semantic)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(alice.revise(public, root, 1, None).await, Err(Error::Stale));
    assert_eq!(
        bob.messages(public, 0, None, Some("edited"))
            .await
            .unwrap()
            .len(),
        1
    );
    assert_eq!(alice.revise(public, root, 2, None).await, Ok(3));
    assert!(
        bob.messages(public, 0, None, Some("edited"))
            .await
            .unwrap()
            .is_empty()
    );
    let history = alice.messages(public, 0, Some(thread), None).await.unwrap();
    assert!(history[0]["text"].is_null());
    assert_eq!(history[1]["text"], "Reply");
    let changes = alice.changes(public, 0).await.unwrap();
    assert_eq!(changes.len(), 7);
    assert!(changes[0]["text"].is_null());
    assert_eq!(changes[0]["reactions"], serde_json::json!({}));
    assert_eq!(changes[6]["kind"], "deleted");
    assert_eq!(
        alice.react(public, root, "eyes", true).await,
        Err(Error::Invisible)
    );
    let mut tx = scope(&app, A, OTHER).await;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM slook.message")
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    assert_eq!(count, 3);
    tx.commit().await.unwrap();
    let mut tx = scope(&owner, A, HUMAN).await;
    let outbox: i64 =
        sqlx::query_scalar("SELECT count(*) FROM slook.outbox WHERE conversation_id=$1")
            .bind(public)
            .fetch_one(&mut *tx)
            .await
            .unwrap();
    assert_eq!(outbox, 7);
    sqlx::query("UPDATE slook.workspace_membership SET state='revoked' WHERE principal_id=$1")
        .bind(ACTOR)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        alice.messages(public, 0, None, None).await,
        Err(Error::Invisible)
    );
    assert_eq!(alice.changes(private, 0).await, Err(Error::Invisible));
    assert_eq!(alice.head(public).await, Err(Error::Invisible));
    assert_eq!(
        alice.react(public, root, "eyes", true).await,
        Err(Error::Invisible)
    );
    assert_eq!(alice.members().await, Err(Error::Invisible));
    assert!(alice.inbox(None).await.unwrap().is_empty());
    assert_eq!(alice.changes(direct, 0).await, Err(Error::Invisible));
    assert_eq!(alice.channels().await, Err(Error::Invisible));
    assert_eq!(alice.create("denied", false).await, Err(Error::Invisible));
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("UPDATE slook.workspace_membership SET state='active' WHERE principal_id=$1")
        .bind(ACTOR)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        alice.messages(private, 0, None, None).await,
        Err(Error::Invisible)
    );
    assert!(alice.inbox(None).await.unwrap().is_empty());
    let plan = serde_json::json!({"version":1,"users":{"UA":false,"UB":true},"channels":{"CA":"Demo"},"messages":[
        {"channel":"CA","user":"UB","ts":"1700000000.000002","root":"1700000000.000001","text":"reply"},
        {"channel":"CA","user":"UA","ts":"1700000000.000001","root":"1700000000.000001","text":"root"}],"skipped_events":0});
    let staged = other.stage_slack("TA", &plan).await.unwrap();
    let id = serde_json::from_value(staged["id"].clone()).unwrap();
    let digest = staged["sha256"].as_str().unwrap();
    let mut tx = scope(&owner, B, HUMAN).await;
    sqlx::query("UPDATE slook.workspace_membership SET state='revoked' WHERE principal_id=$1")
        .bind(ACTOR)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(other.slack_batch(id, false).await, Err(Error::Invisible));
    assert_eq!(
        other.publish_slack(id, "TA", digest).await,
        Err(Error::Invisible)
    );
    let mut tx = scope(&owner, B, HUMAN).await;
    sqlx::query("UPDATE slook.workspace_membership SET state='active' WHERE principal_id=$1")
        .bind(ACTOR)
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        alice.publish_slack(id, "TA", digest).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        other.publish_slack(id, "TB", digest).await,
        Err(Error::Stale)
    );
    assert_eq!(
        other.publish_slack(id, "TA", &"0".repeat(64)).await,
        Err(Error::Stale)
    );
    assert!(other.channels().await.unwrap().is_empty());
    let replica = Workspace::new(&app2, HUMAN.try_into().unwrap(), workspace(B));
    let (a, b) = tokio::join!(
        other.publish_slack(id, "TA", digest),
        replica.publish_slack(id, "TA", digest)
    );
    let published = a.unwrap();
    assert_eq!(published, b.unwrap());
    assert_eq!(published["messages"], 2);
    assert_eq!(other.slack_batch(id, false).await, Err(Error::Invisible));
    let channels = other.channels().await.unwrap();
    assert_eq!(channels.len(), 1);
    assert_eq!(channels[0]["kind"], "private_channel");
    assert_eq!(channels[0]["read_seq"], 2);
    let c = serde_json::from_value(channels[0]["id"].clone()).unwrap();
    let messages = other.messages(c, 0, None, None).await.unwrap();
    assert_eq!(messages[0]["text"], "root");
    assert_eq!(messages[0]["thread_id"], messages[1]["thread_id"]);
    assert_ne!(messages[0]["author_id"], messages[1]["author_id"]);
    assert_eq!(other.changes(c, 0).await.unwrap().len(), 2);
    assert_eq!(
        alice.messages(c, 0, None, None).await,
        Err(Error::Invisible)
    );
    let mut tx = scope(&owner, B, HUMAN).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM slook.outbox")
            .fetch_one(&mut *tx)
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM slook.principal WHERE state='historical' AND account_id IS NULL"
        )
        .fetch_one(&mut *tx)
        .await
        .unwrap(),
        2
    );
    tx.commit().await.unwrap();
    let fresh = alice.direct(&[key(10)]).await.unwrap();
    assert_ne!(fresh, direct);
    assert_eq!(
        alice.export_page(direct, 0, None).await,
        Err(Error::Invisible)
    );
    bob.read_state(fresh, None, Some(true)).await.unwrap();
    alice
        .post(fresh, key(25), None, "silent".into())
        .await
        .unwrap();
    bob.read_state(fresh, None, Some(false)).await.unwrap();
    assert!(bob.inbox(None).await.unwrap().is_empty());
    let ephemeral = alice
        .post(fresh, key(26), None, "temporary".into())
        .await
        .unwrap();
    assert_eq!(bob.inbox(None).await.unwrap().len(), 1);
    let file = alice.attach(fresh, ephemeral, b"text").await.unwrap();
    let Reservation::Pending(pending) = alice
        .reserve_file(
            fresh,
            ephemeral,
            4,
            &[2; 32],
            "",
            "application/octet-stream",
        )
        .await
        .unwrap()
    else {
        panic!()
    };
    alice.revise(fresh, ephemeral, 1, None).await.unwrap();
    assert!(
        alice
            .finish_file(fresh, ephemeral, pending, false)
            .await
            .is_err()
    );
    assert!(alice.collect_files(None).await.unwrap().is_empty());
    assert_eq!(
        alice.download(fresh, ephemeral, file).await,
        Err(Error::Invisible)
    );
    assert!(bob.inbox(None).await.unwrap().is_empty());
    for n in 100..125 {
        alice
            .post(fresh, key(n), None, "line\nnext".into())
            .await
            .unwrap();
    }
    let page = alice.export_page(fresh, 0, None).await.unwrap();
    assert_eq!(page.len(), 27);
    assert_eq!(page[2]["text"], serde_json::Value::Null);
    assert!(page[2]["attachment"].is_null());
    let head = page[0]["snapshot"].as_i64().unwrap();
    let after = page[26]["next_after"].as_i64().unwrap();
    let tail = alice.export_page(fresh, after, Some(head)).await.unwrap();
    assert_eq!(tail.len(), 4);
    assert!(tail[3]["next_after"].is_null());
    alice
        .post(fresh, key(125), None, "later".into())
        .await
        .unwrap();
    assert_eq!(
        alice.export_page(fresh, after, Some(head)).await,
        Err(Error::Stale)
    );
    let photos = alice.create("Photos", false).await.unwrap();
    let source = alice
        .post(photos, key(126), None, "source".into())
        .await
        .unwrap();
    let Reservation::Pending(image) = alice
        .reserve_file(photos, source, 5, &[3; 32], "", "application/octet-stream")
        .await
        .unwrap()
    else {
        panic!()
    };
    alice
        .finish_file(photos, source, image, false)
        .await
        .unwrap();
    alice
        .project(photos, source, (1, 0), Some(image), multimodal)
        .await
        .unwrap();
    let hidden = alice.create("Hidden", true).await.unwrap();
    let candidate = alice
        .post(hidden, key(127), None, "candidate".into())
        .await
        .unwrap();
    alice
        .project(hidden, candidate, (1, 0), None, multimodal)
        .await
        .unwrap();
    assert!(bob.similar(photos, source, image).await.unwrap().is_empty());
    alice.channel_member(hidden, key(10), true).await.unwrap();
    let hits = bob.similar(photos, source, image).await.unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0]["id"], candidate.to_string());
    assert_eq!(hits[0]["matched_on"], "text");
    alice
        .project(hidden, candidate, (1, 0), None, None)
        .await
        .unwrap();
    let Reservation::Pending(document) = alice
        .reserve_file(
            hidden,
            candidate,
            5,
            &[4; 32],
            "",
            "application/octet-stream",
        )
        .await
        .unwrap()
    else {
        panic!()
    };
    alice
        .finish_file(hidden, candidate, document, false)
        .await
        .unwrap();
    alice
        .project_pdf(hidden, candidate, (1, 1), document, generation, &pdf)
        .await
        .unwrap();
    let hits = bob.similar(photos, source, image).await.unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0]["page"], 1);
    assert_eq!(hits[0]["file_id"], document.to_string());
    assert_eq!(
        other.similar(photos, source, image).await,
        Err(Error::Invisible)
    );
    alice.channel_member(hidden, key(10), false).await.unwrap();
    assert!(bob.similar(photos, source, image).await.unwrap().is_empty());
    alice
        .revise(hidden, candidate, 1, Some("updated"))
        .await
        .unwrap();
    assert!(
        alice
            .similar(photos, source, image)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        alice
            .project_pdf(hidden, candidate, (1, 1), document, generation, &pdf)
            .await
            .is_err()
    );
    assert!(bob.similar(photos, source, image).await.unwrap().is_empty());
    alice
        .finish_file(photos, source, image, true)
        .await
        .unwrap();
    assert_eq!(
        alice.similar(photos, source, image).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        alice.messages(direct, 0, None, None).await,
        Err(Error::Invisible)
    );
}

/// Name and type are shown; the preview follows the file's visibility.
async fn previews(
    alice: &Workspace<'_>,
    bob: &Workspace<'_>,
    other: &Workspace<'_>,
    private: Uuid,
    private_post: Uuid,
    blob: Uuid,
) {
    use slook_storage::messaging::files::{Preview, Reservation};
    let pdf_post = alice
        .post(private, key(4242), None, "Plan T4.pdf".into())
        .await
        .unwrap();
    for wrong in ["../Plan.pdf", "Plan\u{202e}fdp.exe"] {
        assert_eq!(
            alice
                .reserve_file(private, pdf_post, 9, &[5; 32], wrong, "application/pdf")
                .await
                .err(),
            Some(Error::Invalid)
        );
    }
    assert_eq!(
        alice
            .reserve_file(private, pdf_post, 9, &[5; 32], "Plan T4.pdf", "text/html")
            .await
            .err(),
        Some(Error::Invalid)
    );
    let Reservation::Pending(pdf) = alice
        .reserve_file(
            private,
            pdf_post,
            9,
            &[5; 32],
            "Plan T4.pdf",
            "application/pdf",
        )
        .await
        .unwrap()
    else {
        panic!()
    };
    alice
        .finish_file(private, pdf_post, pdf, false)
        .await
        .unwrap();
    let file = &bob.message(private, pdf_post).await.unwrap()["file"];
    assert_eq!(
        (&file["name"], &file["media_type"]),
        (&"Plan T4.pdf".into(), &"application/pdf".into())
    );
    assert!(matches!(
        bob.file_preview(private, pdf_post, pdf).await.unwrap(),
        Some(Preview {
            stored: None,
            size: 9,
            ..
        })
    ));
    let png = b"\x89PNG\r\n\x1a\npreview";
    assert_eq!(
        bob.keep_preview(private, pdf_post, pdf, b"<svg/>").await,
        Err(Error::Invalid)
    );
    bob.keep_preview(private, pdf_post, pdf, png).await.unwrap();
    // The first preview stays.
    alice
        .keep_preview(private, pdf_post, pdf, b"\x89PNG\r\n\x1a\nother")
        .await
        .unwrap();
    assert!(matches!(
        alice.file_preview(private, pdf_post, pdf).await.unwrap(),
        Some(Preview { stored: Some(stored), .. }) if stored == png
    ));
    assert!(
        alice
            .file_preview(private, private_post, blob)
            .await
            .unwrap()
            .is_none()
    );
    // Another organization, then a person removed from the channel, see nothing.
    assert_eq!(
        other.file_preview(private, pdf_post, pdf).await.err(),
        Some(Error::Invisible)
    );
    assert!(
        other
            .keep_preview(private, pdf_post, pdf, png)
            .await
            .is_err()
    );
    alice.channel_member(private, key(10), false).await.unwrap();
    assert_eq!(
        bob.file_preview(private, pdf_post, pdf).await.err(),
        Some(Error::Invisible)
    );
    assert!(bob.keep_preview(private, pdf_post, pdf, png).await.is_err());
    alice.channel_member(private, key(10), true).await.unwrap();
    // Out of the way of the search counts that follow.
    alice.revise(private, pdf_post, 1, None).await.unwrap();
    // Deleting the message releases the file, preview included.
    assert_eq!(alice.collect_files(None).await.unwrap(), vec![pdf]);
    alice.collect_files(Some(pdf)).await.unwrap();
}

/// Up to ten files per message, in upload order; the same content comes back as the same file.
async fn several_files(
    alice: &Workspace<'_>,
    bob: &Workspace<'_>,
    other: &Workspace<'_>,
    private: Uuid,
) {
    use slook_storage::messaging::files::Reservation;
    let post = alice
        .post(private, key(4343), None, "Trois pièces".into())
        .await
        .unwrap();
    let mut ids = Vec::new();
    for n in 0..10u8 {
        let Reservation::Pending(id) = alice
            .reserve_file(
                private,
                post,
                4,
                &[60 + n; 32],
                &format!("piece-{n}.txt"),
                "text/plain",
            )
            .await
            .unwrap()
        else {
            panic!()
        };
        alice.finish_file(private, post, id, false).await.unwrap();
        ids.push(id);
    }
    // The same bytes again: the same file, not an eleventh.
    assert!(matches!(
        alice.reserve_file(private, post, 4, &[60; 32], "copie.txt", "text/plain").await.unwrap(),
        Reservation::Existing(id) if id == ids[0]
    ));
    assert_eq!(
        alice
            .reserve_file(private, post, 4, &[99; 32], "onze.txt", "text/plain")
            .await
            .err(),
        Some(Error::Invalid)
    );
    let view = bob.message(private, post).await.unwrap();
    let listed: Vec<String> = view["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|file| file["id"].as_str().unwrap().to_owned())
        .collect();
    let mut expected: Vec<String> = ids.iter().map(Uuid::to_string).collect();
    expected.sort();
    assert_eq!(listed, expected);
    assert_eq!(view["file"]["id"], expected[0].as_str());
    assert_eq!(view["files"][3]["name"], "piece-3.txt");
    // Removing one keeps the others, and frees a place.
    alice
        .finish_file(private, post, ids[1], true)
        .await
        .unwrap();
    assert_eq!(
        bob.message(private, post).await.unwrap()["files"]
            .as_array()
            .unwrap()
            .len(),
        9
    );
    let Reservation::Pending(late) = alice
        .reserve_file(private, post, 4, &[99; 32], "onze.txt", "text/plain")
        .await
        .unwrap()
    else {
        panic!()
    };
    // Someone else cannot add to the message.
    assert!(
        bob.reserve_file(private, post, 4, &[98; 32], "intrus.txt", "text/plain")
            .await
            .is_err()
    );
    // Another organization, then a person removed from the channel, see none of them.
    assert_eq!(
        other.message(private, post).await.err(),
        Some(Error::Invisible)
    );
    assert!(other.file_metadata(private, post, ids[2]).await.is_err());
    alice.channel_member(private, key(10), false).await.unwrap();
    assert!(bob.message(private, post).await.is_err());
    assert!(bob.file_metadata(private, post, ids[2]).await.is_err());
    alice.channel_member(private, key(10), true).await.unwrap();
    // Out of the way of the search counts that follow, files released.
    alice.abandon_file(private, post, late).await.unwrap();
    alice.revise(private, post, 1, None).await.unwrap();
    // Released eight at a time.
    let mut released = 0;
    loop {
        let batch = alice.collect_files(None).await.unwrap();
        if batch.is_empty() {
            break;
        }
        for id in batch {
            alice.collect_files(Some(id)).await.unwrap();
            released += 1;
        }
    }
    // The abandoned reservation waits out its delay: a late S3 write may still land.
    assert_eq!(released, 10);
}

/// A file sent in parts: reserved without content, kept open while parts come, published
/// with the digest read back from S3.
async fn uploads_in_parts(
    alice: &Workspace<'_>,
    bob: &Workspace<'_>,
    other: &Workspace<'_>,
    private: Uuid,
) {
    use slook_storage::messaging::files::Reservation;
    const BIG: i32 = 300 << 20;
    let post = alice
        .post(private, key(4444), None, "Vidéo de la démo".into())
        .await
        .unwrap();
    assert_eq!(
        alice
            .reserve_upload(private, post, 1 << 30 | 1, "trop.mp4")
            .await
            .err(),
        Some(Error::Invalid)
    );
    assert_eq!(
        alice
            .reserve_upload(private, post, BIG, "../demo.mp4")
            .await
            .err(),
        Some(Error::Invalid)
    );
    assert!(
        bob.reserve_upload(private, post, BIG, "intrus.mp4")
            .await
            .is_err()
    );
    let video = alice
        .reserve_upload(private, post, BIG, "demo.mp4")
        .await
        .unwrap();
    // The upload identifier is recorded once; then each part checks the upload is open.
    assert!(alice.file_upload(private, post, video, None).await.is_err());
    assert_eq!(
        alice
            .file_upload(private, post, video, Some("upload-1"))
            .await
            .unwrap(),
        ("upload-1".to_owned(), BIG)
    );
    assert!(
        alice
            .file_upload(private, post, video, Some("upload-2"))
            .await
            .is_err()
    );
    assert_eq!(
        alice
            .file_upload(private, post, video, None)
            .await
            .unwrap()
            .0,
        "upload-1"
    );
    // Nobody else reaches the upload: another participant, another organization, or the
    // author once removed from the channel.
    assert!(bob.file_upload(private, post, video, None).await.is_err());
    assert_eq!(
        other.file_upload(private, post, video, None).await.err(),
        Some(Error::Invisible)
    );
    assert!(
        other
            .complete_upload(private, post, video, &[7; 32], "application/octet-stream")
            .await
            .is_err()
    );
    // Not visible before completion.
    assert!(
        bob.message(private, post).await.unwrap()["files"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        alice
            .complete_upload(private, post, video, &[7; 32], "text/html")
            .await
            .err(),
        Some(Error::Invalid)
    );
    assert_eq!(
        alice
            .complete_upload(private, post, video, &[7; 32], "application/octet-stream")
            .await
            .unwrap(),
        video
    );
    let file = &bob.message(private, post).await.unwrap()["files"][0];
    assert_eq!(
        (&file["id"], &file["bytes"], &file["name"]),
        (&video.to_string().into(), &BIG.into(), &"demo.mp4".into())
    );
    assert_eq!(
        bob.file_metadata(private, post, video).await.unwrap(),
        (BIG, vec![7; 32])
    );
    // Completed: no more parts.
    assert!(alice.file_upload(private, post, video, None).await.is_err());
    // The same content sent again in parts ends as the file already there.
    let copy = alice
        .reserve_upload(private, post, BIG, "copie.mp4")
        .await
        .unwrap();
    alice
        .file_upload(private, post, copy, Some("upload-3"))
        .await
        .unwrap();
    assert_eq!(
        alice
            .complete_upload(private, post, copy, &[7; 32], "application/octet-stream")
            .await
            .unwrap(),
        video
    );
    assert_eq!(
        bob.message(private, post).await.unwrap()["files"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    // A small file cannot be completed as if sent in parts, nor the reverse.
    let Reservation::Pending(small) = alice
        .reserve_file(private, post, 3, &[8; 32], "petit.txt", "text/plain")
        .await
        .unwrap()
    else {
        panic!()
    };
    assert!(
        alice
            .complete_upload(private, post, small, &[8; 32], "text/plain")
            .await
            .is_err()
    );
    assert!(alice.file_upload(private, post, small, None).await.is_err());
    alice.abandon_file(private, post, small).await.unwrap();
    // A removed author loses the upload in progress.
    let theirs = bob
        .post(private, key(4445), None, "Le montage".into())
        .await
        .unwrap();
    let cut = bob
        .reserve_upload(private, theirs, BIG, "montage.mp4")
        .await
        .unwrap();
    bob.file_upload(private, theirs, cut, Some("upload-5"))
        .await
        .unwrap();
    alice.channel_member(private, key(10), false).await.unwrap();
    assert!(bob.file_upload(private, theirs, cut, None).await.is_err());
    assert!(
        bob.complete_upload(private, theirs, cut, &[9; 32], "application/octet-stream")
            .await
            .is_err()
    );
    alice.channel_member(private, key(10), true).await.unwrap();
    bob.abandon_file(private, theirs, cut).await.unwrap();
    bob.revise(private, theirs, 1, None).await.unwrap();
    let late = alice
        .reserve_upload(private, post, BIG, "suite.mp4")
        .await
        .unwrap();
    alice
        .file_upload(private, post, late, Some("upload-4"))
        .await
        .unwrap();
    // Cancelled: the upload goes to collection with its S3 identifier.
    alice.abandon_file(private, post, late).await.unwrap();
    alice.revise(private, post, 1, None).await.unwrap();
    let owner_view = alice.collect_objects(None).await.unwrap();
    // The copy and the published video, released with the message.
    assert!(
        owner_view.contains(&(copy, Some("upload-3".to_owned()))),
        "{owner_view:?}"
    );
    assert!(
        owner_view.contains(&(video, Some("upload-1".to_owned()))),
        "{owner_view:?}"
    );
    for (id, _) in owner_view {
        alice.collect_objects(Some(id)).await.unwrap();
    }
}
