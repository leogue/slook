//! Best-effort wakeups. The durable SQL cursors are the only replay source.
//! Online status and typing hints live in this process only and are never stored.
use crate::{
    Api, App, HeaderMap, Path, Response, State, StatusCode, Token, Uuid, WorkspaceKey, session,
    status,
};
use axum::{
    extract::{
        MatchedPath, RawPathParams, Request,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::header,
    middleware::Next,
};
use serde::Deserialize;
use serde_json::json;
use slook_storage::messaging::Workspace;
use std::{
    collections::{HashMap, HashSet},
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    sync::{Semaphore, broadcast},
    time::{MissedTickBehavior, interval, timeout},
};

type Channel = (Uuid, Uuid, Uuid);
type Space = (Uuid, Uuid);
const DEVICES: usize = 10;
/// Commands accepted from one connection between two heartbeats.
const COMMANDS: u32 = 60;
/// A page reload must not show everyone an offline flash.
const GRACE: Duration = Duration::from_secs(3);

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Status {
    Away,
    Active,
}
fn label(status: Option<Status>) -> &'static str {
    match status {
        None => "offline",
        Some(Status::Away) => "away",
        Some(Status::Active) => "active",
    }
}
#[derive(Clone)]
struct Typing {
    channel: Uuid,
    thread: Option<Uuid>,
    principal: Uuid,
    active: bool,
}
#[derive(Clone)]
enum Event {
    /// Shared change. `None`: directory, groups or several conversations.
    Shared(Space, Option<Uuid>),
    /// Private change of one account: only its own devices wake up.
    Own(Space, Uuid),
    Person(Space, Uuid),
    Typing(Space, Typing),
}
type People = HashMap<(Space, Uuid), HashMap<u64, Status>>;
#[derive(Clone)]
pub(super) struct Hub {
    events: broadcast::Sender<Event>,
    slots: Arc<Semaphore>,
    people: Arc<Mutex<People>>,
    serial: Arc<AtomicU64>,
}
impl Hub {
    pub fn new() -> Self {
        Self {
            events: broadcast::channel(512).0,
            slots: Arc::new(Semaphore::new(256)),
            people: Arc::default(),
            serial: Arc::default(),
        }
    }
    fn send(&self, event: Event) {
        let _ = self.events.send(event);
    }
    pub fn signal(&self, org: Uuid, workspace: Uuid, channel: Option<Uuid>) {
        self.send(Event::Shared((org, workspace), channel));
    }
    pub fn own(&self, org: Uuid, workspace: Uuid, target: &Workspace<'_>) {
        self.send(Event::Own((org, workspace), target.account().into()));
    }
    fn people(&self) -> std::sync::MutexGuard<'_, People> {
        // The map stays consistent: no panic can happen between two updates.
        self.people.lock().unwrap_or_else(PoisonError::into_inner)
    }
    fn online(&self, space: Space) -> Vec<Uuid> {
        self.people()
            .keys()
            .filter(|(s, _)| *s == space)
            .map(|(_, id)| *id)
            .collect()
    }
    fn status(&self, space: Space, principal: Uuid) -> Option<Status> {
        self.people()
            .get(&(space, principal))
            .and_then(|devices| devices.values().max().copied())
    }
    fn connect(&self, space: Space, principal: Uuid) -> Option<Device> {
        let id = self.serial.fetch_add(1, Ordering::Relaxed);
        {
            let mut people = self.people();
            let devices = people.entry((space, principal)).or_default();
            if devices.len() >= DEVICES {
                return None;
            }
            devices.insert(id, Status::Active);
        }
        self.send(Event::Person(space, principal));
        Some(Device {
            hub: self.clone(),
            space,
            principal,
            id,
        })
    }
}
/// One connected device. Dropping it is the only way to go offline.
struct Device {
    hub: Hub,
    space: Space,
    principal: Uuid,
    id: u64,
}
impl Device {
    fn set(&self, status: Status) {
        if let Some(current) = self
            .hub
            .people()
            .get_mut(&(self.space, self.principal))
            .and_then(|devices| devices.get_mut(&self.id))
        {
            *current = status;
        }
        self.hub.send(Event::Person(self.space, self.principal));
    }
}
impl Drop for Device {
    fn drop(&mut self) {
        {
            let mut people = self.hub.people();
            if let Some(devices) = people.get_mut(&(self.space, self.principal)) {
                devices.remove(&self.id);
                if devices.is_empty() {
                    people.remove(&(self.space, self.principal));
                }
            }
        }
        let (hub, event) = (self.hub.clone(), Event::Person(self.space, self.principal));
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move {
                tokio::time::sleep(GRACE).await;
                hub.send(event);
            });
        }
    }
}

/// Wake connected devices after every successful command, whatever its handler.
/// Private commands call `Hub::own` instead; reads sent with POST stay silent.
pub(super) async fn notify(
    State(app): State<App>,
    params: RawPathParams,
    path: MatchedPath,
    req: Request,
    next: Next,
) -> Response {
    const SILENT: [&str; 8] = [
        "/search",
        "/export",
        "/draft",
        "/save",
        "/follow",
        "/read-state",
        "/channels/{channel}/preferences",
        "/{workspace}/preferences",
    ];
    let silent =
        req.method().is_safe() || SILENT.iter().any(|suffix| path.as_str().ends_with(suffix));
    let find = |name| {
        params
            .iter()
            .find(|(key, _)| *key == name)
            .and_then(|(_, value)| Uuid::parse_str(value).ok())
    };
    let target = (find("org"), find("workspace"), find("channel"));
    let response = next.run(req).await;
    if !silent
        && response.status().is_success()
        && let (Some(org), Some(workspace), channel) = target
    {
        app.live.signal(org, workspace, channel);
    }
    response
}

fn key((org, id): Space) -> Api<WorkspaceKey> {
    Ok(WorkspaceKey {
        org: org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
        id: id.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    })
}
/// Never extends an idle session.
async fn open<'a>(app: &'a App, token: &Token, space: Space) -> Api<Workspace<'a>> {
    let actor = app.identity.check_session(token).await.map_err(status)?;
    Ok(Workspace::new(&app.data, actor, key(space)?))
}
async fn head(app: &App, token: &Token, (org, id, channel): Channel) -> Api<i64> {
    open(app, token, (org, id))
        .await?
        .head(channel)
        .await
        .map_err(|_| StatusCode::NOT_FOUND)
}
fn handshake(app: &App, headers: &HeaderMap) -> Api<(Token, tokio::sync::OwnedSemaphorePermit)> {
    // Unlike ordinary GETs, the WebSocket handshake requires browser Origin.
    if !headers.contains_key(header::ORIGIN) {
        return Err(StatusCode::FORBIDDEN);
    }
    let token = session(headers)?;
    let permit = app
        .live
        .slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    Ok((token, permit))
}
async fn push(socket: &mut WebSocket, message: Message) -> bool {
    matches!(
        timeout(Duration::from_secs(3), socket.send(message)).await,
        Ok(Ok(()))
    )
}

pub(super) async fn subscribe(
    State(app): State<App>,
    headers: HeaderMap,
    Path(target): Path<Channel>,
    upgrade: WebSocketUpgrade,
) -> Api<Response> {
    let (token, permit) = handshake(&app, &headers)?;
    head(&app, &token, target).await?;
    Ok(upgrade
        .max_frame_size(1024)
        .max_message_size(1024)
        .on_upgrade(move |socket| async move {
            let _permit = permit;
            stream(app, token, target, socket).await;
        }))
}
async fn stream(app: App, token: Token, target: Channel, mut socket: WebSocket) {
    let mut events = app.live.events.subscribe();
    let mut tick = interval(Duration::from_secs(15));
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut sent = None;
    let mut awaiting_pong = false;
    loop {
        tokio::select! {
            _=tick.tick()=>{
                if awaiting_pong || !push(&mut socket,Message::Ping(Default::default())).await {break;}
                awaiting_pong=true;
            },
            signal=events.recv()=> match signal {
                Ok(Event::Shared(space,channel)) if space==(target.0,target.1) && channel.is_none_or(|c| c==target.2)=>(),
                Ok(_)=>continue,
                Err(broadcast::error::RecvError::Closed)=>break,
                Err(_)=>(), // Lag: read the latest durable sequence, not old signals.
            },
            incoming=socket.recv()=>match incoming {
                Some(Ok(Message::Pong(_)))=>{awaiting_pong=false;continue;},
                Some(Ok(Message::Ping(_)))=>continue,
                _=>break,
            }
        }
        let Ok(current) = head(&app, &token, target).await else {
            break;
        };
        if sent == Some(current) {
            continue;
        }
        if !push(
            &mut socket,
            Message::Text(json!({"seq":current}).to_string().into()),
        )
        .await
        {
            break;
        }
        sent = Some(current);
    }
    let _ = timeout(Duration::from_secs(1), socket.send(Message::Close(None))).await;
}

/// Work gathered since the last pass. Several signals cost a single read.
#[derive(Default)]
struct Pending {
    /// `None` reads nothing, `Some(None)` every conversation.
    heads: Option<Option<HashSet<Uuid>>>,
    people: HashSet<Uuid>,
    everyone: bool,
    typing: Vec<Typing>,
}
impl Pending {
    fn all(&mut self) {
        self.heads = Some(None);
        self.everyone = true;
    }
    fn add(&mut self, event: Event, space: Space, account: Uuid, me: Uuid) {
        match event {
            Event::Shared(s, Some(channel)) if s == space => {
                if let Some(channels) = self.heads.get_or_insert_with(|| Some(HashSet::new())) {
                    channels.insert(channel);
                }
            }
            Event::Shared(s, None) if s == space => self.all(),
            Event::Own(s, who) if s == space && who == account => {
                self.heads.get_or_insert_with(|| Some(HashSet::new()));
            }
            Event::Person(s, who) if s == space => {
                self.people.insert(who);
            }
            Event::Typing(s, hint) if s == space && hint.principal != me => self.typing.push(hint),
            _ => (),
        }
    }
    fn is_empty(&self) -> bool {
        self.heads.is_none() && self.people.is_empty() && !self.everyone && self.typing.is_empty()
    }
}
#[derive(Deserialize)]
struct Head {
    id: Uuid,
    last_seq: i64,
    settings_version: i64,
}
#[derive(Deserialize)]
struct Mark {
    kind: String,
    channel_id: Option<Uuid>,
    revision: i64,
}
#[derive(Deserialize)]
struct Snapshot {
    cursor: i64,
    directory_revision: i64,
    do_not_disturb: bool,
    channels: Vec<Head>,
    changes: Vec<Mark>,
}
async fn snapshot(
    ws: &Workspace<'_>,
    after: Option<i64>,
    channels: Option<&[Uuid]>,
) -> Option<Snapshot> {
    serde_json::from_value(ws.sync(after, channels).await.ok()?).ok()
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Activity {
        state: Status,
    },
    Typing {
        channel_id: Uuid,
        thread_id: Option<Uuid>,
        active: bool,
    },
}

/// What this connection already told its client. Hints are sent on change only.
struct Feed {
    cursor: i64,
    directory: i64,
    heads: HashMap<Uuid, (i64, i64)>,
    marks: HashMap<(String, Option<Uuid>), i64>,
    people: HashMap<Uuid, Option<Status>>,
}
impl Feed {
    fn compare(&mut self, state: Snapshot, requested: Option<&HashSet<Uuid>>) -> Vec<String> {
        let mut frames = Vec::new();
        let visible: HashSet<_> = state.channels.iter().map(|c| c.id).collect();
        self.heads.retain(|id, _| {
            let kept = visible.contains(id) || requested.is_some_and(|set| !set.contains(id));
            if !kept {
                frames.push(json!({"type":"channel_removed","channel_id":id}).to_string());
            }
            kept
        });
        for c in state.channels {
            let position = (c.last_seq, c.settings_version);
            if self.heads.insert(c.id, position) != Some(position) {
                frames.push(json!({"type":"channel","channel_id":c.id,"last_seq":c.last_seq,"settings_version":c.settings_version}).to_string());
            }
        }
        for m in state.changes {
            let mut frame = json!({"type":"personal","kind":m.kind,"channel_id":m.channel_id});
            if m.kind == "inbox" {
                frame["silent"] = state.do_not_disturb.into();
            }
            if self.marks.insert((m.kind, m.channel_id), m.revision) != Some(m.revision) {
                frames.push(frame.to_string());
            }
        }
        if self.directory != state.directory_revision {
            self.directory = state.directory_revision;
            frames
                .push(json!({"type":"directory","revision":state.directory_revision}).to_string());
        }
        self.cursor = state.cursor;
        frames
    }
    async fn refresh(
        &mut self,
        app: &App,
        token: &Token,
        space: Space,
        mut pending: Pending,
    ) -> Option<Vec<String>> {
        let ws = open(app, token, space).await.ok()?;
        let mut frames = Vec::new();
        if let Some(channels) = pending.heads.take() {
            let filter: Option<Vec<_>> = channels.as_ref().map(|set| set.iter().copied().collect());
            let state = snapshot(&ws, Some(self.cursor), filter.as_deref()).await?;
            // Joining or leaving a channel changes whom a guest may know.
            pending.everyone |= state.changes.iter().any(|m| m.kind == "channel");
            frames = self.compare(state, channels.as_ref());
        }
        let mut targets = pending.people;
        if pending.everyone {
            targets.extend(app.live.online(space));
            targets.extend(self.people.keys());
        }
        if !targets.is_empty() {
            let targets: Vec<_> = targets.into_iter().collect();
            let visible: HashSet<_> = ws
                .visible_people(&targets)
                .await
                .ok()?
                .into_iter()
                .collect();
            for id in targets {
                let now = app.live.status(space, id).filter(|_| visible.contains(&id));
                let before = match now {
                    Some(_) => self.people.insert(id, now).flatten(),
                    None => self.people.remove(&id).flatten(),
                };
                if before != now {
                    frames.push(
                        json!({"type":"presence","principal_id":id,"state":label(now)}).to_string(),
                    );
                }
            }
        }
        if !pending.typing.is_empty() {
            let channels: Vec<_> = pending.typing.iter().map(|t| t.channel).collect();
            let joined = ws.participates(&channels).await.ok()?;
            for t in pending.typing {
                if joined.contains(&t.channel) {
                    frames.push(json!({"type":"typing","channel_id":t.channel,"thread_id":t.thread,"principal_id":t.principal,"active":t.active}).to_string());
                }
            }
        }
        Some(frames)
    }
}

pub(super) async fn connect(
    State(app): State<App>,
    headers: HeaderMap,
    Path(space): Path<Space>,
    upgrade: WebSocketUpgrade,
) -> Api<Response> {
    let (token, permit) = handshake(&app, &headers)?;
    let ws = open(&app, &token, space).await?;
    let account = ws.account().into();
    let principal = ws.principal().await.map_err(|_| StatusCode::NOT_FOUND)?;
    let device = app
        .live
        .connect(space, principal)
        .ok_or(StatusCode::TOO_MANY_REQUESTS)?;
    Ok(upgrade
        .max_frame_size(1024)
        .max_message_size(1024)
        .on_upgrade(move |mut socket| async move {
            let _permit = permit;
            workspace(app, token, account, device, &mut socket).await;
            let _ = timeout(Duration::from_secs(1), socket.send(Message::Close(None))).await;
        }))
}
async fn workspace(
    app: App,
    token: Token,
    account: Uuid,
    device: Device,
    socket: &mut WebSocket,
) -> Option<()> {
    let space = device.space;
    // Subscribe before the first snapshot: nothing can fall between the two.
    let mut events = app.live.events.subscribe();
    let first = snapshot(&open(&app, &token, space).await.ok()?, None, None).await?;
    let mut feed = Feed {
        cursor: first.cursor,
        directory: first.directory_revision,
        heads: first
            .channels
            .iter()
            .map(|c| (c.id, (c.last_seq, c.settings_version)))
            .collect(),
        marks: HashMap::new(),
        people: HashMap::new(),
    };
    let ready = json!({"type":"ready","cursor":first.cursor,"principal_id":device.principal});
    if !push(socket, Message::Text(ready.to_string().into())).await {
        return None;
    }
    let mut tick = interval(Duration::from_secs(15));
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let (mut awaiting_pong, mut commands) = (false, 0);
    loop {
        let mut pending = Pending::default();
        tokio::select! {
            _=tick.tick()=>{
                if awaiting_pong || !push(socket,Message::Ping(Default::default())).await {return None;}
                (awaiting_pong,commands)=(true,0);
                pending.all();
            },
            event=events.recv()=>match event {
                Ok(event)=>pending.add(event,space,account,device.principal),
                Err(broadcast::error::RecvError::Closed)=>return None,
                Err(_)=>pending.all(),
            },
            incoming=socket.recv()=>match incoming {
                Some(Ok(Message::Pong(_)))=>{awaiting_pong=false;continue;},
                Some(Ok(Message::Ping(_)))=>continue,
                Some(Ok(Message::Text(text)))=>{
                    commands+=1;
                    if commands>COMMANDS {return None;}
                    match serde_json::from_str(&text).ok()? {
                        Command::Activity{state}=>device.set(state),
                        Command::Typing{channel_id:channel,thread_id:thread,active}=>{
                            // Checked again for every recipient before delivery.
                            let ws=open(&app,&token,space).await.ok()?;
                            if ws.may_type(channel,thread).await.ok()? {
                                app.live.send(Event::Typing(space,Typing{channel,thread,principal:device.principal,active}));
                            }
                        }
                    }
                    continue;
                }
                _=>return None,
            }
        }
        loop {
            match events.try_recv() {
                Ok(event) => pending.add(event, space, account, device.principal),
                Err(broadcast::error::TryRecvError::Lagged(_)) => pending.all(),
                Err(_) => break,
            }
        }
        if pending.is_empty() {
            continue;
        }
        for frame in feed.refresh(&app, &token, space, pending).await? {
            if !push(socket, Message::Text(frame.into())).await {
                return None;
            }
        }
    }
}

/// People currently online among those the caller may know.
pub(super) async fn presence(
    app: &App,
    ws: &Workspace<'_>,
    space: Space,
) -> Api<Vec<serde_json::Value>> {
    let visible = ws
        .visible_people(&app.live.online(space))
        .await
        .map_err(crate::messaging::status)?;
    Ok(visible
        .into_iter()
        .filter_map(|id| {
            let state = app.live.status(space, id)?;
            Some(json!({"principal_id":id,"state":label(Some(state))}))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(n: u128) -> Uuid {
        Uuid::from_u128(n)
    }
    #[tokio::test]
    async fn best_device_wins_and_the_last_disconnection_goes_offline() {
        let hub = Hub::new();
        let space = (id(1), id(2));
        let phone = hub.connect(space, id(3)).unwrap();
        let laptop = hub.connect(space, id(3)).unwrap();
        phone.set(Status::Away);
        assert_eq!(label(hub.status(space, id(3))), "active");
        drop(laptop);
        assert_eq!(label(hub.status(space, id(3))), "away");
        assert_eq!(label(hub.status((id(9), id(2)), id(3))), "offline");
        drop(phone);
        assert_eq!(label(hub.status(space, id(3))), "offline");
        assert!(hub.online(space).is_empty());
        let devices: Vec<_> = (0..DEVICES)
            .map(|_| hub.connect(space, id(3)).unwrap())
            .collect();
        assert!(hub.connect(space, id(3)).is_none());
        assert!(hub.connect(space, id(4)).is_some());
        drop(devices);
        assert!(hub.connect(space, id(3)).is_some());
    }
    #[test]
    fn events_of_other_spaces_accounts_and_own_typing_are_ignored() {
        let (here, there) = ((id(1), id(2)), (id(8), id(2)));
        let typing = |who| Typing {
            channel: id(5),
            thread: None,
            principal: who,
            active: true,
        };
        let mut pending = Pending::default();
        for event in [
            Event::Shared(there, None),
            Event::Own(there, id(3)),
            Event::Own(here, id(99)),
            Event::Person(there, id(4)),
            Event::Typing(there, typing(id(6))),
            Event::Typing(here, typing(id(4))),
        ] {
            pending.add(event, here, id(3), id(4));
        }
        assert!(pending.is_empty());
        pending.add(Event::Own(here, id(3)), here, id(3), id(4));
        assert_eq!(pending.heads, Some(Some(HashSet::new())));
        pending.add(Event::Shared(here, Some(id(5))), here, id(3), id(4));
        assert_eq!(pending.heads, Some(Some(HashSet::from([id(5)]))));
        pending.add(Event::Shared(here, None), here, id(3), id(4));
        pending.add(Event::Shared(here, Some(id(6))), here, id(3), id(4));
        assert_eq!(pending.heads, Some(None));
    }
    #[test]
    fn partial_snapshots_never_remove_unrequested_channels() {
        let mut feed = Feed {
            cursor: 1,
            directory: 1,
            heads: HashMap::from([(id(1), (4, 1)), (id(2), (1, 1))]),
            marks: HashMap::new(),
            people: HashMap::new(),
        };
        let state = |channels, changes| Snapshot {
            cursor: 2,
            directory_revision: 1,
            do_not_disturb: true,
            channels,
            changes,
        };
        let head = |n, last_seq| Head {
            id: id(n),
            last_seq,
            settings_version: 1,
        };
        let only = HashSet::from([id(1)]);
        assert!(
            feed.compare(state(vec![head(1, 4)], vec![]), Some(&only))
                .is_empty()
        );
        assert_eq!(
            feed.compare(state(vec![head(1, 5)], vec![]), Some(&only))
                .len(),
            1
        );
        let removed = feed.compare(state(vec![], vec![]), Some(&only));
        assert!(removed[0].contains("channel_removed") && removed.len() == 1);
        assert!(feed.heads.contains_key(&id(2)));
        let mark = |revision| Mark {
            kind: "inbox".into(),
            channel_id: Some(id(2)),
            revision,
        };
        let frames = feed.compare(state(vec![head(2, 1)], vec![mark(1)]), None);
        assert!(frames.len() == 1 && frames[0].contains("\"silent\":true"));
        // The cursor may repeat a mark, the client must not hear it twice.
        assert!(
            feed.compare(state(vec![head(2, 1)], vec![mark(1)]), None)
                .is_empty()
        );
        assert_eq!(
            feed.compare(state(vec![head(2, 1)], vec![mark(2)]), None)
                .len(),
            1
        );
    }
}
