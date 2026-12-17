use super::{Error, Result, Workspace};
use uuid::Uuid;

pub enum Reservation {
    Existing(Uuid),
    Pending(Uuid),
}
impl Workspace<'_> {
    pub async fn reserve_file(
        &self,
        c: Uuid,
        m: Uuid,
        n: i32,
        digest: &[u8],
    ) -> Result<Reservation> {
        let proposed = Uuid::now_v7();
        let mut tx = self.transaction().await?;
        let id: Uuid =
            sqlx::query_scalar("SELECT slook.change_file($1,$2,$3,$4,$5,'reserve',$6,$7)")
                .bind(self.org())
                .bind(self.id())
                .bind(c)
                .bind(m)
                .bind(proposed)
                .bind(n)
                .bind(digest)
                .fetch_one(&mut *tx)
                .await?;
        tx.commit().await?;
        Ok(if id == proposed {
            Reservation::Pending(id)
        } else {
            Reservation::Existing(id)
        })
    }
    pub async fn abandon_file(&self, c: Uuid, m: Uuid, id: Uuid) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.abandon_file($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn finish_file(&self, c: Uuid, m: Uuid, id: Uuid, remove: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.change_file($1,$2,$3,$4,$5,$6,NULL,NULL)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(id)
            .bind(if remove { "delete" } else { "commit" })
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn file_metadata(&self, c: Uuid, m: Uuid, id: Uuid) -> Result<(i32, Vec<u8>)> {
        let mut tx = self.transaction().await?;
        let row=sqlx::query_as("SELECT f.size_bytes,f.digest FROM slook.file_object f JOIN slook.conversation ch ON (ch.org_id,ch.id)=(f.org_id,f.conversation_id)
            WHERE f.org_id=$1 AND ch.workspace_id=$2 AND f.conversation_id=$3 AND f.message_id=$4 AND f.id=$5 AND f.state='ready'")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(id).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(row)
    }
    pub async fn collect_files(&self, ack: Option<Uuid>) -> Result<Vec<Uuid>> {
        let mut tx = self.transaction().await?;
        let ids = sqlx::query_scalar("SELECT * FROM slook.collect_files($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(ack)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(ids)
    }
}
