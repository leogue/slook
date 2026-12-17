use super::{Error, Result, Value, Workspace};
use uuid::Uuid;

pub enum Change<'a> {
    Create(&'a str),
    Rename(&'a str),
    Add(Uuid),
    Remove(Uuid),
    Delete,
}
impl Workspace<'_> {
    pub async fn groups(&self) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('id',g.id,'handle',g.handle,'members',ARRAY(
            SELECT principal_id FROM slook.group_member WHERE org_id=g.org_id AND workspace_id=g.workspace_id AND group_id=g.id ORDER BY principal_id))
            FROM slook.team_group g WHERE g.org_id=$1 AND g.workspace_id=$2 ORDER BY g.handle")
            .bind(self.org()).bind(self.id()).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn change_group(&self, id: Uuid, change: Change<'_>) -> Result<()> {
        let (op, handle, target) = match change {
            Change::Create(s) => ("create", Some(s), None),
            Change::Rename(s) => ("rename", Some(s), None),
            Change::Add(p) => ("add", None, Some(p)),
            Change::Remove(p) => ("remove", None, Some(p)),
            Change::Delete => ("delete", None, None),
        };
        if handle.is_some_and(|s| {
            !(1..=40).contains(&s.len())
                || !s.as_bytes()[0].is_ascii_lowercase()
                || !s.bytes().all(|b| {
                    b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_')
                })
                || matches!(s, "channel" | "here" | "everyone")
        }) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.change_group($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(id)
            .bind(op)
            .bind(handle)
            .bind(target)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn group_permissions(&self, c: Uuid) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('group_id',group_id,'publish',publish,'moderate',moderate)
            FROM slook.group_permission WHERE org_id=$1 AND workspace_id=$2 AND conversation_id=$3 ORDER BY group_id")
            .bind(self.org()).bind(self.id()).bind(c).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn grant_group(&self, c: Uuid, g: Uuid, publish: bool, moderate: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.grant_group($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(c)
            .bind(g)
            .bind(publish)
            .bind(moderate)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
