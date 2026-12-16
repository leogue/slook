//! Live human posts only. Historical ingestion is a separate use case, not an
//! authorization flag on this operation.
use crate::{
    access::{Conversation, HumanAccess},
    ids::{MessageId, PrincipalKey, ThreadId, ThreadKey},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Destination {
    /// A fresh ID allocated by the application, not supplied by the client.
    Start(ThreadId),
    /// The persisted thread key loaded by the application.
    Reply(ThreadKey),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PostError {
    AccessDenied,
    ThreadOutsideConversation,
    EmptyText,
    InvalidText,
}

/// Validated intent, not a persisted message or a reusable authorization token.
/// No Debug implementation: message bodies must not leak into traces.
pub struct NewPost {
    id: MessageId,
    author: PrincipalKey,
    thread: ThreadKey,
    starts_thread: bool,
    text: String,
}

impl Conversation {
    pub fn post_text(
        &self,
        access: &HumanAccess,
        id: MessageId,
        destination: Destination,
        text: String,
    ) -> Result<NewPost, PostError> {
        let author = access.author_for(self).ok_or(PostError::AccessDenied)?;
        let thread = match destination {
            Destination::Start(id) => ThreadKey {
                conversation: self.key,
                id,
            },
            Destination::Reply(key) if key.conversation == self.key => key,
            Destination::Reply(_) => return Err(PostError::ThreadOutsideConversation),
        };
        if text.trim().is_empty() {
            return Err(PostError::EmptyText);
        }
        if text.contains('\0') {
            return Err(PostError::InvalidText);
        }
        Ok(NewPost {
            id,
            author,
            thread,
            starts_thread: matches!(destination, Destination::Start(_)),
            text,
        })
    }
}

impl NewPost {
    pub fn id(&self) -> MessageId {
        self.id
    }
    pub fn author(&self) -> PrincipalKey {
        self.author
    }
    pub fn thread(&self) -> ThreadKey {
        self.thread
    }
    pub fn starts_thread(&self) -> bool {
        self.starts_thread
    }
    pub fn text(&self) -> &str {
        &self.text
    }
}
