//! Server-side S3 transport. Never log request URLs: they contain SigV4 authorization.
use reqwest::{Client, Url, redirect::Policy};
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};
use sha2::{Digest, Sha256};
use std::{env, time::Duration};
use uuid::Uuid;

const TTL: Duration = Duration::from_secs(60);
pub struct Objects {
    bucket: Bucket,
    credentials: Credentials,
    http: Client,
}
fn key(org: Uuid, id: Uuid) -> String {
    format!("v1/{org}/{id}")
}
impl Objects {
    pub async fn configured() -> Result<Option<Self>, &'static str> {
        let setting = |k: &str| {
            env::var(k)
                .ok()
                .filter(|v| !v.is_empty())
                .ok_or("incomplete S3 configuration")
        };
        if env::var_os("SLOOK_S3_ENDPOINT").is_none() {
            return Ok(None);
        }
        let dev = env::var("SLOOK_S3_DEV_BOOTSTRAP").as_deref() == Ok("true");
        let endpoint =
            Url::parse(&setting("SLOOK_S3_ENDPOINT")?).map_err(|_| "invalid S3 endpoint")?;
        if !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
            || endpoint.path() != "/"
            || (dev && endpoint.as_str() != "http://rustfs:9000/")
            || (!dev && endpoint.scheme() != "https")
        {
            return Err("unsafe S3 endpoint");
        }
        let name = setting("SLOOK_S3_BUCKET")?;
        if !(3..=63).contains(&name.len())
            || !name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return Err("invalid S3 bucket");
        }
        let bucket = Bucket::new(endpoint, UrlStyle::Path, name, setting("SLOOK_S3_REGION")?)
            .map_err(|_| "invalid bucket")?;
        let credentials = Credentials::new(
            setting("SLOOK_S3_ACCESS_KEY")?,
            setting("SLOOK_S3_SECRET_KEY")?,
        );
        let http = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| "S3 transport unavailable")?;
        if dev {
            let response = http
                .head(bucket.head_bucket(Some(&credentials)).sign(TTL))
                .send()
                .await
                .map_err(|_| "RustFS unavailable")?;
            if response.status() == 404 {
                http.put(bucket.create_bucket(&credentials).sign(TTL))
                    .body(Vec::new())
                    .send()
                    .await
                    .ok()
                    .filter(|r| r.status().is_success())
                    .ok_or("RustFS bucket creation failed")?;
            } else if !response.status().is_success() {
                return Err("RustFS bucket check failed");
            }
        }
        Ok(Some(Self {
            bucket,
            credentials,
            http,
        }))
    }
    pub(crate) async fn put(&self, org: Uuid, id: Uuid, data: axum::body::Bytes) -> Option<()> {
        let url = self
            .bucket
            .put_object(Some(&self.credentials), &key(org, id))
            .sign(TTL);
        self.http
            .put(url)
            .body(data)
            .send()
            .await
            .ok()?
            .status()
            .is_success()
            .then_some(())
    }
    pub(crate) async fn get(
        &self,
        org: Uuid,
        id: Uuid,
        size: i32,
        digest: &[u8],
    ) -> Option<Vec<u8>> {
        let url = self
            .bucket
            .get_object(Some(&self.credentials), &key(org, id))
            .sign(TTL);
        let mut response = self.http.get(url).send().await.ok()?;
        if response.status() != 200
            || !(1..=8388608).contains(&size)
            || response.content_length() != Some(size as u64)
        {
            return None;
        }
        let mut bytes = Vec::with_capacity(size as usize);
        while let Some(chunk) = response.chunk().await.ok()? {
            if bytes.len() + chunk.len() > size as usize {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        (bytes.len() == size as usize && Sha256::digest(&bytes).as_slice() == digest)
            .then_some(bytes)
    }
    pub(crate) async fn delete(&self, org: Uuid, id: Uuid) -> Option<()> {
        let url = self
            .bucket
            .delete_object(Some(&self.credentials), &key(org, id))
            .sign(TTL);
        self.http
            .delete(url)
            .send()
            .await
            .ok()?
            .status()
            .is_success()
            .then_some(())
    }
}
