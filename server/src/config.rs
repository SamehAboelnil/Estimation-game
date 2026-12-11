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
    /// Google OAuth client id (`GOOGLE_CLIENT_ID`); unset = Google sign-in refused.
    pub google_client_id: Option<String>,
    /// Header carrying the real client IP behind a trusted proxy (`TRUSTED_IP_HEADER`); unset = socket address.
    pub trusted_ip_header: Option<String>,
    /// Registrations per IP per hour (`REGISTER_LIMIT_PER_HOUR`, default 10).
    pub register_limit_per_hour: u32,
    /// Logins per email per 15 min (`LOGIN_LIMIT_PER_EMAIL`, default 10).
    pub login_limit_per_email: u32,
    /// Logins per IP per 15 min (`LOGIN_LIMIT_PER_IP`, default 60).
    pub login_limit_per_ip: u32,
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
            google_client_id: env::var("GOOGLE_CLIENT_ID").ok().filter(|v| !v.trim().is_empty()),
            trusted_ip_header: env::var("TRUSTED_IP_HEADER").ok().filter(|v| !v.trim().is_empty()),
            register_limit_per_hour: env_u32("REGISTER_LIMIT_PER_HOUR", 10),
            login_limit_per_email: env_u32("LOGIN_LIMIT_PER_EMAIL", 10),
            login_limit_per_ip: env_u32("LOGIN_LIMIT_PER_IP", 60),
        }
    }
}

/// Reads a number from the environment; a missing or bad value uses `default`.
fn env_u32(key: &str, default: u32) -> u32 {
    env::var(key).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(default)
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
            google_client_id: None,
            trusted_ip_header: None,
            register_limit_per_hour: 10,
            login_limit_per_email: 10,
            login_limit_per_ip: 60,
        }
    }
}
