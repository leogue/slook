//! Server-side S3 transport. Never log request URLs: they contain SigV4 authorization.
use reqwest::{Client, Url, redirect::Policy};
use rusty_s3::{
    Bucket, Credentials, S3Action, UrlStyle,
    actions::{CompleteMultipartUploadResponse, CreateMultipartUpload, ListParts},
};
use sha2::{Digest, Sha256};
use std::{env, time::Duration};
use uuid::Uuid;

const TTL: Duration = Duration::from_secs(60);
/// Files up to this size are read whole into memory; larger ones are streamed.
pub(crate) const BUFFERED: i32 = 8388608;
/// Each part of a file sent in parts, except the last one, has exactly this size.
pub(crate) const PART: i32 = 8388608;
/// Long transfers: reading back a whole file or serving it to a slow reader.
const LONG: Duration = Duration::from_secs(3600);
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
            || !(1..=BUFFERED).contains(&size)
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
    /// Opens a file of the given size for streaming. The caller checks its digest.
    pub(crate) async fn open(&self, org: Uuid, id: Uuid, size: i32) -> Option<reqwest::Response> {
        let url = self
            .bucket
            .get_object(Some(&self.credentials), &key(org, id))
            .sign(TTL);
        let response = self.http.get(url).timeout(LONG).send().await.ok()?;
        (response.status() == 200 && response.content_length() == Some(size as u64))
            .then_some(response)
    }
    /// Reads a whole file back: its SHA-256 and its first bytes, if it has the expected size.
    pub(crate) async fn fingerprint(
        &self,
        org: Uuid,
        id: Uuid,
        size: i32,
    ) -> Option<(Vec<u8>, Vec<u8>)> {
        let mut response = self.open(org, id, size).await?;
        let (mut hasher, mut start, mut seen) = (Sha256::new(), Vec::new(), 0usize);
        while let Some(chunk) = response.chunk().await.ok()? {
            seen += chunk.len();
            if seen > size as usize {
                return None;
            }
            if start.len() < 4096 {
                start.extend_from_slice(&chunk[..chunk.len().min(4096 - start.len())]);
            }
            hasher.update(&chunk);
        }
        (seen == size as usize).then(|| (hasher.finalize().to_vec(), start))
    }
    pub(crate) async fn create_upload(&self, org: Uuid, id: Uuid) -> Option<String> {
        let object = key(org, id);
        let url = self
            .bucket
            .create_multipart_upload(Some(&self.credentials), &object)
            .sign(TTL);
        let response = self.http.post(url).send().await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        let text = response.text().await.ok()?;
        let created = CreateMultipartUpload::parse_response(&text).ok()?;
        Some(created.upload_id().to_owned())
    }
    pub(crate) async fn upload_part(
        &self,
        org: Uuid,
        id: Uuid,
        upload: &str,
        part: u16,
        data: axum::body::Bytes,
    ) -> Option<()> {
        let object = key(org, id);
        let url = self
            .bucket
            .upload_part(Some(&self.credentials), &object, part, upload)
            .sign(TTL);
        let response = self
            .http
            .put(url)
            .timeout(Duration::from_secs(120))
            .body(data)
            .send()
            .await
            .ok()?;
        response.status().is_success().then_some(())
    }
    /// The parts S3 holds, by number: each with its entity tag and size.
    pub(crate) async fn parts(
        &self,
        org: Uuid,
        id: Uuid,
        upload: &str,
    ) -> Option<Vec<(u16, String, u64)>> {
        let object = key(org, id);
        let mut action = self
            .bucket
            .list_parts(Some(&self.credentials), &object, upload);
        action.set_max_parts(1000);
        let response = self.http.get(action.sign(TTL)).send().await.ok()?;
        if response.status() != 200 {
            return None;
        }
        let listed = ListParts::parse_response(&response.text().await.ok()?).ok()?;
        // A file has at most 128 parts, well under one listing.
        Some(
            listed
                .parts
                .into_iter()
                .map(|part| (part.number, part.etag, part.size))
                .collect(),
        )
    }
    pub(crate) async fn complete_upload(
        &self,
        org: Uuid,
        id: Uuid,
        upload: &str,
        etags: &[String],
    ) -> Option<()> {
        let object = key(org, id);
        let action = self.bucket.complete_multipart_upload(
            Some(&self.credentials),
            &object,
            upload,
            etags.iter().map(String::as_str),
        );
        let url = action.sign(TTL);
        let response = self
            .http
            .post(url)
            .timeout(Duration::from_secs(600))
            .body(action.body())
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        // S3 can answer 200 and still fail: only a completion result counts.
        CompleteMultipartUploadResponse::parse(&response.text().await.ok()?).ok()?;
        Some(())
    }
    /// Gives up an upload. One already completed or aborted is gone too.
    pub(crate) async fn abort_upload(&self, org: Uuid, id: Uuid, upload: &str) -> Option<()> {
        let object = key(org, id);
        let url = self
            .bucket
            .abort_multipart_upload(Some(&self.credentials), &object, upload)
            .sign(TTL);
        let status = self.http.delete(url).send().await.ok()?.status();
        (status.is_success() || status == 404).then_some(())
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
