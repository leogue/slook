//! Mutations on a channel, never on a direct audience. Visibility expansion and
//! deletion require the exact conversation position the owner has reviewed.
use crate::ids::PrincipalId;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Posting {
    Participants,
    Managers,
}
pub enum Change<'a> {
    Edit {
        title: Option<&'a str>,
        topic: Option<&'a str>,
        description: Option<&'a str>,
    },
    Posting(Posting),
    Archive,
    Restore,
    MakePrivate,
    PublishHistory(i64),
    Promote(PrincipalId),
    Demote(PrincipalId),
    Transfer(PrincipalId),
    Delete(i64),
}

fn label(s: &str, limit: usize) -> bool {
    s.chars().count() <= limit && !s.chars().any(char::is_control)
}
pub fn valid_title(s: &str) -> bool {
    !s.trim().is_empty() && label(s, 100)
}
pub fn valid_section(s: &str) -> bool {
    label(s, 60)
}
impl Change<'_> {
    pub fn valid(&self) -> bool {
        match self {
            Self::Edit {
                title,
                topic,
                description,
            } => {
                (title.is_some() || topic.is_some() || description.is_some())
                    && title.is_none_or(valid_title)
                    && topic.is_none_or(|s| label(s, 250))
                    && description.is_none_or(|s| {
                        s.chars().count() <= 2000 && !s.chars().any(|c| c.is_control() && c != '\n')
                    })
            }
            Self::PublishHistory(pos) | Self::Delete(pos) => *pos >= 0,
            _ => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_require_explicit_values_and_bounded_text() {
        assert!(
            !Change::Edit {
                title: None,
                topic: None,
                description: None
            }
            .valid()
        );
        assert!(
            Change::Edit {
                title: None,
                topic: Some(""),
                description: Some("one\ntwo")
            }
            .valid()
        );
        assert!(!valid_title("  "));
        assert!(!valid_title("a\nb"));
        assert!(valid_title(&"é".repeat(100)));
        assert!(!valid_section(&"é".repeat(61)));
        assert!(!Change::PublishHistory(-1).valid());
        assert!(Change::Delete(0).valid());
    }
}
