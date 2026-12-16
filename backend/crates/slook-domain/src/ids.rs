//! Local IDs are not globally sufficient authority or scope. Storage adapters
//! generate UUIDv7 values; Slack timestamps and other source IDs stay outside.
use uuid::{Uuid, Variant, Version};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InvalidId;

macro_rules! ids {
    ($($name:ident),+ $(,)?) => {$(
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        pub struct $name(Uuid);

        impl TryFrom<Uuid> for $name {
            type Error = InvalidId;

            fn try_from(value: Uuid) -> Result<Self, InvalidId> {
                if value.get_variant() != Variant::RFC4122 || value.get_version() != Some(Version::SortRand) {
                    return Err(InvalidId);
                }
                Ok(Self(value))
            }
        }

        impl From<$name> for Uuid {
            fn from(id: $name) -> Self { id.0 }
        }
    )+};
}

ids!(
    AccountId,
    OrganizationId,
    PrincipalId,
    WorkspaceId,
    ConversationId,
    ThreadId,
    MessageId
);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct PrincipalKey {
    pub org: OrganizationId,
    pub id: PrincipalId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct WorkspaceKey {
    pub org: OrganizationId,
    pub id: WorkspaceId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ConversationKey {
    pub workspace: WorkspaceKey,
    pub id: ConversationId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ThreadKey {
    pub conversation: ConversationKey,
    pub id: ThreadId,
}
