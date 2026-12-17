use super::{Error, Result, Value, Workspace};
use uuid::Uuid;

impl Workspace<'_> {
    pub async fn create_workspace(&self, name: &str) -> Result<Uuid> {
        let title = name.trim();
        if title.is_empty() || title.chars().count() > 100 || title.chars().any(char::is_control) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let destination = Uuid::now_v7();
        sqlx::query("SELECT slook.create_workspace($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(destination)
            .bind(title)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(destination)
    }
    pub async fn share_workspace(&self, destination: Uuid, target: Uuid) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.share_workspace($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(destination)
            .bind(target)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn participants(&self, channel: Uuid) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_scalar("SELECT * FROM slook.channel_directory($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn leave(&self, channel: Uuid) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.leave_channel($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn members(&self) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_scalar("SELECT * FROM slook.members($1,$2)")
            .bind(self.org())
            .bind(self.id())
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn direct(&self, others: &[Uuid]) -> Result<Uuid> {
        if !(1..=9).contains(&others.len()) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let id = sqlx::query_scalar("SELECT slook.start_direct($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(Uuid::now_v7())
            .bind(others)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(id)
    }

    pub async fn channel_member(&self, channel: Uuid, principal: Uuid, adding: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.channel_member($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(principal)
            .bind(adding)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn approve(&self, principal: Uuid, confirmed_account: Uuid) -> Result<()> {
        self.manage(principal, Some(confirmed_account)).await
    }
    pub async fn revoke(&self, principal: Uuid) -> Result<()> {
        self.manage(principal, None).await
    }
    async fn manage(&self, principal: Uuid, verified: Option<Uuid>) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.manage_member($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(principal)
            .bind(verified)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
