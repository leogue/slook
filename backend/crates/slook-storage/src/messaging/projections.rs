use super::{Error, Result, Workspace};
use uuid::Uuid;

pub(super) fn valid(model: &str, v: &[f32]) -> bool {
    model.strip_prefix("clipstral-").is_some_and(|id| {
        id.len() == 40
            && id
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    }) && v.len() == 1024
        && (v.iter().map(|x| x * x).sum::<f32>() - 1.0).abs() < 0.001
}
impl Workspace<'_> {
    pub async fn similar(
        &self,
        channel: Uuid,
        message: Uuid,
        file: Uuid,
    ) -> Result<Vec<serde_json::Value>> {
        let mut tx = self.transaction().await?;
        let page = sqlx::query_scalar::<_, sqlx::types::Json<Vec<serde_json::Value>>>(
            include_str!("similar.sql"),
        )
        .bind(self.org())
        .bind(self.id())
        .bind(channel)
        .bind(message)
        .bind(file)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(page.0)
    }
    pub async fn projection_source(&self, c: Uuid, m: Uuid) -> Result<(i64, String, i64)> {
        let mut tx = self.transaction().await?;
        let source=sqlx::query_as("SELECT m.version,m.body,m.projection_epoch FROM slook.message m JOIN slook.conversation ch ON (ch.org_id,ch.id)=(m.org_id,m.conversation_id)
            JOIN slook.participant p ON (p.org_id,p.conversation_id,p.principal_id)=(m.org_id,m.conversation_id,m.author_id)
            JOIN slook.principal u ON (u.org_id,u.id)=(p.org_id,p.principal_id)
            WHERE m.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND m.id=$4 AND u.account_id=$5 AND m.body IS NOT NULL
            AND NOT ch.archived AND ch.kind IN ('public_channel','private_channel')")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(Uuid::from(self.account)).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(source)
    }
    pub async fn project(
        &self,
        c: Uuid,
        m: Uuid,
        (version, epoch): (i64, i64),
        file: Option<Uuid>,
        features: Option<(&str, &[f32])>,
    ) -> Result<()> {
        if features.is_some_and(|(model, v)| !valid(model, v)) {
            return Err(Error::Invalid);
        }
        let (generation, vector) = features.unzip();
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.project_message($1,$2,$3,$4,$5,$6,$7,$8,$9)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(version)
            .bind(file)
            .bind(generation)
            .bind(vector)
            .bind(epoch)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
