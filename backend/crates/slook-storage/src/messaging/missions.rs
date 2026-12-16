use super::{Error, Result, Value, Workspace};
use slook_domain::mission::{EvidenceAction, Objective};
use uuid::Uuid;

impl Workspace<'_> {
    pub async fn enable_evidence(&self, channel: Uuid) -> Result<Uuid> {
        let mut tx = self.transaction().await?;
        let agent = Uuid::now_v7();
        sqlx::query("SELECT slook.enable_evidence($1,$2,$3,$4)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(agent)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(agent)
    }
    pub async fn queue_evidence(&self, channel: Uuid, agent: Uuid, question: &str) -> Result<Uuid> {
        let objective = Objective::new(question).ok_or(Error::Invalid)?;
        let mut tx = self.transaction().await?;
        let mission = Uuid::now_v7();
        sqlx::query("SELECT slook.queue_evidence($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(agent)
            .bind(mission)
            .bind(objective.text())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(mission)
    }
    pub async fn evidence(
        &self,
        channel: Uuid,
        mission: Uuid,
        action: EvidenceAction,
    ) -> Result<Value> {
        let action = match action {
            EvidenceAction::Inspect => "inspect",
            EvidenceAction::Run => "run",
            EvidenceAction::Cancel => "cancel",
        };
        let mut tx = self.transaction().await?;
        let result = sqlx::query_scalar("SELECT slook.evidence_step($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(mission)
            .bind(action)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result)
    }
}
