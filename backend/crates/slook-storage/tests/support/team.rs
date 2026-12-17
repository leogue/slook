use super::{A, ACTOR, B, Error, HUMAN, OTHER, Workspace, key, scope, setup, workspace};
use slook_storage::messaging::team::{Action, Fields, Profile, Report};
use uuid::Uuid;

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn team_lifecycle() {
    let (owner, app, app2) = setup("slook_team_test").await;
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let bob = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    let (cancelled, secret) = alice.invite("Cancelled", false).await.unwrap();
    assert!(other.cancel_invitation(cancelled).await.is_err());
    assert!(
        other
            .team_list(Report::Invitations)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        other
            .team_list(Report::Events(None))
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        bob.team_list(Report::Invitations).await.unwrap()[0]["state"],
        "pending"
    );
    alice.cancel_invitation(cancelled).await.unwrap();
    assert!(
        !sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT FROM identity.enrollment WHERE digest=$1)"
        )
        .bind(secret.digest())
        .fetch_one(&owner)
        .await
        .unwrap()
    );
    assert!(
        alice
            .team_action(cancelled, Action::Reactivate)
            .await
            .is_err()
    );
    let (guest_id, _) = bob.invite("Visiting", true).await.unwrap();
    let mut tx = scope(&owner, A, HUMAN).await;
    let aid: Uuid =
        sqlx::query_scalar("SELECT account_id FROM slook.principal WHERE org_id=$1 AND id=$2")
            .bind(A)
            .bind(guest_id)
            .fetch_one(&mut *tx)
            .await
            .unwrap();
    tx.commit().await.unwrap();
    let guest = Workspace::new(&app2, aid.try_into().unwrap(), workspace(A));
    assert!(guest.members().await.is_err());
    assert!(alice.approve(guest_id, aid).await.is_err());
    assert!(
        alice
            .team_action(guest_id, Action::Reactivate)
            .await
            .is_err()
    );
    sqlx::query("UPDATE identity.account SET last_authenticated_at=now() WHERE id IN ($1,$2)")
        .bind(aid)
        .bind(OTHER)
        .execute(&owner)
        .await
        .unwrap();
    alice.approve(guest_id, aid).await.unwrap();
    assert!(alice.approve(guest_id, aid).await.is_err());
    assert!(alice.team_action(guest_id, Action::Admin).await.is_err());
    assert_eq!(guest.members().await.unwrap().len(), 1);
    let public = alice.create("Public", false).await.unwrap();
    let private = alice.create("Private", true).await.unwrap();
    let post = alice
        .post(public, key(406), None, "cobalt".into())
        .await
        .unwrap();
    assert!(guest.channels().await.unwrap().is_empty());
    assert!(guest.message(public, post).await.is_err());
    assert!(
        guest
            .search("cobalt", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(guest.join(public).await.is_err());
    assert!(guest.create("Bypass", false).await.is_err());
    assert!(guest.direct(&[ACTOR]).await.is_err());
    assert!(alice.direct(&[guest_id]).await.is_err());
    alice
        .profile(Profile::Fields(Fields {
            display_name: Some("Updated"),
            status: Some("Busy"),
            given_name: Some("Alice"),
            family_name: Some("Martin"),
            email: Some("Alice.Martin@example.org"),
            title: Some("Design"),
        }))
        .await
        .unwrap();
    for wrong in ["alice", "a@b", "a b@example.org", "@example.org"] {
        let fields = Fields {
            email: Some(wrong),
            ..Fields::default()
        };
        assert_eq!(
            alice.profile(Profile::Fields(fields)).await,
            Err(Error::Invalid)
        );
    }
    let me = alice.members().await.unwrap();
    let me = me.iter().find(|m| m["self"] == true).unwrap();
    assert_eq!(
        (
            &me["given_name"],
            &me["family_name"],
            &me["email"],
            &me["title"]
        ),
        (
            &"Alice".into(),
            &"Martin".into(),
            &"alice.martin@example.org".into(),
            &"Design".into()
        )
    );
    // A guest outside of every shared conversation learns nothing about Alice.
    assert!(
        guest
            .members()
            .await
            .unwrap()
            .iter()
            .all(|m| m["email"] != "alice.martin@example.org")
    );
    let rgba = vec![42; 16384];
    alice.profile(Profile::Avatar(Some(&rgba))).await.unwrap();
    assert!(other.avatar(ACTOR).await.is_err());
    assert_eq!(guest.avatar(ACTOR).await, Err(Error::Invisible));
    alice.channel_member(private, guest_id, true).await.unwrap();
    assert_eq!(guest.avatar(ACTOR).await.unwrap(), rgba);
    assert_eq!(guest.members().await.unwrap().len(), 2);
    let target = guest_id.try_into().unwrap();
    assert!(
        alice
            .configure(private, 1, slook_domain::channel::Change::Promote(target))
            .await
            .is_err()
    );
    assert!(
        alice
            .configure(private, 1, slook_domain::channel::Change::Transfer(target))
            .await
            .is_err()
    );
    guest
        .post(private, key(407), None, "allowed".into())
        .await
        .unwrap();
    alice
        .channel_member(private, guest_id, false)
        .await
        .unwrap();
    assert!(guest.avatar(ACTOR).await.is_err());
    assert!(guest.head(private).await.is_err());
    assert!(guest.invite("Denied", false).await.is_err());
    assert!(bob.team_action(ACTOR, Action::Member).await.is_err());
    assert!(alice.team_action(ACTOR, Action::Suspend).await.is_err());
    alice.team_action(key(10), Action::Member).await.unwrap();
    assert!(bob.team_list(Report::Events(None)).await.is_err());
    assert!(bob.team_list(Report::Invitations).await.is_err());
    assert!(bob.team_list(Report::Suspended).await.is_err());
    use slook_storage::messaging::{groups::Change, tools::Extras};
    let g = key(410);
    assert!(bob.change_group(g, Change::Create("design")).await.is_err());
    alice
        .change_group(g, Change::Create("design"))
        .await
        .unwrap();
    assert_eq!(
        alice.change_group(key(411), Change::Create("design")).await,
        Err(Error::Conflict)
    );
    assert!(other.change_group(g, Change::Delete).await.is_err());
    assert!(other.groups().await.unwrap().is_empty());
    assert!(guest.groups().await.unwrap().is_empty());
    assert!(alice.change_group(g, Change::Add(guest_id)).await.is_err());
    alice.change_group(g, Change::Add(key(10))).await.unwrap();
    alice
        .change_group(g, Change::Rename("studio"))
        .await
        .unwrap();
    assert_eq!(bob.groups().await.unwrap()[0]["handle"], "studio");
    alice.grant_group(private, g, true, false).await.unwrap();
    assert!(bob.group_permissions(private).await.unwrap().is_empty());
    assert!(other.group_permissions(private).await.unwrap().is_empty());
    assert!(bob.head(private).await.is_err());
    assert!(bob.grant_group(private, g, true, true).await.is_err());
    alice.channel_member(private, key(10), true).await.unwrap();
    let mention = || Extras {
        mention_group_id: Some(g),
        ..Extras::default()
    };
    let msg = alice
        .publish(private, key(412), None, "update".into(), mention())
        .await
        .unwrap();
    assert_eq!(
        bob.message(private, msg).await.unwrap()["mentions"][0],
        key(10).to_string()
    );
    assert_eq!(bob.inbox(None).await.unwrap()[0]["reason"], "mention");
    assert_eq!(bob.group_permissions(private).await.unwrap().len(), 1);
    alice
        .change_group(g, Change::Remove(key(10)))
        .await
        .unwrap();
    assert_eq!(
        alice
            .publish(private, key(412), None, "update".into(), mention())
            .await,
        Ok(msg)
    );
    assert_eq!(
        alice.post(private, key(412), None, "update".into()).await,
        Err(Error::Conflict)
    );
    alice.change_group(g, Change::Add(key(10))).await.unwrap();
    alice.team_action(key(10), Action::Admin).await.unwrap();
    alice.channel_member(private, key(10), true).await.unwrap();
    alice.team_action(key(10), Action::Suspend).await.unwrap();
    assert!(bob.groups().await.unwrap().is_empty());
    assert!(bob.group_permissions(private).await.unwrap().is_empty());
    assert_eq!(
        alice.groups().await.unwrap()[0]["members"],
        serde_json::json!([])
    );
    assert!(bob.members().await.is_err());
    assert!(bob.head(private).await.is_err());
    assert!(bob.avatar(ACTOR).await.is_err());
    assert!(bob.team_list(Report::Events(None)).await.is_err());
    assert_eq!(alice.team_list(Report::Suspended).await.unwrap().len(), 1);
    assert!(other.team_list(Report::Suspended).await.unwrap().is_empty());
    assert!(
        other
            .team_action(key(10), Action::Reactivate)
            .await
            .is_err()
    );
    alice
        .team_action(key(10), Action::Reactivate)
        .await
        .unwrap();
    assert!(bob.head(private).await.is_err());
    assert!(bob.head(public).await.is_ok());
    assert!(bob.team_list(Report::Events(None)).await.is_err());
    let events = alice.team_list(Report::Events(None)).await.unwrap();
    assert_eq!(events[0]["action"], "reactivate");
    assert!(
        events
            .iter()
            .all(|v| v.get("account_id").is_none() && v.get("enrollment").is_none())
    );
}
