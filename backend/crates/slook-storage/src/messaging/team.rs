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
pub enum Profile<'a> {
    Fields {
        display_name: Option<&'a str>,
        status: Option<&'a str>,
    },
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
        let (name, status, avatar, clear) = match update {
            Profile::Fields {
                display_name,
                status,
            } => {
                let name = display_name.map(str::trim);
                if (name.is_none() && status.is_none())
                    || name.is_some_and(|s| !slook_domain::channel::valid_title(s))
                    || status
                        .is_some_and(|s| s.chars().count() > 120 || s.chars().any(char::is_control))
                {
                    return Err(Error::Invalid);
                }
                (name, status, None, false)
            }
            Profile::Avatar(pixels) => {
                if pixels.is_some_and(|data| data.len() != 64 * 64 * 4) {
                    return Err(Error::Invalid);
                }
                (None, None, pixels, pixels.is_none())
            }
        };
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.profile($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(name)
            .bind(status)
            .bind(avatar)
            .bind(clear)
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
