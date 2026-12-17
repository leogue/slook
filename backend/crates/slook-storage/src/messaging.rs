//! Workspace-scoped conversations. Only the authenticated account crosses the API boundary.
mod attachments;
mod channels;
pub mod files;
pub mod groups;
mod imports;
mod members;
mod missions;
mod projections;
pub mod sync;
pub mod team;
pub mod tools;
use super::begin_scope;
pub use projections::PdfPage;
use serde_json::Value;
use sha2::{Digest, Sha256};
use slook_domain::{
    access::{
        Conversation, ConversationKind, HumanAccess, Membership, OrganizationRole,
        OrganizationState, Principal, PrincipalState, Publication,
    },
    ids::{AccountId, ConversationKey, MessageId, PrincipalKey, ThreadId, ThreadKey, WorkspaceKey},
    messaging::{Destination, PostError},
};
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Invisible,
    Invalid,
    Conflict,
    Stale,
    Expired,
    Unavailable,
}
pub type Result<T> = std::result::Result<T, Error>;
impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Self {
        match error
            .as_database_error()
            .and_then(|db| db.code())
            .as_deref()
        {
            Some("42501") => Self::Invisible,
            Some("SL409") => Self::Conflict,
            Some("SL412") => Self::Stale,
            Some("23514") => Self::Invalid,
            _ => Self::Unavailable,
        }
    }
}

/// Exclusive bound. `Before` returns the newest messages first.
#[derive(Debug, Clone, Copy)]
pub enum Position {
    After(i64),
    Before(i64),
}

/// The HTTP layer supplies typed targets, never a principal, membership or author.
pub struct Workspace<'a> {
    pool: &'a PgPool,
    account: AccountId,
    key: WorkspaceKey,
}
impl<'a> Workspace<'a> {
    pub fn new(pool: &'a PgPool, account: AccountId, key: WorkspaceKey) -> Self {
        Self { pool, account, key }
    }
    pub fn account(&self) -> AccountId {
        self.account
    }
    fn org(&self) -> Uuid {
        self.key.org.into()
    }
    fn id(&self) -> Uuid {
        self.key.id.into()
    }
    async fn transaction(&self) -> Result<Transaction<'a, Postgres>> {
        Ok(begin_scope(self.pool, self.account, self.key).await?)
    }

    pub async fn read_state(
        &self,
        channel: Uuid,
        seq: Option<i64>,
        muted: Option<bool>,
    ) -> Result<i64> {
        let mut tx = self.transaction().await?;
        let read = sqlx::query_scalar("SELECT slook.set_read_state($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(seq)
            .bind(muted)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(read)
    }

    pub async fn check_access(&self) -> Result<()> {
        super::workspace_name(self.pool, self.account, self.key)
            .await?
            .ok_or(Error::Invisible)?;
        Ok(())
    }

    pub async fn search(
        &self,
        query: &str,
        channel: Option<Uuid>,
        author: Option<Uuid>,
        thread: Option<Uuid>,
        semantic: Option<(&str, &[f32])>,
    ) -> Result<Vec<Value>> {
        if query.trim().is_empty() || query.len() > 256 || query.contains('\0') {
            return Err(Error::Invalid);
        }
        if let Some((model, vector)) = semantic
            && (model.is_empty()
                || model.len() > 80
                || !model
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
                || if model.starts_with("clipstral-") {
                    !projections::valid(model, vector)
                } else {
                    vector.len() != 384
                }
                || !vector.iter().all(|x| x.is_finite() && x.abs() <= 1.0)
                || !vector.iter().any(|x| x.abs() > 1e-10))
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let (model, vector) = semantic.unzip();
        let rows = sqlx::query_scalar(include_str!("messaging/search.sql"))
            .bind(self.org())
            .bind(self.id())
            .bind(query)
            .bind(channel)
            .bind(author)
            .bind(thread)
            .bind(model)
            .bind(vector)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn inbox(&self, before: Option<Uuid>) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let items=sqlx::query_scalar("SELECT jsonb_build_object('channel_id',i.conversation_id,'message_id',i.message_id,
            'thread_id',m.thread_id,'reason',i.reason,'seq',m.seq,'created_at',m.created_at)
            FROM slook.inbox i JOIN slook.conversation c ON (c.org_id,c.id)=(i.org_id,i.conversation_id)
            JOIN slook.message m ON (m.org_id,m.conversation_id,m.id)=(i.org_id,i.conversation_id,i.message_id)
            JOIN slook.principal u ON (u.org_id,u.id)=(i.org_id,i.principal_id)
            WHERE i.org_id=$1 AND c.workspace_id=$2 AND u.account_id=$3 AND ($4::uuid IS NULL OR i.message_id<$4)
            ORDER BY i.message_id DESC LIMIT 50")
            .bind(self.org()).bind(self.id()).bind(Uuid::from(self.account)).bind(before).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(items)
    }

    /// Export only a current participant's visible history, never account or membership records.
    pub async fn export_page(
        &self,
        channel: Uuid,
        after: i64,
        snapshot: Option<i64>,
    ) -> Result<Vec<Value>> {
        if after < 0 || (after > 0 && snapshot.is_none()) || snapshot.is_some_and(|s| s < after) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let (head, header, mut records) =
            sqlx::query_as::<_, (i64, Value, Value)>(include_str!("messaging/export.sql"))
                .bind(self.org())
                .bind(self.id())
                .bind(channel)
                .bind(after)
                .bind(snapshot)
                .fetch_optional(&mut *tx)
                .await?
                .ok_or(Error::Invisible)?;
        tx.commit().await?;
        if snapshot.is_some_and(|s| s != head) {
            return Err(Error::Stale);
        }
        let items = records.as_array_mut().ok_or(Error::Unavailable)?;
        let more = items.len() > 25;
        items.truncate(25);
        let next = if more {
            items.last().and_then(|item| item["seq"].as_i64())
        } else {
            None
        };
        let mut page = vec![header];
        page.append(items);
        page.push(serde_json::json!({"type":"page_end","next_after":next,"snapshot":head}));
        Ok(page)
    }

    pub async fn channels(&self) -> Result<Vec<Value>> {
        self.channel_rows(None).await
    }
    pub async fn channel(&self, id: Uuid) -> Result<Value> {
        self.channel_rows(Some(id))
            .await?
            .pop()
            .ok_or(Error::Invisible)
    }
    async fn channel_rows(&self, id: Option<Uuid>) -> Result<Vec<Value>> {
        let mut tx = self.transaction().await?;
        let visible = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT FROM slook.workspace WHERE org_id=$1 AND id=$2)",
        )
        .bind(self.org())
        .bind(self.id())
        .fetch_one(&mut *tx)
        .await?;
        if !visible {
            return Err(Error::Invisible);
        }
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('id',c.id,'title',c.title,'kind',c.kind,'archived',c.archived,'direct_members',c.direct_members,
            'topic',c.topic,'description',c.description,'settings_version',c.settings_version,'posting',c.posting,
            'role',CASE WHEN c.kind IN ('public_channel','private_channel') AND p.principal_id IS NOT NULL THEN
                CASE WHEN c.creator_id=p.principal_id THEN 'owner' WHEN p.manager THEN 'manager' ELSE 'participant' END END,
            'favorite',p.favorite,'section',p.section,'alerts',p.alerts,'can_post',p.principal_id IS NOT NULL AND NOT c.archived
                AND (c.posting='participants' OR p.manager OR c.creator_id=p.principal_id OR slook.group_right(c.org_id,c.id,p.principal_id,false)),
            'can_moderate',p.principal_id IS NOT NULL AND NOT c.archived AND c.kind IN ('public_channel','private_channel')
                AND (p.manager OR c.creator_id=p.principal_id OR slook.group_right(c.org_id,c.id,p.principal_id,true)),
            'joined',p.principal_id IS NOT NULL,'read_seq',p.read_seq,'muted',p.muted,'last_seq',c.last_seq,
            'unread',CASE WHEN p.principal_id IS NOT NULL THEN (SELECT count(*) FROM slook.message m
              WHERE m.org_id=c.org_id AND m.conversation_id=c.id AND m.seq>p.read_seq
              AND m.author_id<>p.principal_id AND m.body IS NOT NULL) END)
            FROM slook.conversation c LEFT JOIN slook.participant p ON (p.org_id,p.conversation_id)=(c.org_id,c.id)
            WHERE c.org_id=$1 AND c.workspace_id=$2 AND ($3::uuid IS NULL OR c.id=$3) ORDER BY c.id")
            .bind(self.org()).bind(self.id()).bind(id).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(&self, title: &str, private: bool) -> Result<Uuid> {
        let name = title.trim();
        if !slook_domain::channel::valid_title(name) {
            return Err(Error::Invalid);
        }
        let id = Uuid::now_v7();
        self.open(id, Some(name), private).await?;
        Ok(id)
    }
    pub async fn join(&self, id: Uuid) -> Result<()> {
        self.open(id, None, false).await
    }
    async fn open(&self, id: Uuid, title: Option<&str>, private: bool) -> Result<()> {
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.open_channel($1,$2,$3,$4,$5)")
            .bind(self.org())
            .bind(self.id())
            .bind(id)
            .bind(title)
            .bind(private)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    async fn conversation(
        &self,
        tx: &mut Transaction<'_, Postgres>,
        id: Uuid,
    ) -> Result<(Conversation, HumanAccess)> {
        // Each joined relation is also independently restricted by RLS.
        let (kind, archived, actor, role, joined, posting, grant) =
            sqlx::query_as::<_, (String, bool, Uuid, String, bool, String, bool)>(
                "SELECT c.kind,c.archived,p.id,CASE WHEN p.guest THEN 'guest' ELSE p.org_role END,x.principal_id IS NOT NULL,c.posting,
                coalesce(x.manager OR c.creator_id=x.principal_id OR slook.group_right(c.org_id,c.id,x.principal_id,false),false)
             FROM slook.conversation c JOIN slook.principal p ON p.org_id=c.org_id
             LEFT JOIN slook.participant x ON (x.org_id,x.conversation_id,x.principal_id)=(c.org_id,c.id,p.id)
             WHERE c.org_id=$1 AND c.workspace_id=$2 AND c.id=$3 AND p.account_id=$4",
            )
            .bind(self.org())
            .bind(self.id())
            .bind(id)
            .bind(Uuid::from(self.account))
            .fetch_optional(&mut **tx)
            .await?
            .ok_or(Error::Invisible)?;
        let principal = PrincipalKey {
            org: self.key.org,
            id: actor.try_into().map_err(|_| Error::Unavailable)?,
        };
        let key = ConversationKey {
            workspace: self.key,
            id: id.try_into().map_err(|_| Error::Invisible)?,
        };
        let role = match role.as_str() {
            "member" => OrganizationRole::Member,
            "guest" => OrganizationRole::Guest,
            "admin" => OrganizationRole::Admin,
            "owner" => OrganizationRole::Owner,
            _ => return Err(Error::Invisible),
        };
        let kind = match kind.as_str() {
            "public_channel" => ConversationKind::PublicChannel,
            "private_channel" => ConversationKind::PrivateChannel,
            "direct" => ConversationKind::Direct,
            "group_direct" => ConversationKind::GroupDirect,
            _ => return Err(Error::Invisible),
        };
        let channel = Conversation {
            key,
            kind,
            posting: match posting.as_str() {
                "participants" => slook_domain::channel::Posting::Participants,
                "managers" => slook_domain::channel::Posting::Managers,
                _ => return Err(Error::Invisible),
            },
            publication: if archived {
                Publication::Archived
            } else {
                Publication::Published
            },
        };
        let access = HumanAccess {
            account: self.account,
            organization: self.key.org,
            organization_state: OrganizationState::Active,
            principal: Principal {
                key: principal,
                state: PrincipalState::Human {
                    account: self.account,
                    role,
                },
            },
            workspace: Some(Membership {
                principal,
                resource: self.key,
            }),
            publication_grant: grant.then_some(Membership {
                principal,
                resource: key,
            }),
            conversation: joined.then_some(Membership {
                principal,
                resource: key,
            }),
        };
        if !access.can_read(&channel) {
            return Err(Error::Invisible);
        }
        Ok((channel, access))
    }

    pub async fn post(
        &self,
        channel: Uuid,
        client_key: Uuid,
        thread: Option<Uuid>,
        text: String,
    ) -> Result<Uuid> {
        self.publish(channel, client_key, thread, text, tools::Extras::default())
            .await
    }

    pub async fn publish(
        &self,
        channel: Uuid,
        client_key: Uuid,
        thread: Option<Uuid>,
        text: String,
        mut extras: tools::Extras,
    ) -> Result<Uuid> {
        let mut tx = self.transaction().await?;
        let (conversation, access) = self.conversation(&mut tx, channel).await?;
        let mut hash = Sha256::new();
        extras.fingerprint(&mut hash)?;
        let destination = if let Some(id) = thread {
            let saved = sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM slook.thread WHERE org_id=$1 AND conversation_id=$2 AND id=$3",
            )
            .bind(self.org())
            .bind(channel)
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(Error::Invisible)?;
            hash.update([1]);
            hash.update(saved.as_bytes());
            Destination::Reply(ThreadKey {
                conversation: conversation.key,
                id: saved.try_into().map_err(|_| Error::Unavailable)?,
            })
        } else {
            hash.update([0]);
            Destination::Start(ThreadId::try_from(Uuid::now_v7()).map_err(|_| Error::Unavailable)?)
        };
        if text.len() > 16384 {
            return Err(Error::Invalid);
        }
        let id = MessageId::try_from(Uuid::now_v7()).map_err(|_| Error::Unavailable)?;
        let post = conversation
            .post_text(&access, id, destination, text)
            .map_err(|e| match e {
                PostError::AccessDenied | PostError::ThreadOutsideConversation => Error::Invisible,
                _ => Error::Invalid,
            })?;
        hash.update(post.text().as_bytes());
        let id = sqlx::query_scalar(
            "SELECT slook.publish_group($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
        )
        .bind(self.org())
        .bind(self.id())
        .bind(channel)
        .bind(Uuid::from(post.thread().id))
        .bind(post.starts_thread())
        .bind(Uuid::from(post.id()))
        .bind(client_key)
        .bind(hash.finalize().to_vec())
        .bind(post.text())
        .bind(extras.reference.map(|r| r.kind()))
        .bind(extras.reference.map(|r| r.message))
        .bind(extras.reference.map(|r| r.version))
        .bind(extras.mentions)
        .bind(extras.mention_channel)
        .bind(extras.mention_group_id)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(id)
    }

    pub async fn revise(
        &self,
        channel: Uuid,
        message: Uuid,
        version: i64,
        body: Option<&str>,
    ) -> Result<i64> {
        if body.is_some_and(|s| s.trim().is_empty() || s.contains('\0') || s.len() > 16384) {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        let result = sqlx::query_scalar("SELECT slook.revise($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(message)
            .bind(version)
            .bind(body)
            .fetch_one(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(result)
    }

    pub async fn react(
        &self,
        channel: Uuid,
        message: Uuid,
        emoji: &str,
        adding: bool,
    ) -> Result<()> {
        if emoji.is_empty()
            || emoji.len() > 64
            || emoji.chars().any(|c| c.is_control() || c.is_whitespace())
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        sqlx::query("SELECT slook.react($1,$2,$3,$4,$5,$6)")
            .bind(self.org())
            .bind(self.id())
            .bind(channel)
            .bind(message)
            .bind(emoji)
            .bind(adding)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn head(&self, channel: Uuid) -> Result<i64> {
        let mut tx = self.transaction().await?;
        let position = sqlx::query_scalar(
            "SELECT last_seq FROM slook.conversation WHERE org_id=$1 AND workspace_id=$2 AND id=$3",
        )
        .bind(self.org())
        .bind(self.id())
        .bind(channel)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Error::Invisible)?;
        tx.commit().await?;
        Ok(position)
    }

    pub async fn messages(
        &self,
        channel: Uuid,
        after: i64,
        thread: Option<Uuid>,
        query: Option<&str>,
    ) -> Result<Vec<Value>> {
        self.history(channel, Position::After(after), thread, false, query)
            .await
    }

    pub async fn history(
        &self,
        channel: Uuid,
        position: Position,
        thread: Option<Uuid>,
        roots: bool,
        query: Option<&str>,
    ) -> Result<Vec<Value>> {
        // Two static statements: each direction keeps its index order.
        macro_rules! select {
            ($order:literal) => {
                concat!("SELECT jsonb_build_object('id',id,'thread_id',thread_id,'author_id',author_id,
            'text',body,'version',version,'seq',seq,'created_at',created_at,'reactions',slook.reactions(org_id,conversation_id,id),
            'attachment',slook.document(org_id,conversation_id,id),'file',slook.file_info(org_id,conversation_id,id)) || slook.message_tools(org_id,conversation_id,id)
            FROM slook.message WHERE org_id=$1 AND conversation_id=$2
            AND ($4::uuid IS NULL OR thread_id=$4)
            AND (NOT $6 OR NOT EXISTS(SELECT FROM slook.message first WHERE (first.org_id,first.conversation_id,first.thread_id)=
                (message.org_id,message.conversation_id,message.thread_id) AND first.seq<message.seq))
            AND ($5::text IS NULL OR search_vector @@ plainto_tsquery('simple',$5)) AND ", $order, " LIMIT 100")
            };
        }
        let (seq, statement) = match position {
            Position::After(seq) => (seq, select!("seq>$3 ORDER BY seq")),
            Position::Before(seq) => (seq, select!("seq<$3 ORDER BY seq DESC")),
        };
        if seq < 0
            || query.is_some_and(|s| s.trim().is_empty() || s.len() > 256 || s.contains('\0'))
        {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        self.conversation(&mut tx, channel).await?;
        let rows = sqlx::query_scalar(statement)
            .bind(self.org())
            .bind(channel)
            .bind(seq)
            .bind(thread)
            .bind(query)
            .bind(roots)
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn changes(&self, channel: Uuid, after: i64) -> Result<Vec<Value>> {
        if after < 0 {
            return Err(Error::Invalid);
        }
        let mut tx = self.transaction().await?;
        self.conversation(&mut tx, channel).await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('seq',h.seq,'kind',h.kind,'message_id',h.message_id,
            'version',h.version,'current_version',m.version,'created_at',m.created_at,'text',m.body,'thread_id',m.thread_id,'author_id',m.author_id,
            'reactions',slook.reactions(m.org_id,m.conversation_id,m.id),'attachment',slook.document(m.org_id,m.conversation_id,m.id),'file',slook.file_info(m.org_id,m.conversation_id,m.id)) || slook.message_tools(m.org_id,m.conversation_id,m.id)
            FROM slook.change_log h JOIN slook.message m ON (m.org_id,m.conversation_id,m.id)=(h.org_id,h.conversation_id,h.message_id)
            WHERE h.org_id=$1 AND h.conversation_id=$2 AND h.seq>$3 ORDER BY h.seq LIMIT 100")
            .bind(self.org()).bind(channel).bind(after).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
}
