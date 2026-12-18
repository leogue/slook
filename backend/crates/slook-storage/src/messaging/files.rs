use super::{Error, Result, Workspace};
use uuid::Uuid;

/// A PDF the reader can see: its kept first page, if any, and what is needed to fetch
/// and check the original for any other page.
pub struct Preview {
    pub stored: Option<Vec<u8>>,
    pub size: i32,
    pub digest: Vec<u8>,
}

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
        name: &str,
        media_type: &str,
    ) -> Result<Reservation> {
        if !name.is_empty() && slook_domain::file::display_name(name) != Some(name)
            || !slook_domain::file::MEDIA_TYPES.contains(&media_type)
        {
            return Err(Error::Invalid);
        }
        let proposed = Uuid::now_v7();
        let mut tx = self.transaction().await?;
        let id: Uuid =
            sqlx::query_scalar("SELECT slook.change_file($1,$2,$3,$4,$5,'reserve',$6,$7,$8,$9)")
                .bind(self.org())
                .bind(self.id())
                .bind(c)
                .bind(m)
                .bind(proposed)
                .bind(n)
                .bind(digest)
                .bind(name)
                .bind(media_type)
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
        sqlx::query("SELECT slook.change_file($1,$2,$3,$4,$5,$6,NULL,NULL,NULL,NULL)")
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
    /// Name given to a ready file, empty when it has none. Same visibility as the file.
    pub async fn file_name(&self, c: Uuid, m: Uuid, id: Uuid) -> Result<String> {
        let mut tx = self.transaction().await?;
        let name = sqlx::query_scalar("SELECT f.name FROM slook.file_object f JOIN slook.conversation ch ON (ch.org_id,ch.id)=(f.org_id,f.conversation_id)
            WHERE f.org_id=$1 AND ch.workspace_id=$2 AND f.conversation_id=$3 AND f.message_id=$4 AND f.id=$5 AND f.state='ready'")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(id).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(name)
    }
    /// The stored preview of a PDF, or what is needed to render it: `Ok(None)` for a file
    /// that has no preview to offer. Same visibility as the file itself.
    pub async fn file_preview(&self, c: Uuid, m: Uuid, id: Uuid) -> Result<Option<Preview>> {
        let mut tx = self.transaction().await?;
        let row: (String, Option<Vec<u8>>, i32, Vec<u8>) = sqlx::query_as("SELECT f.media_type,f.preview,f.size_bytes,f.digest
            FROM slook.file_object f JOIN slook.conversation ch ON (ch.org_id,ch.id)=(f.org_id,f.conversation_id)
            WHERE f.org_id=$1 AND ch.workspace_id=$2 AND f.conversation_id=$3 AND f.message_id=$4 AND f.id=$5 AND f.state='ready'")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(id).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        let (kind, stored, size, digest) = row;
        Ok((kind == "application/pdf").then_some(Preview {
            stored,
            size,
            digest,
        }))
    }
    /// Keeps a rendered first page. The first one wins; later ones are ignored.
    pub async fn keep_preview(&self, c: Uuid, m: Uuid, id: Uuid, png: &[u8]) -> Result<()> {
        if png.len() > 1 << 20 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.keep_preview($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(id)
            .bind(png)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn collect_files(&self, ack: Option<Uuid>) -> Result<Vec<Uuid>> {
        Ok(self
            .collect_objects(ack)
            .await?
            .into_iter()
            .map(|(id, _)| id)
            .collect())
    }
    /// Expired files, each with its multipart upload if one may still be open in S3.
    /// `ack` forgets a file once its object is deleted and its upload aborted.
    pub async fn collect_objects(&self, ack: Option<Uuid>) -> Result<Vec<(Uuid, Option<String>)>> {
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_as("SELECT * FROM slook.collect_files($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(ack)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }
    /// Reserves a place for a file sent in parts: its content is only known at the end.
    pub async fn reserve_upload(&self, c: Uuid, m: Uuid, n: i32, name: &str) -> Result<Uuid> {
        if !name.is_empty() && slook_domain::file::display_name(name) != Some(name) {
            return Err(Error::Invalid);
        }
        let proposed = Uuid::now_v7();
        let mut tx = self.transaction().await?;
        let id: Uuid = sqlx::query_scalar(
            "SELECT slook.change_file($1,$2,$3,$4,$5,'reserve',$6,NULL,$7,NULL)",
        )
        .bind(self.org())
        .bind(self.id())
        .bind(c)
        .bind(m)
        .bind(proposed)
        .bind(n)
        .bind(name)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(id)
    }
    /// Checks that a multipart upload of one's own message is still open and keeps it so.
    /// `upload` records S3's identifier the first time. Returns it, with the announced size.
    pub async fn file_upload(
        &self,
        c: Uuid,
        m: Uuid,
        id: Uuid,
        upload: Option<&str>,
    ) -> Result<(String, i32)> {
        let mut tx = self.transaction().await?;
        let row = sqlx::query_as("SELECT * FROM slook.file_upload($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(id)
            .bind(upload)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(row)
    }
    /// Publishes a file sent in parts once its content is checked. When the message already
    /// has the same content, returns that file instead and releases this copy.
    pub async fn complete_upload(
        &self,
        c: Uuid,
        m: Uuid,
        id: Uuid,
        digest: &[u8],
        media_type: &str,
    ) -> Result<Uuid> {
        if digest.len() != 32 || !slook_domain::file::MEDIA_TYPES.contains(&media_type) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let kept: Uuid =
            sqlx::query_scalar("SELECT slook.change_file($1,$2,$3,$4,$5,'commit',NULL,$6,NULL,$7)")
                .bind(self.org())
                .bind(self.id())
                .bind(c)
                .bind(m)
                .bind(id)
                .bind(digest)
                .bind(media_type)
                .fetch_one(&mut *tx)
                .await?;
        tx.commit().await?;
        Ok(kept)
    }
}
