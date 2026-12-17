//! Catch-up after a disconnection and personal settings shared between devices.
use super::{Error, Result, Value, Workspace};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Alerts {
    Relevant,
    All,
}
pub struct QuietHours<'a> {
    pub from: i16,
    pub to: i16,
    pub timezone: &'a str,
}
/// `None` keeps the current value. `quiet_hours: Some(None)` removes the range.
#[derive(Default)]
pub struct Preferences<'a> {
    pub replies: Option<bool>,
    pub threads: Option<bool>,
    pub channel_mentions: Option<bool>,
    pub show_presence: Option<bool>,
    pub snooze_minutes: Option<i32>,
    pub quiet_hours: Option<Option<QuietHours<'a>>>,
}

impl Workspace<'_> {
    /// Heads of visible conversations and personal resources changed since `after`,
    /// in one snapshot. The returned cursor may repeat a change, never skip one.
    pub async fn sync(&self, after: Option<i64>, channels: Option<&[Uuid]>) -> Result<Value> {
        if after.is_some_and(|cursor| cursor < 0) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let (current, state) = sqlx::query_as::<_, (bool, Value)>(include_str!("sync.sql"))
            .bind(self.org())
            .bind(self.id())
            .bind(after)
            .bind(channels)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(Error::Invisible)?;
        tx.commit().await?;
        // Transaction counters go back when a database is restored elsewhere.
        current.then_some(state).ok_or(Error::Expired)
    }

    pub async fn principal(&self) -> Result<Uuid> {
        let mut tx = self.transaction().await?;
        let id = sqlx::query_scalar(
            "SELECT principal_id FROM slook.workspace_membership WHERE org_id=$1 AND workspace_id=$2",
        )
        .bind(self.org())
        .bind(self.id())
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(id)
    }

    /// Keep only the people whose online status the caller may currently know.
    pub async fn visible_people(&self, targets: &[Uuid]) -> Result<Vec<Uuid>> {
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_scalar("SELECT * FROM slook.visible_people($1,$2,$3)")
            .bind(self.org())
            .bind(self.id())
            .bind(targets)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// A typing hint needs the right to publish. Hidden presence also hides it.
    pub async fn may_type(&self, channel: Uuid, thread: Option<Uuid>) -> Result<bool> {
        let mut tx = self.transaction().await?;
        let allowed = sqlx::query_scalar("SELECT EXISTS(SELECT FROM slook.conversation c JOIN slook.participant p ON (p.org_id,p.conversation_id)=(c.org_id,c.id)
            WHERE c.org_id=$1 AND c.workspace_id=$2 AND c.id=$3 AND NOT c.archived
            AND (c.posting='participants' OR p.manager OR c.creator_id=p.principal_id OR slook.group_right(c.org_id,c.id,p.principal_id,false))
            AND ($4::uuid IS NULL OR EXISTS(SELECT FROM slook.thread t WHERE t.org_id=c.org_id AND t.conversation_id=c.id AND t.id=$4))
            AND NOT EXISTS(SELECT FROM slook.notification_preference n WHERE n.org_id=$1 AND n.workspace_id=$2 AND NOT n.show_presence))")
            .bind(self.org()).bind(self.id()).bind(channel).bind(thread).fetch_one(&mut *tx).await?;
        tx.commit().await?;
        Ok(allowed)
    }

    /// Being able to read a public channel is not enough to watch who types there.
    pub async fn participates(&self, channels: &[Uuid]) -> Result<Vec<Uuid>> {
        let mut tx = self.transaction().await?;
        let rows = sqlx::query_scalar("SELECT c.id FROM slook.conversation c JOIN slook.participant p ON (p.org_id,p.conversation_id)=(c.org_id,c.id)
            WHERE c.org_id=$1 AND c.workspace_id=$2 AND c.id=ANY($3)")
            .bind(self.org()).bind(self.id()).bind(channels).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn preferences(&self) -> Result<Value> {
        let mut tx = self.transaction().await?;
        let row = sqlx::query_scalar("SELECT jsonb_build_object('replies',coalesce(n.replies,true),'threads',coalesce(n.threads,true),
            'channel_mentions',coalesce(n.channel_mentions,true),'show_presence',coalesce(n.show_presence,true),
            'snooze_until',CASE WHEN n.snooze_until>now() THEN n.snooze_until END,
            'quiet_hours',CASE WHEN n.timezone IS NOT NULL THEN jsonb_build_object('from',to_char(make_interval(mins=>n.quiet_from),'HH24:MI'),
                'to',to_char(make_interval(mins=>n.quiet_to),'HH24:MI'),'timezone',n.timezone) END,
            'do_not_disturb',slook.quiet_now(n))
            FROM slook.workspace_membership m LEFT JOIN slook.notification_preference n
                ON (n.org_id,n.workspace_id,n.principal_id)=(m.org_id,m.workspace_id,m.principal_id)
            WHERE m.org_id=$1 AND m.workspace_id=$2")
            .bind(self.org()).bind(self.id()).fetch_optional(&mut *tx).await?.ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn set_preferences(&self, change: Preferences<'_>) -> Result<()> {
        let range = change.quiet_hours.as_ref().and_then(Option::as_ref);
        if change.replies.is_none()
            && change.threads.is_none()
            && change.channel_mentions.is_none()
            && change.show_presence.is_none()
            && change.snooze_minutes.is_none()
            && change.quiet_hours.is_none()
            || range.is_some_and(|q| q.from == q.to || q.timezone.len() > 64)
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.set_preferences($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
            .bind(self.org())
            .bind(self.id())
            .bind(change.replies)
            .bind(change.threads)
            .bind(change.channel_mentions)
            .bind(change.show_presence)
            .bind(change.snooze_minutes)
            .bind(change.quiet_hours.is_some())
            .bind(range.map(|q| q.from))
            .bind(range.map(|q| q.to))
            .bind(range.map(|q| q.timezone))
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
