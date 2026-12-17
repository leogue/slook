use super::{Error, Result, Value, Workspace};
use crate::identity::Token;
use uuid::Uuid;

pub enum Action {
    Admin,
    Member,
    Suspend,
    Reactivate,
}
pub enum Report {
    Invitations,
    Suspended,
    Events(Option<i64>),
}
/// Fields left at `None` keep their value; an empty string clears an optional field.
#[derive(Default, Clone, Copy)]
pub struct Fields<'a> {
    pub display_name: Option<&'a str>,
    pub status: Option<&'a str>,
    pub given_name: Option<&'a str>,
    pub family_name: Option<&'a str>,
    pub email: Option<&'a str>,
    pub title: Option<&'a str>,
}

/// A plausible professional address: shape and length only, nothing is sent to it.
pub fn valid_email(address: &str) -> bool {
    let Some((local, domain)) = address.split_once('@') else {
        return false;
    };
    address.len() <= 254
        && !local.is_empty()
        && !address.chars().any(|c| c.is_whitespace() || c.is_control())
        && !domain.contains('@')
        && domain.split('.').count() > 1
        && domain.split('.').all(|part| !part.is_empty())
}

fn trim(value: Option<&str>) -> Option<&str> {
    value.map(str::trim)
}

fn short_text(value: Option<&str>, limit: usize) -> bool {
    value.is_none_or(|s| s.chars().count() <= limit && !s.chars().any(char::is_control))
}

pub enum Profile<'a> {
    Fields(Fields<'a>),
    Avatar(Option<&'a [u8]>),
}

impl Workspace<'_> {
    pub async fn invite(&self, label: &str, guest: bool) -> Result<(Uuid, Token)> {
        let label = label.trim();
        if !slook_domain::channel::valid_title(label) {
            return Err(Error::Invalid);
        }
        let token = Token::generate().map_err(|_| Error::Unavailable)?;
        let principal = Uuid::now_v7();
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.invite($1,$2,$3,$4,$5,$6,$7)")
            .bind(self.org())
            .bind(self.id())
            .bind(principal)
            .bind(Uuid::now_v7())
            .bind(label)
            .bind(guest)
            .bind(token.digest())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok((principal, token))
    }
    pub async fn cancel_invitation(&self, target: Uuid) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.cancel_invitation($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(target)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn team_action(&self, target: Uuid, action: Action) -> Result<()> {
        let op = match action {
            Action::Admin => "admin",
            Action::Member => "member",
            Action::Suspend => "suspend",
            Action::Reactivate => "reactivate",
        };
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.team_action($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(target)
            .bind(op)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn team_list(&self, report: Report) -> Result<Vec<Value>> {
        let (view, cursor) = match report {
            Report::Invitations => ("invitations", None),
            Report::Suspended => ("suspended", None),
            Report::Events(before) => ("events", before),
        };
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_scalar("SELECT * FROM slook.team_list($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(view)
            .bind(cursor)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn profile(&self, update: Profile<'_>) -> Result<()> {
        let (fields, avatar, clear) = match update {
            Profile::Fields(fields) => {
                let fields = Fields {
                    display_name: trim(fields.display_name),
                    status: fields.status,
                    given_name: trim(fields.given_name),
                    family_name: trim(fields.family_name),
                    email: trim(fields.email),
                    title: trim(fields.title),
                };
                let Fields {
                    display_name,
                    status,
                    given_name,
                    family_name,
                    email,
                    title,
                } = fields;
                if [display_name, status, given_name, family_name, email, title]
                    .iter()
                    .all(Option::is_none)
                    || display_name.is_some_and(|s| !slook_domain::channel::valid_title(s))
                    || !short_text(status, 120)
                    || !short_text(given_name, 100)
                    || !short_text(family_name, 100)
                    || !short_text(title, 100)
                    || email.is_some_and(|s| !s.is_empty() && !valid_email(s))
                {
                    return Err(Error::Invalid);
                }
                (fields, None, false)
            }
            Profile::Avatar(pixels) => {
                if pixels.is_some_and(|data| data.len() != 64 * 64 * 4) {
                    return Err(Error::Invalid);
                }
                (Fields::default(), pixels, pixels.is_none())
            }
        };
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.profile($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)")
            .bind(self.org())
            .bind(self.id())
            .bind(fields.display_name)
            .bind(fields.status)
            .bind(avatar)
            .bind(clear)
            .bind(fields.given_name)
            .bind(fields.family_name)
            .bind(fields.email)
            .bind(fields.title)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn avatar(&self, target: Uuid) -> Result<Vec<u8>> {
        let mut tx = self.transaction().await?;
        let data = sqlx::query_scalar("SELECT slook.avatar($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(target)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(data)
    }
}
