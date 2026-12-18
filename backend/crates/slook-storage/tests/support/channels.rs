use super::{A, ACTOR, B, Error, HUMAN, OTHER, WORKSPACE, Workspace, key, scope, setup, workspace};
use slook_domain::channel::{Change, Posting};
use slook_storage::messaging::files::Reservation;

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn channel_administration() {
    let (owner, app, app2) = setup("slook_channels_test").await;
    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("INSERT INTO identity.account(id,state) VALUES($1,'active')")
        .bind(key(30))
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role) VALUES($1,$2,'human','active',$3,'member')").bind(A).bind(key(31)).bind(key(30)).execute(&mut *tx).await.unwrap();
    sqlx::query("INSERT INTO slook.workspace_membership VALUES($1,$2,$3,'active')")
        .bind(A)
        .bind(WORKSPACE)
        .bind(key(31))
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let alice = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(A));
    let bob = Workspace::new(&app2, OTHER.try_into().unwrap(), workspace(A));
    let carol = Workspace::new(&app, key(30).try_into().unwrap(), workspace(A));
    let other = Workspace::new(&app, HUMAN.try_into().unwrap(), workspace(B));
    let c = alice.create("News", false).await.unwrap();
    let m = alice
        .post(c, key(301), None, "citrus".into())
        .await
        .unwrap();
    let edit = || Change::Edit {
        title: Some("Announcements"),
        topic: Some("Today"),
        description: Some("Workspace news"),
    };
    assert_eq!(other.channel(c).await, Err(Error::Invisible));
    assert_eq!(other.configure(c, 1, edit()).await, Err(Error::Invisible));
    assert_eq!(
        other.organize(c, Some(true), None, None).await,
        Err(Error::Invisible)
    );
    assert_eq!(other.moderate(c, m, 1).await, Err(Error::Invisible));
    assert_eq!(bob.channel(c).await.unwrap()["can_post"], false);
    assert_eq!(bob.configure(c, 1, edit()).await, Err(Error::Invisible));
    assert_eq!(alice.configure(c, 1, Change::MakePrivate).await, Ok(2));
    assert_eq!(bob.channel(c).await, Err(Error::Invisible));
    assert_eq!(bob.message(c, m).await, Err(Error::Invisible));
    assert_eq!(bob.head(c).await, Err(Error::Invisible));
    assert!(
        bob.search("citrus", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(bob.join(c).await, Err(Error::Invisible));
    assert_eq!(
        alice.configure(c, 2, Change::PublishHistory(0)).await,
        Err(Error::Stale)
    );
    assert_eq!(
        alice.configure(c, 2, Change::PublishHistory(1)).await,
        Ok(3)
    );
    assert_eq!(bob.message(c, m).await.unwrap()["text"], "citrus");
    bob.join(c).await.unwrap();
    bob.organize(c, Some(true), Some(" Focus "), None)
        .await
        .unwrap();
    assert_eq!(bob.channel(c).await.unwrap()["section"], "Focus");
    assert_eq!(alice.channel(c).await.unwrap()["favorite"], false);
    assert_eq!(alice.channel(c).await.unwrap()["section"], "");
    assert_eq!(alice.configure(c, 3, Change::MakePrivate).await, Ok(4));
    let b = key(10).try_into().unwrap();
    assert_eq!(alice.configure(c, 4, Change::Promote(b)).await, Ok(5));
    assert_eq!(bob.channel(c).await.unwrap()["role"], "manager");
    assert_eq!(bob.configure(c, 4, edit()).await, Err(Error::Stale));
    assert_eq!(bob.configure(c, 5, edit()).await, Ok(6));
    assert_eq!(alice.channel(c).await.unwrap()["title"], "Announcements");
    assert_eq!(
        bob.configure(c, 6, Change::Archive).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.configure(c, 6, Change::Transfer(b)).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        bob.channel_member(c, ACTOR, false).await,
        Err(Error::Invisible)
    );
    bob.channel_member(c, key(31), true).await.unwrap();
    let msg = carol
        .post(c, key(302), None, "notice".into())
        .await
        .unwrap();
    let Reservation::Pending(blob) = carol
        .reserve_file(c, msg, 4, &[7; 32], "", "application/octet-stream")
        .await
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(
        alice
            .configure(c, 6, Change::Posting(Posting::Managers))
            .await,
        Ok(7)
    );
    assert_eq!(carol.channel(c).await.unwrap()["can_post"], false);
    assert_eq!(
        carol.post(c, key(303), None, "blocked".into()).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        carol.revise(c, msg, 1, Some("blocked")).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        carol.attach(c, msg, b"blocked").await,
        Err(Error::Invisible)
    );
    assert_eq!(
        carol.finish_file(c, msg, blob, false).await,
        Err(Error::Invisible)
    );
    carol.react(c, m, "ok", true).await.unwrap();
    let posted = bob.post(c, key(304), None, "news".into()).await.unwrap();
    assert_eq!(bob.moderate(c, m, 1).await, Err(Error::Invisible));
    assert_eq!(carol.moderate(c, posted, 1).await, Err(Error::Invisible));
    use slook_storage::messaging::groups::Change as Group;
    let g = key(306);
    alice
        .change_group(g, Group::Create("publishers"))
        .await
        .unwrap();
    alice.change_group(g, Group::Add(key(31))).await.unwrap();
    assert!(bob.grant_group(c, g, true, true).await.is_err());
    alice.grant_group(c, g, true, false).await.unwrap();
    assert_eq!(carol.channel(c).await.unwrap()["can_post"], true);
    let delegated = carol
        .post(c, key(307), None, "delegated".into())
        .await
        .unwrap();
    assert!(carol.configure(c, 7, edit()).await.is_err());
    alice.grant_group(c, g, false, true).await.unwrap();
    assert!(carol.revise(c, delegated, 1, Some("no")).await.is_err());
    assert!(carol.moderate(c, posted, 1).await.is_err());
    alice.change_group(g, Group::Delete).await.unwrap();
    assert!(carol.group_permissions(c).await.unwrap().is_empty());
    assert_eq!(carol.channel(c).await.unwrap()["can_moderate"], false);
    assert_eq!(bob.moderate(c, msg, 2).await, Err(Error::Stale));
    assert_eq!(bob.moderate(c, msg, 1).await, Ok(2));
    assert_eq!(carol.message(c, msg).await, Err(Error::Invisible));
    alice
        .change_group(g, Group::Create("moderators"))
        .await
        .unwrap();
    alice.change_group(g, Group::Add(key(10))).await.unwrap();
    alice.grant_group(c, g, false, true).await.unwrap();
    bob.channel_member(c, key(31), false).await.unwrap();
    assert_eq!(carol.channel(c).await, Err(Error::Invisible));
    assert_eq!(alice.configure(c, 7, Change::Demote(b)).await, Ok(8));
    assert_eq!(bob.configure(c, 8, edit()).await, Err(Error::Invisible));
    assert_eq!(bob.moderate(c, delegated, 1).await, Ok(2));
    alice.grant_group(c, g, false, false).await.unwrap();
    assert_eq!(
        bob.channel_member(c, key(31), true).await,
        Err(Error::Invisible)
    );
    assert_eq!(alice.configure(c, 8, Change::Transfer(b)).await, Ok(9));
    assert_eq!(alice.channel(c).await.unwrap()["role"], "participant");
    assert_eq!(
        alice.configure(c, 9, Change::Archive).await,
        Err(Error::Invisible)
    );
    assert_eq!(bob.leave(c).await, Err(Error::Invisible));
    assert_eq!(
        bob.configure(c, 9, Change::Delete(0)).await,
        Err(Error::Conflict)
    );
    assert_eq!(bob.configure(c, 9, Change::Archive).await, Ok(10));
    assert!(
        bob.post(c, key(305), None, "archived".into())
            .await
            .is_err()
    );
    assert_eq!(alice.message(c, m).await.unwrap()["text"], "citrus");
    assert_eq!(bob.configure(c, 10, Change::Restore).await, Ok(11));
    alice.leave(c).await.unwrap();
    assert_eq!(alice.channel(c).await, Err(Error::Invisible));
    assert_eq!(
        alice.organize(c, Some(true), None, None).await,
        Err(Error::Invisible)
    );
    assert_eq!(bob.configure(c, 11, Change::Archive).await, Ok(12));
    let head = bob.head(c).await.unwrap();
    assert_eq!(
        bob.configure(c, 12, Change::Delete(head - 1)).await,
        Err(Error::Stale)
    );
    assert_eq!(bob.configure(c, 12, Change::Delete(head)).await, Ok(13));
    assert_eq!(bob.channel(c).await, Err(Error::Invisible));
    assert_eq!(bob.head(c).await, Err(Error::Invisible));
    assert!(
        bob.search("citrus", None, None, None, None)
            .await
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        bob.configure(c, 13, Change::Restore).await,
        Err(Error::Invisible)
    );
    let dm = alice.direct(&[key(10)]).await.unwrap();
    assert_eq!(
        alice.configure(dm, 1, Change::Archive).await,
        Err(Error::Invisible)
    );
    assert_eq!(
        alice.configure(dm, 1, Change::PublishHistory(0)).await,
        Err(Error::Invisible)
    );
}
