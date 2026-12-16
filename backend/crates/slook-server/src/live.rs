//! Best-effort wakeups. The durable SQL cursor is the only replay source.
use crate::{
    Api, App, HeaderMap, Path, Response, State, StatusCode, Token, Uuid, WorkspaceKey, session,
    status,
};
use axum::{
    extract::ws::{Message, WebSocket, WebSocketUpgrade},
    http::header,
};
use slook_storage::messaging::Workspace;
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{Semaphore, broadcast},
    time::{MissedTickBehavior, interval, timeout},
};

type Channel = (Uuid, Uuid, Uuid);
#[derive(Clone)]
pub(super) struct Hub {
    events: broadcast::Sender<Channel>,
    slots: Arc<Semaphore>,
}
impl Hub {
    pub fn new() -> Self {
        Self {
            events: broadcast::channel(512).0,
            slots: Arc::new(Semaphore::new(256)),
        }
    }
    pub fn signal(&self, org: Uuid, workspace: Uuid, channel: Uuid) {
        let _ = self.events.send((org, workspace, channel));
    }
}

async fn head(app: &App, token: &Token, (org, id, channel): Channel) -> Api<i64> {
    let actor = app.identity.check_session(token).await.map_err(status)?;
    let key = WorkspaceKey {
        org: org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
        id: id.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    };
    Workspace::new(&app.data, actor, key)
        .head(channel)
        .await
        .map_err(|_| StatusCode::NOT_FOUND)
}

pub(super) async fn subscribe(
    State(app): State<App>,
    headers: HeaderMap,
    Path(target): Path<Channel>,
    upgrade: WebSocketUpgrade,
) -> Api<Response> {
    // Unlike ordinary GETs, the WebSocket handshake requires browser Origin.
    if !headers.contains_key(header::ORIGIN) {
        return Err(StatusCode::FORBIDDEN);
    }
    let token = session(&headers)?;
    let permit = app
        .live
        .slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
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
                if awaiting_pong || !matches!(timeout(Duration::from_secs(3),socket.send(Message::Ping(Default::default()))).await,Ok(Ok(()))) {break;}
                awaiting_pong=true;
            },
            signal=events.recv()=> match signal {
                Ok(channel) if channel!=target=>continue,
                Err(broadcast::error::RecvError::Closed)=>break,
                _=>(), // Includes lag: read the latest durable sequence, not old signals.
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
        let hint = Message::Text(format!("{{\"seq\":{current}}}").into());
        if !matches!(
            timeout(Duration::from_secs(3), socket.send(hint)).await,
            Ok(Ok(()))
        ) {
            break;
        }
        sent = Some(current);
    }
    let _ = timeout(Duration::from_secs(1), socket.send(Message::Close(None))).await;
}
