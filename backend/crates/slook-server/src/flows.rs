use super::{Api, StatusCode, Token, status};
use slook_storage::identity::{Enrollment, Login};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const TTL: Duration = Duration::from_secs(120);
const MAX_PENDING: usize = 1024;

pub(crate) enum Pending {
    Registration(Enrollment, Option<Vec<u8>>),
    Login(Login),
}
struct Entry {
    started: Instant,
    pending: Pending,
}

/// One process only. No mutex is held across WebAuthn work or database I/O.
#[derive(Clone, Default)]
pub(crate) struct Flows(Arc<Mutex<HashMap<Vec<u8>, Entry>>>);
impl Flows {
    pub fn put(&self, pending: Pending, previous: Option<&Token>) -> Api<Token> {
        let token = Token::generate().map_err(status)?;
        let mut map = self.0.lock().map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        map.retain(|_, entry| entry.started.elapsed() < TTL);
        if let Some(old) = previous {
            map.remove(&old.digest());
        }
        if map.len() >= MAX_PENDING {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        map.insert(
            token.digest(),
            Entry {
                started: Instant::now(),
                pending,
            },
        );
        Ok(token)
    }
    pub fn take(&self, token: &Token) -> Api<Pending> {
        self.0
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
            .remove(&token.digest())
            .filter(|entry| entry.started.elapsed() < TTL)
            .map(|entry| entry.pending)
            .ok_or(StatusCode::UNAUTHORIZED)
    }
}
