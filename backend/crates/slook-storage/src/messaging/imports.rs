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
    pub async fn publish_slack(&self, batch: Uuid, team: &str, expected: &str) -> Result<Value> {
        if team.len() > 64
            || !team.bytes().all(|b| b.is_ascii_alphanumeric())
            || expected.len() != 64
            || !expected.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let run = |ids: Option<Vec<Uuid>>| {
            sqlx::query_scalar::<_, Value>("SELECT slook.publish_slack($1,$2,$3,$4,$5,$6)")
                .bind(self.org())
                .bind(self.id())
                .bind(batch)
                .bind(team)
                .bind(expected)
                .bind(ids)
        };
        let mut result = run(None).fetch_one(&mut *tx).await?;
        if let Some(count) = result.get("required") {
            let count = count
                .as_u64()
                .filter(|n| (1..=40_000).contains(n))
                .ok_or(Error::Invalid)?;
            let ids = (0..count).map(|_| Uuid::now_v7()).collect();
            result = run(Some(ids)).fetch_one(&mut *tx).await?;
        }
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
