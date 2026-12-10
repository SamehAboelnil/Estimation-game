//! HTTP host for the LLM tie-break. The prompt and the reply parser are pure and live in
//! `policy.rs` (`llm_prompt`, `llm_choice`); this file only moves bytes.
use game_core::ai::sameh::{llm_choice, llm_prompt, Scored, LLM_SYSTEM};
use game_core::PlayerView;
use std::time::{Duration, Instant};

/// Counters for the LLM role.
#[derive(Default, Clone, Debug)]
pub struct LlmStats {
    /// Requests sent.
    pub calls: u32,
    /// Replies that named one offered option.
    pub valid: u32,
    /// Valid replies that differ from the search's own choice.
    pub changed: u32,
    /// Total latency.
    pub ms: u128,
}

/// A local OpenAI-compatible chat endpoint.
pub struct Llm {
    /// Chat URL.
    pub url: String,
    /// Model name.
    pub model: String,
}

impl Llm {
    /// Waits for `/health` (up to 120 s).
    pub fn wait_ready(&self) -> Result<(), String> {
        let health = self.url.trim_end_matches("/v1/chat/completions").to_string() + "/health";
        for _ in 0..60 {
            if ureq::get(&health).timeout(Duration::from_secs(2)).call().is_ok() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_secs(2));
        }
        Err(format!("model server not ready at {health}"))
    }

    /// Index into `options` the model chose, or `None` for no valid answer.
    pub fn pick(&self, view: &PlayerView, options: &[Scored], stats: &mut LlmStats) -> Option<usize> {
        let started = Instant::now();
        stats.calls += 1;
        let body = serde_json::json!({
            "model": self.model, "temperature": 0.0, "max_tokens": 6,
            "messages": [{"role": "system", "content": LLM_SYSTEM}, {"role": "user", "content": llm_prompt(view, options)}]
        });
        let text = ureq::post(&self.url)
            .timeout(Duration::from_secs(30))
            .send_json(body)
            .ok()
            .and_then(|r| r.into_json::<serde_json::Value>().ok())
            .and_then(|j| j["choices"][0]["message"]["content"].as_str().map(str::to_string));
        stats.ms += started.elapsed().as_millis();
        let idx = text.and_then(|t| llm_choice(&t, options.len()));
        if idx.is_some() {
            stats.valid += 1;
        }
        idx
    }
}
