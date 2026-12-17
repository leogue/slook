use super::{Error, Result, Workspace, sync::Alerts};
use slook_domain::channel::{Change, Posting, valid_section};
use uuid::Uuid;

impl Workspace<'_> {
    pub async fn configure(&self, c: Uuid, expected: i64, change: Change<'_>) -> Result<i64> {
        if expected < 1 || !change.valid() {
            return Err(Error::Invalid);
        }
        let mut title = None;
        let mut topic = None;
        let mut description = None;
        let mut posting = None;
        let mut principal = None;
        let mut confirmed = None;
        let op = match change {
            Change::Edit {
                title: name,
                topic: subject,
                description: details,
            } => {
                title = name.map(str::trim);
                topic = subject;
                description = details;
                "edit"
            }
            Change::Posting(mode) => {
                posting = Some(match mode {
                    Posting::Participants => "participants",
                    Posting::Managers => "managers",
                });
                "posting"
            }
            Change::Archive => "archive",
            Change::Restore => "restore",
            Change::MakePrivate => "private",
            Change::PublishHistory(pos) => {
                confirmed = Some(pos);
                "public"
            }
            Change::Promote(id) => {
                principal = Some(Uuid::from(id));
                "promote"
            }
            Change::Demote(id) => {
                principal = Some(Uuid::from(id));
                "demote"
            }
            Change::Transfer(id) => {
                principal = Some(Uuid::from(id));
                "transfer"
            }
            Change::Delete(pos) => {
                confirmed = Some(pos);
                "delete"
            }
        };
        let mut tx = self.transaction().await?;
        let version = sqlx::query_scalar(
            "SELECT slook.configure_channel($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        )
        .bind(self.org())
        .bind(self.id())
        .bind(c)
        .bind(expected)
        .bind(op)
        .bind(title)
        .bind(topic)
        .bind(description)
        .bind(posting)
        .bind(principal)
        .bind(confirmed)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(version)
    }
    pub async fn organize(
        &self,
        c: Uuid,
        favorite: Option<bool>,
        section: Option<&str>,
        alerts: Option<Alerts>,
    ) -> Result<()> {
        if favorite.is_none() && section.is_none() && alerts.is_none()
            || section.is_some_and(|s| !valid_section(s))
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        if let Some(mode) = alerts {
            sqlx::query("SELECT slook.set_alerts($1,$2,$3,$4)")
                .bind(self.org())
                .bind(self.id())
                .bind(c)
                .bind(match mode {
                    Alerts::Relevant => "relevant",
                    Alerts::All => "all",
                })
                .execute(&mut *tx)
                .await?;
        }
        if favorite.is_some() || section.is_some() {
            sqlx::query("SELECT slook.organize($1,$2,$3,$4,$5)")
                .bind(self.org())
                .bind(self.id())
                .bind(c)
                .bind(favorite)
                .bind(section.map(str::trim))
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }
    pub async fn moderate(&self, c: Uuid, m: Uuid, expected: i64) -> Result<i64> {
        let mut tx = self.transaction().await?;
        let version = sqlx::query_scalar("SELECT slook.moderate($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(expected)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(version)
    }
}
