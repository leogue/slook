use super::{Error, Result, Value, Workspace};
use sha2::{Digest, Sha256};
use uuid::Uuid;

impl Workspace<'_> {
    /// Reject unauthorized uploads before parsing; the write repeats this guard.
    pub async fn check_import_owner(&self) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.import_owner($1,$2)")
            .bind(self.org())
            .bind(self.id())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn stage_slack(&self, team: &str, plan: &Value) -> Result<Value> {
        let bytes = serde_json::to_vec(plan).map_err(|_| Error::Invalid)?;
        let mut hash = Sha256::new();
        hash.update(b"slook-slack-v1\0");
        hash.update(team.as_bytes());
        hash.update([0]);
        hash.update(bytes);
        let mut tx = self.transaction().await?;
        let result = sqlx::query_scalar("SELECT slook.slack_batch($1,$2,$3,$4,$5,$6,false)")
            .bind(self.org())
            .bind(self.id())
            .bind(Uuid::now_v7())
            .bind(team)
            .bind(hash.finalize().to_vec())
            .bind(plan)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result)
    }
    pub async fn slack_batch(&self, batch: Uuid, discard: bool) -> Result<Value> {
        let mut tx = self.transaction().await?;
        let result = sqlx::query_scalar("SELECT slook.slack_batch($1,$2,$3,NULL,NULL,NULL,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(batch)
            .bind(discard)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result)
    }
}
