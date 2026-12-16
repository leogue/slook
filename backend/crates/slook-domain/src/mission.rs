//! The local agent can only retrieve evidence for a private answer.
//! No publication, network, free-form tools or delegated writes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EvidenceAction {
    Inspect,
    Run,
    Cancel,
}

pub struct Objective<'a>(&'a str);
impl<'a> Objective<'a> {
    pub fn new(value: &'a str) -> Option<Self> {
        let text = value.trim();
        (!text.is_empty() && text.len() <= 256 && !text.chars().any(char::is_control))
            .then_some(Self(text))
    }
    pub fn text(&self) -> &str {
        self.0
    }
}
