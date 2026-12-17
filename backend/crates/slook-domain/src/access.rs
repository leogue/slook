//! Authorization projections, not account records. Only the authenticated account
//! comes from the session. Rebuild the other facts for every operation.
use crate::ids::{AccountId, ConversationKey, OrganizationId, PrincipalKey, WorkspaceKey};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OrganizationRole {
    Owner,
    Admin,
    Member,
    Guest,
}

/// Inactive projections deliberately carry no usable login binding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrincipalState {
    Historical,
    Pending,
    Suspended,
    Human {
        account: AccountId,
        role: OrganizationRole,
    },
    Agent {
        owner: PrincipalKey,
    },
    Service {
        owner: PrincipalKey,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Principal {
    pub key: PrincipalKey,
    pub state: PrincipalState,
}

/// A current relationship. An absent or revoked relationship is represented by None.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Membership<Resource> {
    pub principal: PrincipalKey,
    pub resource: Resource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConversationKind {
    PublicChannel,
    PrivateChannel,
    Direct,
    GroupDirect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Publication {
    Staged,
    Published,
    Archived,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Conversation {
    pub key: ConversationKey,
    pub kind: ConversationKind,
    pub publication: Publication,
    pub posting: crate::channel::Posting,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OrganizationState {
    Active,
    Suspended,
}

/// The selected tenant and its state must be verified by the application.
/// A workspace membership is mandatory even for an organization owner.
pub struct HumanAccess {
    pub account: AccountId,
    pub organization: OrganizationId,
    pub organization_state: OrganizationState,
    pub principal: Principal,
    pub workspace: Option<Membership<WorkspaceKey>>,
    pub conversation: Option<Membership<ConversationKey>>,
    /// Owner, manager or group publisher. This does not authorize administration.
    pub publication_grant: Option<Membership<ConversationKey>>,
}

impl HumanAccess {
    fn belongs_to(&self, workspace: WorkspaceKey) -> bool {
        let actor = self.principal.key;
        self.organization_state == OrganizationState::Active
            && actor.org == self.organization
            && workspace.org == self.organization
            && matches!(self.principal.state, PrincipalState::Human {account, ..} if account == self.account)
            && self.workspace
                == Some(Membership {
                    principal: actor,
                    resource: workspace,
                })
    }

    fn participates_in(&self, conversation: ConversationKey) -> bool {
        self.conversation
            == Some(Membership {
                principal: self.principal.key,
                resource: conversation,
            })
    }

    #[must_use]
    pub fn can_read(&self, conversation: &Conversation) -> bool {
        conversation.publication != Publication::Staged
            && self.belongs_to(conversation.key.workspace)
            && if matches!(
                self.principal.state,
                PrincipalState::Human {
                    role: OrganizationRole::Guest,
                    ..
                }
            ) {
                matches!(
                    conversation.kind,
                    ConversationKind::PublicChannel | ConversationKind::PrivateChannel
                ) && self.participates_in(conversation.key)
            } else {
                conversation.kind == ConversationKind::PublicChannel
                    || self.participates_in(conversation.key)
            }
    }

    /// Only the domain posting operation can derive the author of a live message.
    pub(crate) fn author_for(&self, conversation: &Conversation) -> Option<PrincipalKey> {
        (conversation.publication == Publication::Published
            && self.can_read(conversation)
            && self.participates_in(conversation.key)
            && (conversation.posting == crate::channel::Posting::Participants
                || self.publication_grant == self.conversation))
            .then_some(self.principal.key)
    }
}
