//! Offline Slack readers. No network, credentials or database access.
mod inspect;
mod source;
mod stage;

pub use inspect::{Report, inspect};
pub use source::Error;
pub use stage::prepare;
