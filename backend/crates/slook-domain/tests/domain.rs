use slook_domain::{access::*, ids::*, messaging::*};
use uuid::Uuid;

// Deliberately reuse local IDs between tenants and workspaces.
fn id<T: TryFrom<Uuid, Error = InvalidId>>(n: u8) -> T {
    T::try_from(Uuid::from_u128(
        0x018f1234_5678_7000_8000_000000000000 | u128::from(n),
    ))
    .unwrap()
}

fn fixture(kind: ConversationKind) -> (HumanAccess, Conversation) {
    let org = id(1);
    let workspace = WorkspaceKey { org, id: id(2) };
    let key = ConversationKey {
        workspace,
        id: id(3),
    };
    let principal = PrincipalKey { org, id: id(4) };
    let account = id(5);
    let access = HumanAccess {
        organization: org,
        organization_state: OrganizationState::Active,
        account,
        principal: Principal {
            key: principal,
            state: PrincipalState::Human {
                account,
                role: OrganizationRole::Member,
            },
        },
        workspace: Some(Membership {
            principal,
            resource: workspace,
        }),
        publication_grant: None,
        conversation: Some(Membership {
            principal,
            resource: key,
        }),
    };
    (
        access,
        Conversation {
            key,
            kind,
            publication: Publication::Published,
            posting: slook_domain::channel::Posting::Participants,
        },
    )
}

fn post(access: &HumanAccess, conversation: &Conversation) -> Result<NewPost, PostError> {
    conversation.post_text(access, id(6), Destination::Start(id(7)), "Hello".into())
}

fn denied(access: &HumanAccess, conversation: &Conversation) {
    assert!(!access.can_read(conversation));
    assert_eq!(
        post(access, conversation).err(),
        Some(PostError::AccessDenied)
    );
}

#[test]
fn identifiers_require_rfc_variant_and_version_seven() {
    for value in [
        Uuid::nil(),
        Uuid::from_u128(0x018f1234_5678_4000_8000_000000000001),
        Uuid::from_u128(0x018f1234_5678_7000_0000_000000000001),
    ] {
        assert_eq!(AccountId::try_from(value), Err(InvalidId));
    }
    let account: AccountId = id(1);
    assert_eq!(AccountId::try_from(Uuid::from(account)), Ok(account));
}

#[test]
fn tenant_and_workspace_are_both_required_even_for_public_reads() {
    let (mut access, mut channel) = fixture(ConversationKind::PublicChannel);
    channel.key.workspace.org = id(8);
    denied(&access, &channel);
    // Even matching resource IDs on the two membership rows cannot cross tenants.
    access.workspace.as_mut().unwrap().resource = channel.key.workspace;
    access.conversation.as_mut().unwrap().resource = channel.key;
    denied(&access, &channel);
    access.organization = id(8);
    denied(&access, &channel);

    let (mut access, mut channel) = fixture(ConversationKind::PublicChannel);
    channel.key.workspace.id = id(8);
    denied(&access, &channel);
    channel.key.workspace.id = id(2);
    assert!(access.can_read(&channel));
    access.workspace = None;
    denied(&access, &channel);
}

#[test]
fn suspension_blocks_existing_memberships() {
    let (mut access, channel) = fixture(ConversationKind::PublicChannel);
    assert!(post(&access, &channel).is_ok());
    access.organization_state = OrganizationState::Suspended;
    denied(&access, &channel);
}

#[test]
fn no_impersonation_via_account_or_foreign_membership() {
    let (mut access, channel) = fixture(ConversationKind::PrivateChannel);
    access.account = id(9);
    denied(&access, &channel);
    access.account = id(5);
    access.workspace.as_mut().unwrap().principal.id = id(9);
    denied(&access, &channel);
    access.workspace.as_mut().unwrap().principal = access.principal.key;
    access.conversation.as_mut().unwrap().principal.org = id(9);
    denied(&access, &channel);
    access.conversation.as_mut().unwrap().principal = access.principal.key;
    access.conversation.as_mut().unwrap().resource.id = id(9);
    denied(&access, &channel);
}

#[test]
fn private_and_direct_membership_revocation_has_no_admin_override() {
    for kind in [
        ConversationKind::PrivateChannel,
        ConversationKind::Direct,
        ConversationKind::GroupDirect,
    ] {
        for role in [
            OrganizationRole::Member,
            OrganizationRole::Admin,
            OrganizationRole::Owner,
        ] {
            let (mut access, channel) = fixture(kind);
            access.principal.state = PrincipalState::Human {
                account: access.account,
                role,
            };
            assert!(access.can_read(&channel));
            assert!(post(&access, &channel).is_ok());
            access.conversation = None;
            denied(&access, &channel);
        }
    }
}

#[test]
fn inactive_and_machine_profiles_cannot_use_the_human_path() {
    let (mut access, channel) = fixture(ConversationKind::PublicChannel);
    let owner = PrincipalKey {
        org: access.organization,
        id: id(9),
    };
    for state in [
        PrincipalState::Historical,
        PrincipalState::Pending,
        PrincipalState::Suspended,
        PrincipalState::Agent { owner },
        PrincipalState::Service { owner },
    ] {
        access.principal.state = state;
        denied(&access, &channel);
    }
}

#[test]
fn guests_need_explicit_channel_participation_and_never_receive_directs() {
    let (mut access, mut channel) = fixture(ConversationKind::PublicChannel);
    access.principal.state = PrincipalState::Human {
        account: access.account,
        role: OrganizationRole::Guest,
    };
    assert!(post(&access, &channel).is_ok());
    channel.kind = ConversationKind::Direct;
    denied(&access, &channel);
    channel.kind = ConversationKind::PublicChannel;
    access.conversation = None;
    denied(&access, &channel);
}

#[test]
fn announcements_require_a_grant_for_this_channel_and_current_participation() {
    let (mut access, mut channel) = fixture(ConversationKind::PublicChannel);
    channel.posting = slook_domain::channel::Posting::Managers;
    assert!(access.can_read(&channel));
    assert!(post(&access, &channel).is_err());
    access.publication_grant = access.conversation;
    assert!(post(&access, &channel).is_ok());
    access.publication_grant.as_mut().unwrap().resource.id = id(18);
    assert!(post(&access, &channel).is_err());
    access.publication_grant = access.conversation;
    access.conversation = None;
    assert!(post(&access, &channel).is_err());
}

#[test]
fn staged_is_invisible_and_archived_or_unjoined_public_is_read_only() {
    let (mut access, mut channel) = fixture(ConversationKind::PublicChannel);
    channel.publication = Publication::Staged;
    denied(&access, &channel);
    channel.publication = Publication::Archived;
    assert!(access.can_read(&channel));
    assert_eq!(post(&access, &channel).err(), Some(PostError::AccessDenied));
    channel.publication = Publication::Published;
    access.conversation = None;
    assert!(access.can_read(&channel));
    assert_eq!(post(&access, &channel).err(), Some(PostError::AccessDenied));
}

#[test]
fn author_comes_from_access_and_reply_preserves_thread_and_text() {
    let (access, channel) = fixture(ConversationKind::PublicChannel);
    let root = post(&access, &channel).unwrap();
    assert!(root.starts_thread());
    assert_eq!(root.author(), access.principal.key);
    assert_eq!(root.thread().conversation, channel.key);
    let text = "  ligne 1\nligne 2 🦀  ";
    let reply = channel
        .post_text(
            &access,
            id(8),
            Destination::Reply(root.thread()),
            text.into(),
        )
        .unwrap();
    assert!(!reply.starts_thread());
    assert_ne!(reply.id(), root.id());
    assert_eq!(reply.thread(), root.thread());
    assert_eq!(reply.text(), text);
}

#[test]
fn cannot_attach_a_reply_to_another_conversation_workspace_or_organization() {
    let (mut access, channel) = fixture(ConversationKind::PrivateChannel);
    let mut wrong_channel = channel.key;
    wrong_channel.id = id(8);
    let mut wrong_workspace = channel.key;
    wrong_workspace.workspace.id = id(8);
    let mut wrong_org = channel.key;
    wrong_org.workspace.org = id(8);
    for conversation in [wrong_channel, wrong_workspace, wrong_org] {
        let destination = Destination::Reply(ThreadKey {
            conversation,
            id: id(7),
        });
        assert_eq!(
            channel
                .post_text(&access, id(6), destination, "test".into())
                .err(),
            Some(PostError::ThreadOutsideConversation)
        );
    }
    access.conversation = None;
    // An unauthorized caller cannot probe thread existence or content validation.
    let destination = Destination::Reply(ThreadKey {
        conversation: wrong_org,
        id: id(7),
    });
    assert_eq!(
        channel
            .post_text(&access, id(6), destination, String::new())
            .err(),
        Some(PostError::AccessDenied)
    );
}

#[test]
fn invalid_plain_text_is_refused() {
    let (access, channel) = fixture(ConversationKind::PublicChannel);
    for (text, expected) in [
        (" \t\n", PostError::EmptyText),
        ("a\0b", PostError::InvalidText),
    ] {
        assert_eq!(
            channel
                .post_text(&access, id(6), Destination::Start(id(7)), text.into())
                .err(),
            Some(expected)
        );
    }
}
