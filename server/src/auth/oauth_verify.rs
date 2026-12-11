//! Verification of Google ID tokens (RS256, Google's published keys).
//!
//! Fails closed: any problem (bad signature, wrong issuer or audience, expired,
//! unknown key, keys unreachable) is a refusal. There is no raw-token fallback.
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

/// Where Google publishes its signing keys.
pub const GOOGLE_JWKS_URL: &str = "https://www.googleapis.com/oauth2/v3/certs";
/// How long fetched keys are used before the next fetch.
const KEY_TTL: Duration = Duration::from_secs(3600);
/// Minimum gap between fetches, so a forged `kid` cannot make us hammer Google.
const MIN_REFETCH: Duration = Duration::from_secs(60);
/// Network timeout for the key fetch.
const FETCH_TIMEOUT: Duration = Duration::from_secs(5);

/// Why a token was refused.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum VerifyError {
    /// No Google client id is configured, so Google sign-in is off.
    #[error("google sign-in is not configured")]
    NotConfigured,
    /// The token is malformed, unsigned, badly signed, expired, or for another audience/issuer.
    #[error("invalid id token")]
    Invalid,
    /// The signing key is unknown and Google's keys could not be fetched.
    #[error("signing keys unavailable")]
    KeysUnavailable,
}

/// The claims we use from a verified token.
#[derive(Debug, Clone)]
pub struct GoogleIdentity {
    /// Stable Google account id.
    pub sub: String,
    /// Email, only when Google marks it verified.
    pub email: Option<String>,
    /// Display name.
    pub name: Option<String>,
    /// Picture URL.
    pub picture: Option<String>,
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
    email: Option<String>,
    #[serde(default)]
    email_verified: Option<serde_json::Value>,
    name: Option<String>,
    picture: Option<String>,
}

struct Cache {
    keys: Vec<(String, DecodingKey)>,
    fetched: Option<Instant>,
    attempted: Option<Instant>,
}

/// Verifies Google ID tokens against a cached key set.
pub struct GoogleVerifier {
    client_id: Option<String>,
    /// `None` = never fetch (tests use preloaded keys).
    jwks_url: Option<String>,
    cache: RwLock<Cache>,
    http: reqwest::Client,
}

impl GoogleVerifier {
    /// Production verifier: keys come from Google; `None` client id refuses every token.
    pub fn new(client_id: Option<String>) -> Self {
        Self::build(client_id, Some(GOOGLE_JWKS_URL.to_string()), Vec::new())
    }

    /// A verifier that never touches the network and trusts only `keys` (`(kid, key)`).
    pub fn with_static_keys(client_id: Option<String>, keys: Vec<(String, DecodingKey)>) -> Self {
        Self::build(client_id, None, keys)
    }

    fn build(client_id: Option<String>, jwks_url: Option<String>, keys: Vec<(String, DecodingKey)>) -> Self {
        let fetched = if jwks_url.is_none() { Some(Instant::now()) } else { None };
        Self {
            client_id: client_id.filter(|c| !c.is_empty()),
            jwks_url,
            cache: RwLock::new(Cache { keys, fetched, attempted: None }),
            http: reqwest::Client::new(),
        }
    }

    /// True when a client id is set.
    pub fn is_configured(&self) -> bool {
        self.client_id.is_some()
    }

    /// Verifies `token` and returns the identity inside it.
    pub async fn verify(&self, token: &str) -> Result<GoogleIdentity, VerifyError> {
        let client_id = self.client_id.as_deref().ok_or(VerifyError::NotConfigured)?;
        let header = decode_header(token).map_err(|_| VerifyError::Invalid)?;
        if header.alg != Algorithm::RS256 {
            return Err(VerifyError::Invalid);
        }
        let kid = header.kid.ok_or(VerifyError::Invalid)?;
        let key = self.key_for(&kid).await?;

        let mut v = Validation::new(Algorithm::RS256);
        v.set_audience(&[client_id]);
        v.set_issuer(&["https://accounts.google.com", "accounts.google.com"]);
        v.set_required_spec_claims(&["exp", "aud", "iss", "sub"]);
        let data = decode::<Claims>(token, &key, &v).map_err(|_| VerifyError::Invalid)?;
        let c = data.claims;
        if c.sub.is_empty() {
            return Err(VerifyError::Invalid);
        }
        let verified = match &c.email_verified {
            Some(serde_json::Value::Bool(b)) => *b,
            Some(serde_json::Value::String(s)) => s == "true",
            _ => false,
        };
        Ok(GoogleIdentity {
            sub: c.sub,
            email: c.email.filter(|_| verified),
            name: c.name,
            picture: c.picture,
        })
    }

    async fn key_for(&self, kid: &str) -> Result<DecodingKey, VerifyError> {
        {
            let cache = self.cache.read().await;
            let fresh = cache.fetched.is_some_and(|t| t.elapsed() < KEY_TTL);
            if let Some((_, k)) = cache.keys.iter().find(|(id, _)| id == kid) {
                if fresh || self.jwks_url.is_none() {
                    return Ok(k.clone());
                }
            }
            if self.jwks_url.is_none() {
                return Err(VerifyError::Invalid);
            }
        }
        // Stale cache or unknown kid: refetch, but not more than once a minute.
        // The lock is held only to take the once-a-minute turn and to store the result, never across the fetch.
        let my_turn = {
            let mut cache = self.cache.write().await;
            let recent = cache.attempted.is_some_and(|t| t.elapsed() < MIN_REFETCH);
            if !recent {
                cache.attempted = Some(Instant::now());
            }
            !recent
        };
        if my_turn {
            match self.fetch().await {
                Ok(keys) => {
                    let mut cache = self.cache.write().await;
                    cache.keys = keys;
                    cache.fetched = Some(Instant::now());
                }
                Err(e) => {
                    tracing::warn!("google key fetch failed: {e}");
                    if self.cache.read().await.keys.is_empty() {
                        return Err(VerifyError::KeysUnavailable);
                    }
                }
            }
        }
        let cache = self.cache.read().await;
        cache
            .keys
            .iter()
            .find(|(id, _)| id == kid)
            .map(|(_, k)| k.clone())
            .ok_or(VerifyError::Invalid)
    }

    async fn fetch(&self) -> Result<Vec<(String, DecodingKey)>, String> {
        let url = self.jwks_url.as_deref().ok_or("no url")?;
        let set: JwkSet = self
            .http
            .get(url)
            .timeout(FETCH_TIMEOUT)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        let keys: Vec<_> = set
            .keys
            .iter()
            .filter_map(|j| {
                let kid = j.common.key_id.clone()?;
                DecodingKey::from_jwk(j).ok().map(|k| (kid, k))
            })
            .collect();
        if keys.is_empty() {
            return Err("empty key set".into());
        }
        Ok(keys)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{encode, EncodingKey, Header};
    use serde_json::json;

    const GOOD_PRIV: &str = include_str!("../../tests/fixtures/oauth_test_good.pem");
    const GOOD_PUB: &str = include_str!("../../tests/fixtures/oauth_test_good.pub.pem");
    const OTHER_PRIV: &str = include_str!("../../tests/fixtures/oauth_test_other.pem");
    const AUD: &str = "test-client.apps.googleusercontent.com";

    fn now() -> u64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs()
    }

    fn mint(priv_pem: &str, kid: Option<&str>, aud: &str, iss: &str, exp: u64) -> String {
        let mut h = Header::new(Algorithm::RS256);
        h.kid = kid.map(str::to_string);
        let claims = json!({"sub":"123","aud":aud,"iss":iss,"exp":exp,
            "email":"a@b.c","email_verified":true,"name":"N"});
        encode(&h, &claims, &EncodingKey::from_rsa_pem(priv_pem.as_bytes()).unwrap()).unwrap()
    }

    fn verifier(client: Option<&str>) -> GoogleVerifier {
        let key = DecodingKey::from_rsa_pem(GOOD_PUB.as_bytes()).unwrap();
        GoogleVerifier::with_static_keys(client.map(str::to_string), vec![("k1".into(), key)])
    }

    #[tokio::test]
    async fn good_token_passes_and_email_is_kept_only_when_verified() {
        let v = verifier(Some(AUD));
        let t = mint(GOOD_PRIV, Some("k1"), AUD, "https://accounts.google.com", now() + 600);
        let id = v.verify(&t).await.unwrap();
        assert_eq!(id.sub, "123");
        assert_eq!(id.email.as_deref(), Some("a@b.c"));
        let mut h = Header::new(Algorithm::RS256);
        h.kid = Some("k1".into());
        let c = json!({"sub":"1","aud":AUD,"iss":"accounts.google.com","exp":now()+600,"email":"x@y.z"});
        let t = encode(&h, &c, &EncodingKey::from_rsa_pem(GOOD_PRIV.as_bytes()).unwrap()).unwrap();
        assert_eq!(v.verify(&t).await.unwrap().email, None);
    }

    #[tokio::test]
    async fn refusals() {
        let v = verifier(Some(AUD));
        let iss = "https://accounts.google.com";
        let bad = [
            mint(GOOD_PRIV, Some("k1"), "other-aud", iss, now() + 600),
            mint(GOOD_PRIV, Some("k1"), AUD, "https://evil.example", now() + 600),
            mint(GOOD_PRIV, Some("k1"), AUD, iss, now() - 3600),
            mint(OTHER_PRIV, Some("k1"), AUD, iss, now() + 600),
            mint(GOOD_PRIV, Some("unknown"), AUD, iss, now() + 600),
            mint(GOOD_PRIV, None, AUD, iss, now() + 600),
            "google-test-123".to_string(),
            // unsigned (alg none)
            "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxIn0.".to_string(),
        ];
        for t in bad {
            assert_eq!(v.verify(&t).await.unwrap_err(), VerifyError::Invalid, "{t}");
        }
    }

    #[tokio::test]
    async fn hs256_signed_with_public_key_is_refused() {
        let v = verifier(Some(AUD));
        let claims = json!({"sub":"1","aud":AUD,"iss":"accounts.google.com","exp":now()+600});
        let mut h = Header::new(Algorithm::HS256);
        h.kid = Some("k1".into());
        let t = encode(&h, &claims, &EncodingKey::from_secret(GOOD_PUB.as_bytes())).unwrap();
        assert_eq!(v.verify(&t).await.unwrap_err(), VerifyError::Invalid);
    }

    #[tokio::test]
    async fn no_client_id_refuses_everything() {
        let v = verifier(None);
        let t = mint(GOOD_PRIV, Some("k1"), AUD, "https://accounts.google.com", now() + 600);
        assert_eq!(v.verify(&t).await.unwrap_err(), VerifyError::NotConfigured);
        assert!(!v.is_configured());
    }
}
