use super::{A, ACTOR, B, Error, HUMAN, OTHER, WORKSPACE, Workspace, key, scope, setup, workspace};
use serde_json::{Value, json};
use slook_storage::messaging::{
    Position,
    sync::{Alerts, Preferences, QuietHours},
    team::{Fields, Profile},
    tools::{Extras, Mark},
};
use uuid::Uuid;

fn cursor(state: &Value) -> Option<i64> {
    Some(state["cursor"].as_i64().unwrap())
}
fn kinds(state: &Value, channel: Uuid) -> Vec<String> {
    let mut kinds: Vec<_> = state["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["channel_id"] == channel.to_string())
        .map(|c| c["kind"].as_str().unwrap().to_owned())
        .collect();
    kinds.sort();
    kinds
}
fn heads(state: &Value) -> Vec<(String, i64)> {
    state["channels"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| {
            (
                c["id"].as_str().unwrap().into(),
                c["last_seq"].as_i64().unwrap(),
            )
        })
        .collect()
}
fn revision(state: &Value, kind: &str) -> Option<i64> {
    state["changes"]
        .as_array()?
        .iter()
        .find(|c| c["kind"] == kind)?["revision"]
        .as_i64()
}
fn relevant() -> Preferences<'static> {
    Preferences::default()
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn catch_up_preferences_and_presence() {
    let (owner, app, app2) = setup("slook_sync_test").await;
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let bob = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    let stranger = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(B));
    assert_eq!(stranger.sync(None, None).await, Err(Error::Invisible));
    assert_eq!(stranger.preferences().await, Err(Error::Invisible));
    assert_eq!(stranger.principal().await, Err(Error::Invisible));
    assert_eq!(alice.principal().await, Ok(ACTOR));
    assert_eq!(alice.sync(Some(-1), None).await, Err(Error::Invalid));
    assert_eq!(alice.sync(Some(i64::MAX), None).await, Err(Error::Expired));

    // A first call is a snapshot, without replaying personal history.
    let start = bob.sync(None, None).await.unwrap();
    assert_eq!(
        (&start["channels"], &start["changes"]),
        (&json!([]), &json!([]))
    );
    let private = alice.create("Private", true).await.unwrap();
    let before = alice
        .post(private, key(501), None, "quartz".into())
        .await
        .unwrap();
    let state = bob.sync(cursor(&start), None).await.unwrap();
    assert!(heads(&state).is_empty() && kinds(&state, private).is_empty());
    assert!(heads(&bob.sync(None, Some(&[private])).await.unwrap()).is_empty());

    alice.channel_member(private, key(10), true).await.unwrap();
    let state = bob.sync(cursor(&state), None).await.unwrap();
    assert_eq!(heads(&state), [(private.to_string(), 1)]);
    assert_eq!(kinds(&state, private), ["channel"]);
    assert!(kinds(&other.sync(Some(0), None).await.unwrap(), private).is_empty());

    // Every personal change reaches the other devices of the same person only.
    let at = cursor(&bob.sync(None, None).await.unwrap());
    let alice_at = cursor(&alice.sync(None, None).await.unwrap());
    let thread =
        serde_json::from_value(bob.message(private, before).await.unwrap()["thread_id"].clone())
            .unwrap();
    bob.write_draft(private, None, None, Some("draft"))
        .await
        .unwrap();
    bob.mark(private, before, Mark::Save, true).await.unwrap();
    bob.watch(private, thread, true).await.unwrap();
    bob.read_state(private, Some(1), None).await.unwrap();
    let state = bob.sync(at, None).await.unwrap();
    assert_eq!(
        kinds(&state, private),
        ["channel", "draft", "following", "saved"]
    );
    assert!(kinds(&alice.sync(alice_at, None).await.unwrap(), private).is_empty());
    // Coalesced: the journal does not grow with repeated changes.
    let first = revision(&state, "draft").unwrap();
    let draft = bob.draft(private, None).await.unwrap();
    let held = serde_json::from_value(draft["revision"].clone()).unwrap();
    bob.write_draft(private, None, Some(held), Some("longer"))
        .await
        .unwrap();
    let state = bob.sync(at, None).await.unwrap();
    assert_eq!(kinds(&state, private).len(), 4);
    assert_eq!(revision(&state, "draft"), Some(first + 1));

    // A slow transaction must still be reported after a faster, newer one.
    let mut slow = scope(&owner, A, HUMAN).await;
    sqlx::query("SELECT slook.touch($1,$2,$3,'saved',$4)")
        .bind(A)
        .bind(WORKSPACE)
        .bind(key(10))
        .bind(key(599))
        .execute(&mut *slow)
        .await
        .unwrap();
    bob.organize(private, Some(true), None, None).await.unwrap();
    let during = bob.sync(at, None).await.unwrap();
    assert!(kinds(&during, key(599)).is_empty());
    slow.commit().await.unwrap();
    let after = bob.sync(cursor(&during), None).await.unwrap();
    assert_eq!(kinds(&after, key(599)), ["saved"]);

    // Newest messages first, without changing access rules.
    let newest = bob
        .history(private, Position::Before(2), None, false, None)
        .await
        .unwrap();
    assert_eq!((newest.len(), &newest[0]["seq"]), (1, &json!(1)));
    assert!(
        bob.history(private, Position::Before(1), None, false, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        other
            .history(private, Position::Before(9), None, false, None)
            .await,
        Err(Error::Invisible)
    );

    // Notification choices. Named mentions and directs are never filtered.
    let reasons = async || -> Vec<String> {
        bob.inbox(None)
            .await
            .unwrap()
            .iter()
            .map(|i| i["reason"].as_str().unwrap().into())
            .collect()
    };
    let all = || Extras {
        mention_channel: true,
        ..Extras::default()
    };
    assert!(reasons().await.is_empty());
    alice
        .post(private, key(502), None, "plain".into())
        .await
        .unwrap();
    assert!(reasons().await.is_empty());
    bob.organize(private, None, None, Some(Alerts::All))
        .await
        .unwrap();
    assert_eq!(bob.channel(private).await.unwrap()["alerts"], "all");
    assert_eq!(alice.channel(private).await.unwrap()["alerts"], "relevant");
    let at = cursor(&bob.sync(None, None).await.unwrap());
    alice
        .post(private, key(503), None, "each".into())
        .await
        .unwrap();
    assert_eq!(reasons().await, ["message"]);
    assert_eq!(
        kinds(&bob.sync(at, None).await.unwrap(), private),
        ["inbox"]
    );
    alice
        .publish(private, key(504), None, "all".into(), all())
        .await
        .unwrap();
    assert_eq!(reasons().await, ["channel", "message"]);
    alice
        .post(private, key(505), Some(thread), "followed".into())
        .await
        .unwrap();
    assert_eq!(reasons().await[0], "thread");
    bob.set_preferences(Preferences {
        threads: Some(false),
        channel_mentions: Some(false),
        ..relevant()
    })
    .await
    .unwrap();
    alice
        .publish(private, key(506), None, "again".into(), all())
        .await
        .unwrap();
    assert_eq!(reasons().await[0], "message");
    bob.organize(private, None, None, Some(Alerts::Relevant))
        .await
        .unwrap();
    let count = reasons().await.len();
    alice
        .publish(private, key(507), None, "quiet".into(), all())
        .await
        .unwrap();
    alice
        .post(private, key(508), Some(thread), "quiet".into())
        .await
        .unwrap();
    assert_eq!(reasons().await.len(), count);
    let named = Extras {
        mentions: vec![key(10)],
        ..Extras::default()
    };
    alice
        .publish(private, key(509), None, "you".into(), named)
        .await
        .unwrap();
    assert_eq!(reasons().await[0], "mention");
    let mine = bob
        .post(private, key(510), None, "question".into())
        .await
        .unwrap();
    let root =
        serde_json::from_value(bob.message(private, mine).await.unwrap()["thread_id"].clone())
            .unwrap();
    alice
        .post(private, key(511), Some(root), "answer".into())
        .await
        .unwrap();
    assert_eq!(reasons().await[0], "reply");
    bob.set_preferences(Preferences {
        replies: Some(false),
        ..relevant()
    })
    .await
    .unwrap();
    let count = reasons().await.len();
    alice
        .post(private, key(512), Some(root), "more".into())
        .await
        .unwrap();
    assert_eq!(reasons().await.len(), count);
    let direct = alice.direct(&[key(10)]).await.unwrap();
    alice
        .post(direct, key(513), None, "direct".into())
        .await
        .unwrap();
    assert_eq!(reasons().await[0], "direct");

    // Do not disturb: personal, reversible, with a validated time zone.
    let defaults = alice.preferences().await.unwrap();
    assert_eq!(defaults["threads"], true);
    assert_eq!(defaults["do_not_disturb"], false);
    assert_eq!(defaults["quiet_hours"], Value::Null);
    assert_eq!(alice.set_preferences(relevant()).await, Err(Error::Invalid));
    let night = |timezone| Preferences {
        quiet_hours: Some(Some(QuietHours {
            from: 1320,
            to: 420,
            timezone,
        })),
        ..relevant()
    };
    assert_eq!(
        alice.set_preferences(night("Mars/Base")).await,
        Err(Error::Invalid)
    );
    alice.set_preferences(night("Europe/Paris")).await.unwrap();
    assert_eq!(
        alice.preferences().await.unwrap()["quiet_hours"],
        json!({"from":"22:00","to":"07:00","timezone":"Europe/Paris"})
    );
    let snooze = |minutes| Preferences {
        snooze_minutes: Some(minutes),
        ..relevant()
    };
    assert_eq!(
        alice.set_preferences(snooze(10081)).await,
        Err(Error::Invalid)
    );
    alice.set_preferences(snooze(30)).await.unwrap();
    assert_eq!(alice.preferences().await.unwrap()["do_not_disturb"], true);
    assert_eq!(
        alice.sync(None, None).await.unwrap()["do_not_disturb"],
        true
    );
    assert_eq!(bob.sync(None, None).await.unwrap()["do_not_disturb"], false);
    assert_eq!(
        other.preferences().await.unwrap()["snooze_until"],
        Value::Null
    );
    alice.set_preferences(snooze(0)).await.unwrap();
    alice
        .set_preferences(Preferences {
            quiet_hours: Some(None),
            ..relevant()
        })
        .await
        .unwrap();
    assert_eq!(alice.preferences().await.unwrap()["do_not_disturb"], false);
    // Evaluate fixed ranges against the database clock, across midnight too.
    for (offset, length, expected) in [(-60, 120, true), (60, 60, false), (-60, 1380, true)] {
        let mut tx = scope(&app, A, HUMAN).await;
        let quiet: bool = sqlx::query_scalar("SELECT slook.quiet_now(ROW($1,$2,$3,true,true,true,true,NULL,
            mod(clock.m+1440+$4,1440),mod(clock.m+1440+$4+$5,1440),'UTC')::slook.notification_preference)
            FROM (SELECT (extract(hour FROM now() AT TIME ZONE 'UTC')*60+extract(minute FROM now() AT TIME ZONE 'UTC'))::int AS m) AS clock")
            .bind(A).bind(WORKSPACE).bind(ACTOR).bind(offset).bind(length).fetch_one(&mut *tx).await.unwrap();
        assert_eq!(quiet, expected, "{offset} {length}");
        tx.rollback().await.unwrap();
    }

    // Presence follows the directory, the organization and the person's choice.
    let both = [ACTOR, key(10)];
    assert_eq!(bob.visible_people(&both).await.unwrap(), both);
    assert_eq!(other.visible_people(&both).await.unwrap(), [ACTOR]);
    assert!(stranger.visible_people(&both).await.is_err());
    assert_eq!(alice.may_type(private, Some(root)).await, Ok(true));
    assert_eq!(alice.may_type(private, Some(key(1))).await, Ok(false));
    assert_eq!(other.may_type(private, None).await, Ok(false));
    alice
        .set_preferences(Preferences {
            show_presence: Some(false),
            ..relevant()
        })
        .await
        .unwrap();
    assert_eq!(bob.visible_people(&both).await.unwrap(), [key(10)]);
    assert_eq!(alice.visible_people(&both).await.unwrap(), both);
    assert_eq!(alice.may_type(private, None).await, Ok(false));
    let public = alice.create("Public", false).await.unwrap();
    assert!(bob.head(public).await.is_ok());
    assert_eq!(bob.may_type(public, None).await, Ok(false));
    assert_eq!(
        bob.participates(&[public, private]).await.unwrap(),
        [private]
    );

    // Shared directory counter, then loss of access within the organization.
    let known = bob.sync(None, None).await.unwrap();
    alice
        .profile(Profile::Fields(Fields {
            display_name: Some("Renamed"),
            ..Fields::default()
        }))
        .await
        .unwrap();
    let renamed = bob.sync(cursor(&known), None).await.unwrap();
    assert!(renamed["directory_revision"].as_i64() > known["directory_revision"].as_i64());
    alice.channel_member(private, key(10), false).await.unwrap();
    let lost = bob.sync(cursor(&renamed), None).await.unwrap();
    assert!(
        heads(&lost)
            .iter()
            .all(|(id, _)| *id != private.to_string())
    );
    assert!(kinds(&lost, private).contains(&"channel".into()));
    assert!(bob.participates(&[private]).await.unwrap().is_empty());
    assert_eq!(
        bob.history(private, Position::Before(9), None, false, None)
            .await,
        Err(Error::Invisible)
    );
    assert_eq!(bob.may_type(private, None).await, Ok(false));
    assert_eq!(
        bob.organize(private, None, None, Some(Alerts::All)).await,
        Err(Error::Invisible)
    );
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("UPDATE slook.principal SET org_role='member' WHERE org_id=$1 AND id=$2")
        .bind(A)
        .bind(key(10))
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    alice.revoke(key(10)).await.unwrap();
    assert_eq!(bob.sync(cursor(&lost), None).await, Err(Error::Invisible));
    assert!(bob.visible_people(&both).await.is_err());
    assert_eq!(bob.preferences().await, Err(Error::Invisible));
    assert_eq!(alice.visible_people(&both).await.unwrap(), [ACTOR]);
}
