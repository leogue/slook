//! Opt-in local inference, with no arbitrary URL or hosted fallback.
use reqwest::{Client, redirect::Policy};
use serde::Deserialize;
use std::{env, time::Duration};
use tokio::sync::Semaphore;

pub struct Encoder {
    pub(crate) model: String,
    http: Client,
    slots: Semaphore,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Output {
    model: String,
    embedding: Vec<f32>,
}
fn validate(bytes: &[u8], model: &str) -> Option<Vec<f32>> {
    let Output {
        model: returned,
        embedding,
    } = serde_json::from_slice(bytes).ok()?;
    if returned != model
        || embedding.len() != 1024
        || !embedding.iter().all(|n| n.is_finite() && n.abs() <= 1.0)
        || (embedding.iter().map(|n| n * n).sum::<f32>() - 1.0).abs() > 0.0009
    {
        return None;
    }
    Some(embedding)
}
impl Encoder {
    pub fn configured() -> Result<Option<Self>, &'static str> {
        let Ok(revision) = env::var("SLOOK_CLIPSTRAL_REVISION") else {
            return Ok(None);
        };
        if revision.len() != 40
            || !revision
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err("invalid Clipstral revision");
        }
        let http = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|_| "encoder unavailable")?;
        Ok(Some(Self {
            model: format!("clipstral-{revision}"),
            http,
            slots: Semaphore::new(1),
        }))
    }
    pub(crate) async fn encode(&self, bytes: Vec<u8>, image: bool) -> Option<Vec<f32>> {
        let _slot = self.slots.try_acquire().ok()?;
        let route = if image { "image" } else { "text" };
        let mut response = self
            .http
            .post(format!("http://clipstral:8080/{route}"))
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .ok()?;
        if response.status() != 200 {
            return None;
        }
        let mut output = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if output.len() + chunk.len() > 65536 {
                return None;
            }
            output.extend_from_slice(&chunk);
        }
        validate(&output, &self.model)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_different_generations_dimensions_and_non_unit_vectors() {
        let encode = |v: Vec<f32>| {
            serde_json::to_vec(&serde_json::json!({"model":"test","embedding":v})).unwrap()
        };
        let valid = encode(vec![0.03125; 1024]);
        assert!(validate(&valid, "test").is_some());
        assert!(validate(&valid, "other").is_none());
        assert!(validate(&encode(vec![0.03125; 384]), "test").is_none());
        assert!(validate(&encode(vec![0.; 1024]), "test").is_none());
    }
}
