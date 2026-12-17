use super::{A, B, Error, HUMAN, OTHER, Workspace, key, scope};
use slook_storage::messaging::tools::{Extras, Mark, Reference};
use uuid::Uuid;

/// What `slook.message_details` returns, called directly by `account` in `org`.
async fn direct_view(
    app: &sqlx::PgPool,
    org: Uuid,
    account: Uuid,
    channel: Uuid,
    id: Uuid,
) -> Vec<serde_json::Value> {
    let mut tx = scope(app, org, account).await;
    let rows = sqlx::query_scalar("SELECT view FROM slook.message_details($1,$2,ARRAY[$3::uuid])")
        .bind(A)
        .bind(channel)
        .bind(id)
        .fetch_all(&mut *tx)
        .await
        .unwrap();
    tx.rollback().await.unwrap();
    rows
}

pub(super) async fn exercise(
    app: &sqlx::PgPool,
    alice: &Workspace<'_>,
    bob: &Workspace<'_>,
    other: &Workspace<'_>,
) {
    let private = alice.create("Origin", true).await.unwrap();
    let public = alice.create("Destination", false).await.unwrap();
    bob.join(public).await.unwrap();
    let source = alice
        .post(private, key(201), None, "restricted".into())
        .await
        .unwrap();
    let details = alice.message(private, source).await.unwrap();
    let thread = Uuid::parse_str(details["thread_id"].as_str().unwrap()).unwrap();
    let extras = |forward| Extras {
        reference: Some(Reference {
            message: source,
            version: 1,
            forward,
        }),
        mentions: vec![key(10)],
        mention_channel: false,
        mention_group_id: None,
    };
    assert_eq!(
        bob.publish(public, key(202), None, "no".into(), extras(true))
            .await,
        Err(Error::Invisible)
    );
    assert_eq!(
        alice
            .publish(public, key(202), None, "no".into(), extras(false))
            .await,
        Err(Error::Invisible)
    );
    assert!(
        alice
            .messages(public, 0, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    let broadcast = || Extras {
        mention_channel: true,
        ..Extras::default()
    };
    assert_eq!(
        bob.publish(public, key(207), None, "everyone".into(), broadcast())
            .await,
        Err(Error::Invisible)
    );
    let notice = alice
        .publish(public, key(207), None, "everyone".into(), broadcast())
        .await
        .unwrap();
    assert!(
        bob.inbox(None)
            .await
            .unwrap()
            .iter()
            .any(|r| r["message_id"] == notice.to_string() && r["reason"] == "channel")
    );
    assert_eq!(
        alice.post(public, key(207), None, "everyone".into()).await,
        Err(Error::Conflict)
    );
    let link = alice
        .publish(public, key(202), None, "see also".into(), extras(true))
        .await
        .unwrap();
    assert_eq!(
        alice
            .publish(public, key(202), None, "see also".into(), extras(true))
            .await,
        Ok(link)
    );
    assert_eq!(
        alice.post(public, key(202), None, "see also".into()).await,
        Err(Error::Conflict)
    );
    assert_eq!(
        alice.message(public, link).await.unwrap()["reference"]["kind"],
        "forward"
    );
    assert!(bob.message(public, link).await.unwrap()["reference"].is_null());
    assert!(bob.changes(public, 0).await.unwrap()[1]["reference"].is_null());
    assert!(
        bob.inbox(None)
            .await
            .unwrap()
            .iter()
            .any(|r| r["message_id"] == link.to_string() && r["reason"] == "mention")
    );
    alice.channel_member(private, key(10), true).await.unwrap();
    assert_eq!(
        bob.messages(public, 0, None, None).await.unwrap()[1]["reference"]["message_id"],
        source.to_string()
    );
    let quoted = alice
        .publish(private, key(203), None, "comment".into(), extras(false))
        .await
        .unwrap();
    assert_eq!(
        bob.message(private, quoted).await.unwrap()["reference"]["kind"],
        "quote"
    );
    alice.react(private, source, "eyes", true).await.unwrap();
    assert_eq!(
        alice.reactors(private, source, "eyes", None).await.unwrap()[0]["self"],
        true
    );
    assert_eq!(
        bob.reactors(private, source, "eyes", None).await.unwrap()[0]["self"],
        false
    );
    let seq = alice.head(private).await.unwrap();
    for _ in 0..2 {
        bob.mark(private, source, Mark::Save, true).await.unwrap();
        alice.mark(private, source, Mark::Pin, true).await.unwrap();
        bob.watch(private, thread, true).await.unwrap();
    }
    assert_eq!(alice.head(private).await.unwrap(), seq + 1);
    assert_eq!(bob.marks(None, None).await.unwrap().len(), 1);
    assert!(alice.marks(None, None).await.unwrap().is_empty());
    assert_eq!(bob.marks(Some(private), None).await.unwrap().len(), 1);
    assert_eq!(bob.following(None).await.unwrap().len(), 1);
    assert!(alice.following(None).await.unwrap().is_empty());
    let reply = alice
        .post(private, key(204), Some(thread), "reply".into())
        .await
        .unwrap();
    assert!(
        bob.inbox(None)
            .await
            .unwrap()
            .iter()
            .any(|r| r["message_id"] == reply.to_string() && r["reason"] == "thread")
    );
    bob.watch(private, thread, false).await.unwrap();
    let summary = bob.thread(private, thread).await.unwrap();
    assert_eq!(summary["root_id"], source.to_string());
    assert_eq!(summary["reply_count"], 1);
    assert_eq!(summary["unread_replies"], 1);
    assert_eq!(summary["following"], false);
    // Timeline view: summaries sit on roots only, reactions name the reader's own.
    let newest = slook_storage::messaging::Position::Before(i64::MAX);
    let roots = alice
        .history(private, newest, None, true, None)
        .await
        .unwrap();
    assert!(roots.iter().all(|m| m["thread"].is_object()));
    assert!(roots.iter().all(|m| m["id"] != reply.to_string()));
    let root = roots
        .iter()
        .find(|m| m["id"] == source.to_string())
        .unwrap();
    assert_eq!(root["thread"]["reply_count"], 1);
    assert_eq!(root["thread"]["author_ids"].as_array().unwrap().len(), 1);
    assert!(bob.message(private, reply).await.unwrap()["thread"].is_null());
    bob.react(private, reply, "👀", true).await.unwrap();
    assert_eq!(
        bob.message(private, reply).await.unwrap()["reacted"],
        serde_json::json!(["👀"])
    );
    let seen = alice.message(private, reply).await.unwrap();
    assert_eq!(seen["reacted"], serde_json::json!([]));
    assert_eq!(seen["reactions"]["👀"], 1);
    // Called directly, the details still name the reader's own reactions only.
    let direct = direct_view(app, A, OTHER, private, reply).await;
    assert_eq!(direct[0]["reacted"], serde_json::json!(["👀"]));
    assert_eq!(
        direct_view(app, A, HUMAN, private, reply).await[0]["reacted"],
        serde_json::json!([])
    );
    // Another organization learns nothing, even with the right identifiers.
    assert!(direct_view(app, B, HUMAN, private, reply).await.is_empty());
    let silent = alice
        .post(private, key(205), Some(thread), "silent".into())
        .await
        .unwrap();
    assert!(
        !bob.inbox(None)
            .await
            .unwrap()
            .iter()
            .any(|r| r["message_id"] == silent.to_string())
    );
    bob.watch(private, thread, true).await.unwrap();
    let rev = bob
        .write_draft(private, Some(thread), None, Some("notes"))
        .await
        .unwrap();
    assert_eq!(
        bob.write_draft(private, Some(thread), None, Some("stale"))
            .await,
        Err(Error::Stale)
    );
    let next = bob
        .write_draft(private, Some(thread), rev, Some("revised"))
        .await
        .unwrap();
    assert_ne!(rev, next);
    assert_eq!(
        bob.write_draft(private, Some(thread), rev, None).await,
        Err(Error::Stale)
    );
    assert_eq!(
        bob.draft(private, Some(thread)).await.unwrap()["text"],
        "revised"
    );
    assert_eq!(
        alice.draft(private, Some(thread)).await,
        Err(Error::Invisible)
    );
    bob.revise(private, reply, 1, None).await.unwrap_err();
    let own = bob
        .post(private, key(206), None, "before".into())
        .await
        .unwrap();
    bob.revise(private, own, 1, Some("after")).await.unwrap();
    assert_eq!(
        bob.edits(private, own, None).await.unwrap()[0]["text"],
        "before"
    );
    assert!(alice.edits(private, own, None).await.unwrap().is_empty());
    alice.channel_member(private, key(10), false).await.unwrap();
    for denied in [bob, other] {
        assert_eq!(denied.thread(private, thread).await, Err(Error::Invisible));
        assert_eq!(denied.message(private, source).await, Err(Error::Invisible));
        assert!(
            denied
                .reactors(private, source, "eyes", None)
                .await
                .unwrap()
                .is_empty()
        );
        assert!(denied.edits(private, own, None).await.unwrap().is_empty());
        assert!(denied.marks(Some(private), None).await.unwrap().is_empty());
        assert!(denied.marks(None, None).await.unwrap().is_empty());
        assert!(denied.following(None).await.unwrap().is_empty());
        assert_eq!(
            denied.draft(private, Some(thread)).await,
            Err(Error::Invisible)
        );
        assert!(
            denied
                .write_draft(private, None, None, Some("no"))
                .await
                .is_err()
        );
        assert!(denied.watch(private, thread, true).await.is_err());
        assert!(
            denied
                .mark(private, source, Mark::Pin, false)
                .await
                .is_err()
        );
    }
    assert!(bob.message(public, link).await.unwrap()["reference"].is_null());
    alice
        .revise(private, source, 1, Some("new content"))
        .await
        .unwrap();
    assert!(alice.message(public, link).await.unwrap()["reference"].is_null());
    alice.revise(private, source, 2, None).await.unwrap();
    assert!(alice.edits(private, source, None).await.unwrap().is_empty());
    assert!(alice.marks(Some(private), None).await.unwrap().is_empty());
    alice.channel_member(private, key(10), true).await.unwrap();
    assert_eq!(
        bob.draft(private, Some(thread)).await,
        Err(Error::Invisible)
    );
    assert!(bob.following(None).await.unwrap().is_empty());
    // Back in the private channel, then removed: the direct call follows the participation.
    assert_eq!(direct_view(app, A, OTHER, private, source).await.len(), 1);
    alice.channel_member(private, key(10), false).await.unwrap();
    assert!(direct_view(app, A, OTHER, private, source).await.is_empty());
    assert_eq!(direct_view(app, A, HUMAN, private, source).await.len(), 1);
}
