use super::{Digest, Error, Result, Sha256, Value, Workspace};
use uuid::Uuid;

#[derive(Clone, Copy)]
pub struct Reference {
    pub message: Uuid,
    pub version: i64,
    pub forward: bool,
}
impl Reference {
    pub(super) fn kind(self) -> &'static str {
        if self.forward { "forward" } else { "quote" }
    }
}
#[derive(Default)]
pub struct Extras {
    pub reference: Option<Reference>,
    pub mentions: Vec<Uuid>,
    pub mention_channel: bool,
    pub mention_group_id: Option<Uuid>,
}
impl Extras {
    pub(super) fn fingerprint(&mut self, hash: &mut Sha256) -> Result<()> {
        if self.mentions.len() > 20 || self.reference.is_some_and(|r| r.version < 1) {
            return Err(Error::Invalid);
        }
        if let Some(group) = self.mention_group_id {
            if self.mention_channel || !self.mentions.is_empty() {
                return Err(Error::Invalid);
            }
            hash.update([3]);
            hash.update(group.as_bytes());
        }
        self.mentions.sort_unstable();
        if self.mentions.windows(2).any(|p| p[0] == p[1]) {
            return Err(Error::Invalid);
        }
        // Legacy receipts start with 0 or 1. Keep their fingerprints unchanged.
        if self.reference.is_some() || !self.mentions.is_empty() || self.mention_channel {
            hash.update([2, u8::from(self.mention_channel), self.mentions.len() as u8]);
            for id in &self.mentions {
                hash.update(id.as_bytes());
            }
            if let Some(r) = self.reference {
                hash.update([if r.forward { 2 } else { 1 }]);
                hash.update(r.message.as_bytes());
                hash.update(r.version.to_be_bytes());
            } else {
                hash.update([0]);
            }
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn digest(mut extras: Extras) -> Result<Vec<u8>> {
        let mut hash = Sha256::new();
        extras.fingerprint(&mut hash)?;
        hash.update([0]);
        hash.update(b"message");
        Ok(hash.finalize().to_vec())
    }

    #[test]
    fn enriched_receipts_are_canonical_and_distinguish_intent() {
        let a = Uuid::from_u128(1);
        let b = Uuid::from_u128(2);
        let mentions = |ids| Extras {
            mentions: ids,
            ..Extras::default()
        };
        assert_eq!(digest(mentions(vec![a, b])), digest(mentions(vec![b, a])));
        assert_eq!(digest(mentions(vec![a, a])), Err(Error::Invalid));
        assert_eq!(
            digest(mentions((1..=21).map(Uuid::from_u128).collect())),
            Err(Error::Invalid)
        );
        let old = digest(Extras::default()).unwrap();
        assert_eq!(old, Sha256::digest(b"\x00message").to_vec());
        assert_ne!(
            old,
            digest(Extras {
                mention_channel: true,
                ..Extras::default()
            })
            .unwrap()
        );
        let reference = |forward, version| Extras {
            reference: Some(Reference {
                message: a,
                version,
                forward,
            }),
            ..Extras::default()
        };
        assert_eq!(digest(reference(false, 0)), Err(Error::Invalid));
        assert_ne!(digest(reference(false, 1)), digest(reference(true, 1)));
        assert_ne!(digest(reference(true, 1)), digest(reference(true, 2)));
    }
}

#[derive(Clone, Copy)]
pub enum Mark {
    Pin,
    Save,
}
impl Workspace<'_> {
    pub async fn message(&self, c: Uuid, m: Uuid) -> Result<Value> {
        let mut tx = self.transaction().await?;
        let row=sqlx::query_scalar("SELECT jsonb_build_object('id',m.id,'channel_id',m.conversation_id,'thread_id',m.thread_id,'author_id',m.author_id,
            'text',m.body,'version',m.version,'seq',m.seq,'created_at',m.created_at,'reactions',slook.reactions(m.org_id,m.conversation_id,m.id),
            'attachment',slook.document(m.org_id,m.conversation_id,m.id),'file',slook.file_info(m.org_id,m.conversation_id,m.id))
            || slook.message_tools(m.org_id,m.conversation_id,m.id)
            FROM slook.message m JOIN slook.conversation ch ON (ch.org_id,ch.id)=(m.org_id,m.conversation_id)
            WHERE m.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND m.id=$4 AND m.body IS NOT NULL")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(row)
    }
    pub async fn reactors(
        &self,
        c: Uuid,
        m: Uuid,
        emoji: &str,
        after: Option<Uuid>,
    ) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('principal_id',r.principal_id,'self',EXISTS(SELECT FROM slook.principal p WHERE p.org_id=r.org_id AND p.id=r.principal_id AND p.account_id=$7))
            FROM slook.reaction r JOIN slook.conversation ch ON (ch.org_id,ch.id)=(r.org_id,r.conversation_id)
            JOIN slook.message m ON (m.org_id,m.id)=(r.org_id,r.message_id)
            WHERE r.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND r.message_id=$4 AND r.emoji=$5 AND m.body IS NOT NULL
            AND ($6::uuid IS NULL OR r.principal_id>$6) ORDER BY r.principal_id LIMIT 100")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(emoji).bind(after).bind(Uuid::from(self.account)).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn edits(&self, c: Uuid, m: Uuid, before: Option<i64>) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('version',h.version,'text',h.body,'replaced_at',h.replaced_at)
            FROM slook.edit_history h JOIN slook.conversation ch ON (ch.org_id,ch.id)=(h.org_id,h.conversation_id)
            WHERE h.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND h.message_id=$4 AND ($5::bigint IS NULL OR h.version<$5)
            ORDER BY h.version DESC LIMIT 25")
            .bind(self.org()).bind(self.id()).bind(c).bind(m).bind(before).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn mark(&self, c: Uuid, m: Uuid, mark: Mark, enabled: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.mark_message($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(m)
            .bind(matches!(mark, Mark::Pin))
            .bind(enabled)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn marks(&self, pins: Option<Uuid>, before: Option<Uuid>) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("WITH marked AS (
            SELECT org_id,conversation_id,message_id FROM slook.pin WHERE org_id=$1 AND conversation_id=$3
            UNION ALL SELECT org_id,conversation_id,message_id FROM slook.bookmark WHERE org_id=$1 AND $3::uuid IS NULL)
            SELECT jsonb_build_object('id',m.id,'channel_id',m.conversation_id,'thread_id',m.thread_id,'text',m.body,'version',m.version,'author_id',m.author_id)
            FROM marked x JOIN slook.conversation ch ON (ch.org_id,ch.id)=(x.org_id,x.conversation_id)
            JOIN slook.message m ON (m.org_id,m.conversation_id,m.id)=(x.org_id,x.conversation_id,x.message_id)
            WHERE ch.workspace_id=$2 AND m.body IS NOT NULL AND ($4::uuid IS NULL OR m.id<$4) ORDER BY m.id DESC LIMIT 50")
            .bind(self.org()).bind(self.id()).bind(pins).bind(before).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn thread(&self, c: Uuid, t: Uuid) -> Result<Value> {
        let mut tx = self.transaction().await?;
        let row=sqlx::query_scalar("WITH messages AS MATERIALIZED (
            SELECT m.id,m.seq,m.body IS NOT NULL AS live,m.author_id,m.created_at FROM slook.message m JOIN slook.conversation ch ON (ch.org_id,ch.id)=(m.org_id,m.conversation_id)
            WHERE m.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND m.thread_id=$4)
            SELECT jsonb_build_object('thread_id',$4::uuid,'root_id',root.id,'root_deleted',NOT root.live,
                'reply_count',(SELECT count(*) FROM messages WHERE live AND seq>root.seq),
                'last_reply_at',(SELECT created_at FROM messages WHERE live AND seq>root.seq ORDER BY seq DESC LIMIT 1),
                'following',coalesce((SELECT following FROM slook.thread_watch WHERE org_id=$1 AND conversation_id=$3 AND thread_id=$4),false),
                'unread_replies',(SELECT count(*) FROM messages m JOIN slook.participant p ON p.org_id=$1 AND p.conversation_id=$3
                    WHERE m.live AND m.seq>root.seq AND m.seq>p.read_seq AND m.author_id<>p.principal_id))
            FROM (SELECT * FROM messages ORDER BY seq LIMIT 1) root")
            .bind(self.org()).bind(self.id()).bind(c).bind(t).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(row)
    }
    pub async fn watch(&self, c: Uuid, t: Uuid, enabled: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.watch($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(t)
            .bind(enabled)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn following(&self, before: Option<Uuid>) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('channel_id',f.conversation_id,'thread_id',f.thread_id,'message_id',last.id,'text',last.body,'author_id',last.author_id)
            FROM slook.thread_watch f JOIN slook.conversation ch ON (ch.org_id,ch.id)=(f.org_id,f.conversation_id)
            CROSS JOIN LATERAL (SELECT m.id,m.body,m.author_id FROM slook.message m WHERE (m.org_id,m.conversation_id,m.thread_id)=(f.org_id,f.conversation_id,f.thread_id)
                AND m.body IS NOT NULL ORDER BY seq DESC LIMIT 1) last
            WHERE f.org_id=$1 AND ch.workspace_id=$2 AND f.following AND ($3::uuid IS NULL OR last.id<$3) ORDER BY last.id DESC LIMIT 50")
            .bind(self.org()).bind(self.id()).bind(before).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn draft(&self, c: Uuid, t: Option<Uuid>) -> Result<Value> {
        let mut tx = self.transaction().await?;
        let row=sqlx::query_scalar("SELECT jsonb_build_object('text',d.body,'revision',d.revision,'updated_at',d.updated_at)
            FROM slook.draft d JOIN slook.conversation ch ON (ch.org_id,ch.id)=(d.org_id,d.conversation_id)
            WHERE d.org_id=$1 AND ch.workspace_id=$2 AND ch.id=$3 AND d.thread_id IS NOT DISTINCT FROM $4")
            .bind(self.org()).bind(self.id()).bind(c).bind(t).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(row)
    }
    pub async fn write_draft(
        &self,
        c: Uuid,
        t: Option<Uuid>,
        revision: Option<Uuid>,
        body: Option<&str>,
    ) -> Result<Option<Uuid>> {
        if body.is_some_and(|text| text.is_empty() || text.len() > 16384 || text.contains('\0')) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let result = sqlx::query_scalar("SELECT slook.write_draft($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(t)
            .bind(revision)
            .bind(body)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result)
    }
}
