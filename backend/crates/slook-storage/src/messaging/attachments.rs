use super::{Error, Result, Workspace};
use uuid::Uuid;

impl Workspace<'_> {
    pub async fn attach(&self, channel: Uuid, message: Uuid, bytes: &[u8]) -> Result<Uuid> {
        if !(1..=65536).contains(&bytes.len())
            || std::str::from_utf8(bytes)
                .map_err(|_| Error::Invalid)?
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
        {
            return Err(Error::Invalid);
        }
        self.change_document(channel, message, Uuid::now_v7(), Some(bytes))
            .await
    }
    pub async fn detach(&self, channel: Uuid, message: Uuid, id: Uuid) -> Result<()> {
        self.change_document(channel, message, id, None)
            .await
            .map(|_| ())
    }
    async fn change_document(
        &self,
        channel: Uuid,
        message: Uuid,
        id: Uuid,
        bytes: Option<&[u8]>,
    ) -> Result<Uuid> {
        let mut tx = self.transaction().await?;
        let document = sqlx::query_scalar("SELECT slook.attach($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(message)
            .bind(id)
            .bind(bytes)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(document)
    }
    pub async fn download(&self, channel: Uuid, message: Uuid, id: Uuid) -> Result<Vec<u8>> {
        let mut tx = self.transaction().await?;
        let data=sqlx::query_scalar("SELECT a.content FROM slook.attachment a JOIN slook.conversation c ON (c.org_id,c.id)=(a.org_id,a.conversation_id)
            WHERE a.org_id=$1 AND c.workspace_id=$2 AND a.conversation_id=$3 AND a.message_id=$4 AND a.id=$5")
            .bind(self.org()).bind(self.id()).bind(channel).bind(message).bind(id).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(data)
    }
}
