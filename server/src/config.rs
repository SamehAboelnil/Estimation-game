use std::env;

/// Server configuration loaded from environment variables.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub redis_url: String,
    pub jwt_secret: String,
    pub jwt_expiry_seconds: u64,
    pub refresh_token_expiry_days: u64,
    /// Optional — only needed in Phase 4.
    #[allow(dead_code)]
    pub revenuecat_api_key: String,
    /// Optional — only needed in Phase 5.
    #[allow(dead_code)]
    pub fcm_server_key: String,
    pub port: u16,
    /// Bearer token for `GET /metrics`; the endpoint is disabled when unset.
    pub metrics_token: Option<String>,
    /// File that receives SamehTheBot's online game records (`SAMEH_HISTORY_FILE`); unset = off.
    pub sameh_history_file: Option<String>,
}

impl Config {
    /// Loads configuration from environment. Panics on missing required vars.
    pub fn from_env() -> Self {
        Self {
            database_url: required("DATABASE_URL"),
            redis_url: required("REDIS_URL"),
            jwt_secret: required("JWT_SECRET"),
            jwt_expiry_seconds: required("JWT_EXPIRY_SECONDS")
                .parse()
                .expect("JWT_EXPIRY_SECONDS must be a number"),
            refresh_token_expiry_days: required("REFRESH_TOKEN_EXPIRY_DAYS")
                .parse()
                .expect("REFRESH_TOKEN_EXPIRY_DAYS must be a number"),
            revenuecat_api_key: env::var("REVENUECAT_API_KEY").unwrap_or_default(),
            fcm_server_key: env::var("FCM_SERVER_KEY").unwrap_or_default(),
            port: env::var("PORT")
                .unwrap_or_else(|_| "8080".into())
                .parse()
                .expect("PORT must be a number"),
            metrics_token: env::var("METRICS_TOKEN").ok().filter(|t| !t.is_empty()),
            sameh_history_file: env::var("SAMEH_HISTORY_FILE").ok().filter(|p| !p.is_empty()),
        }
    }
}

fn required(key: &str) -> String {
    env::var(key).unwrap_or_else(|_| panic!("Missing required env var: {key}"))
}

#[cfg(test)]
impl Config {
    /// Returns a dummy config suitable for tests that don't touch the DB or Redis.
    pub fn test_default() -> Self {
        Self {
            database_url: "postgresql://test:test@localhost/test_estimation".into(),
            redis_url: "redis://localhost:6379".into(),
            jwt_secret: "test-secret-that-is-at-least-32-bytes!!".into(),
            jwt_expiry_seconds: 900,
            refresh_token_expiry_days: 30,
            revenuecat_api_key: String::new(),
            fcm_server_key: String::new(),
            port: 8080,
            metrics_token: None,
            sameh_history_file: None,
        }
    }
}
