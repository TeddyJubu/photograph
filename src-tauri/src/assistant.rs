//! Direct-provider AI proxy for the local co-editor.
//!
//! Requests are only made when the frontend explicitly invokes [`assist`].
//! API keys for the fixed cloud providers live in the macOS Keychain and are
//! never returned to the frontend, included in errors, or written to logs.
//! Local providers are limited to fixed loopback endpoints. Every error is a
//! fixed, user-safe message: raw provider bodies, transport errors, and secrets
//! are intentionally discarded.
//!
//! The `claude-code` and `codex` providers instead run that CLI on this Mac
//! with the account the user signed in to there; see [`cli`].

mod cli;

use std::time::{Duration, Instant};

use reqwest::header::{HeaderValue, ACCEPT, AUTHORIZATION};
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tokio::sync::watch;

const KEYRING_SERVICE: &str = "com.photograph.app";

const MAX_MODEL_BYTES: usize = 200;
const MAX_PROMPT_BYTES: usize = 64 * 1024;
const MAX_SYSTEM_BYTES: usize = 32 * 1024;
const MAX_HISTORY_MESSAGES: usize = 16;
const MAX_HISTORY_MESSAGE_BYTES: usize = 8 * 1024;
const MAX_HISTORY_TOTAL_BYTES: usize = 48 * 1024;
const MAX_JPEG_BASE64_BYTES: usize = 4 * 1024 * 1024;
const MAX_KEY_BYTES: usize = 4096;

const MAX_SSE_LINE_BYTES: usize = 1024 * 1024;
const MAX_SSE_EVENT_BYTES: usize = 1024 * 1024;
const MAX_SSE_STREAM_BYTES: usize = 8 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 512 * 1024;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_TIMEOUT: Duration = Duration::from_secs(60);
const SEND_TIMEOUT: Duration = Duration::from_secs(15);
const CHUNK_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_TOTAL_DURATION: Duration = Duration::from_secs(180);

const ERR_PROVIDER_UNSUPPORTED: &str = "That AI provider is not supported.";
const ERR_MODEL: &str = "That model name is not valid.";
const ERR_PROMPT: &str = "Enter a request for the AI.";
const ERR_PROMPT_TOO_LONG: &str = "The request is too long.";
const ERR_SYSTEM_TOO_LONG: &str = "The system instructions are too long.";
const ERR_HISTORY_INVALID: &str = "Conversation history is invalid.";
const ERR_PREVIEW: &str = "The photo preview is not a valid JPEG.";
const ERR_NO_KEY: &str = "No API key is saved for this provider.";
const ERR_KEY_READ: &str = "The saved API key could not be read.";
const ERR_KEY_WRITE: &str = "The API key could not be saved.";
const ERR_KEY_REMOVE: &str = "The API key could not be removed.";
const ERR_KEY_INVALID: &str = "Enter a valid API key.";
const ERR_KEY_HEADER: &str = "The saved API key is not valid.";
const ERR_LOCAL_NO_KEY: &str = "Local providers do not use a saved API key.";
const ERR_CLI_NO_KEY: &str = "This provider uses the CLI's own sign-in, not an API key.";
const ERR_CLIENT: &str = "Could not prepare the AI request.";
const ERR_CONNECTION: &str = "Could not connect to the AI provider.";
const ERR_CONNECTION_LOST: &str = "The connection to the AI provider was interrupted.";
const ERR_TIMEOUT: &str = "The AI provider took too long to respond.";
const ERR_AUTH: &str = "The AI provider rejected the API key.";
const ERR_NOT_FOUND: &str = "The selected model or endpoint was not found.";
const ERR_RATE_LIMIT: &str = "The AI provider is rate limiting requests. Try again shortly.";
const ERR_BAD_REQUEST: &str = "The AI provider could not accept this request.";
const ERR_UNAVAILABLE: &str = "The AI provider is temporarily unavailable.";
const ERR_PROVIDER: &str = "The AI provider returned an error.";
const ERR_UNEXPECTED_RESPONSE: &str = "The AI provider returned an unexpected response.";
const ERR_PROVIDER_REPORTED: &str = "The AI provider reported an error.";
const ERR_RESPONSE_TOO_LONG: &str = "The AI response was too long.";
const ERR_DELIVERY: &str = "The AI response could not be delivered to the window.";

/// Managed cancellation state. Bumping the watch generation cancels every
/// in-flight [`assist`] call; later calls subscribe at the new generation.
pub struct AssistantState {
    cancel: watch::Sender<u64>,
}

impl Default for AssistantState {
    fn default() -> Self {
        let (cancel, _) = watch::channel(0u64);
        Self { cancel }
    }
}

fn request_cancel(state: &AssistantState) {
    state.cancel.send_modify(|generation| {
        *generation = generation.wrapping_add(1);
    });
}

fn is_cancelled(cancel: &watch::Receiver<u64>, generation: u64) -> bool {
    *cancel.borrow() != generation
}

async fn wait_for_cancel(cancel: &mut watch::Receiver<u64>, generation: u64) {
    loop {
        if is_cancelled(cancel, generation) {
            return;
        }
        if cancel.changed().await.is_err() {
            return;
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Provider {
    Ollama,
    Studio,
    Mlx,
    Openai,
    Anthropic,
    Google,
    Meta,
    ClaudeCode,
    Codex,
}

impl Provider {
    fn parse(name: &str) -> Result<Self, String> {
        match name {
            "ollama" => Ok(Self::Ollama),
            "studio" => Ok(Self::Studio),
            "mlx" => Ok(Self::Mlx),
            "openai" => Ok(Self::Openai),
            "anthropic" => Ok(Self::Anthropic),
            "google" => Ok(Self::Google),
            "meta" => Ok(Self::Meta),
            "claude-code" => Ok(Self::ClaudeCode),
            "codex" => Ok(Self::Codex),
            _ => Err(ERR_PROVIDER_UNSUPPORTED.to_owned()),
        }
    }

    fn id(self) -> &'static str {
        match self {
            Self::Ollama => "ollama",
            Self::Studio => "studio",
            Self::Mlx => "mlx",
            Self::Openai => "openai",
            Self::Anthropic => "anthropic",
            Self::Google => "google",
            Self::Meta => "meta",
            Self::ClaudeCode => "claude-code",
            Self::Codex => "codex",
        }
    }

    fn is_local(self) -> bool {
        matches!(self, Self::Ollama | Self::Studio | Self::Mlx)
    }

    /// The installed CLI this provider runs, if it is a CLI provider.
    fn cli(self) -> Option<cli::Cli> {
        match self {
            Self::ClaudeCode => Some(cli::Cli::Claude),
            Self::Codex => Some(cli::Cli::Codex),
            _ => None,
        }
    }
}

fn validate_model(provider: Provider, model: &str) -> Result<(), String> {
    if model.is_empty() || model.len() > MAX_MODEL_BYTES {
        return Err(ERR_MODEL.to_owned());
    }
    let allow_slash = provider.is_local();
    let safe = model.bytes().all(|byte| {
        byte.is_ascii_alphanumeric()
            || matches!(byte, b'-' | b'_' | b'.' | b':')
            || (allow_slash && byte == b'/')
    });
    if !safe
        || model.starts_with('/')
        || model.ends_with('/')
        || model.contains("//")
        || model.contains("..")
    {
        return Err(ERR_MODEL.to_owned());
    }
    // A CLI model is an argument: it must not be readable as a flag.
    if provider.cli().is_some() && !model.as_bytes()[0].is_ascii_alphanumeric() {
        return Err(ERR_MODEL.to_owned());
    }
    if provider == Provider::Google
        && !model
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    {
        return Err(ERR_MODEL.to_owned());
    }
    Ok(())
}

fn validate_prompt(prompt: &str) -> Result<(), String> {
    if prompt.trim().is_empty() {
        return Err(ERR_PROMPT.to_owned());
    }
    if prompt.len() > MAX_PROMPT_BYTES {
        return Err(ERR_PROMPT_TOO_LONG.to_owned());
    }
    Ok(())
}

fn validate_system(system: &str) -> Result<(), String> {
    if system.len() > MAX_SYSTEM_BYTES {
        return Err(ERR_SYSTEM_TOO_LONG.to_owned());
    }
    Ok(())
}

fn parse_history(raw: Option<Vec<Value>>) -> Result<Vec<(String, String)>, String> {
    let Some(items) = raw else {
        return Ok(Vec::new());
    };
    if items.len() > MAX_HISTORY_MESSAGES {
        return Err(ERR_HISTORY_INVALID.to_owned());
    }
    let mut out = Vec::with_capacity(items.len());
    let mut total = 0usize;
    for item in items {
        let Some(obj) = item.as_object() else {
            return Err(ERR_HISTORY_INVALID.to_owned());
        };
        let Some(role) = obj.get("role").and_then(Value::as_str) else {
            return Err(ERR_HISTORY_INVALID.to_owned());
        };
        if role != "user" && role != "assistant" {
            return Err(ERR_HISTORY_INVALID.to_owned());
        }
        let Some(content) = obj.get("content").and_then(Value::as_str) else {
            return Err(ERR_HISTORY_INVALID.to_owned());
        };
        let trimmed = content.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_HISTORY_MESSAGE_BYTES {
            return Err(ERR_HISTORY_INVALID.to_owned());
        }
        total = total.saturating_add(trimmed.len());
        if total > MAX_HISTORY_TOTAL_BYTES {
            return Err(ERR_HISTORY_INVALID.to_owned());
        }
        out.push((role.to_owned(), trimmed.to_owned()));
    }
    Ok(out)
}

/// Ensures conversation history starts with a user turn and merges consecutive
/// same-role messages so providers with strict role alternation accept it.
fn normalize_history(history: &[(String, String)]) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::with_capacity(history.len());
    for (role, content) in history {
        if role != "user" && role != "assistant" {
            continue;
        }
        let trimmed = content.trim();
        if trimmed.is_empty() {
            continue;
        }
        if out.is_empty() && role == "assistant" {
            continue;
        }
        if let Some(last) = out.last_mut() {
            if last.0 == *role {
                last.1.push_str("\n\n");
                last.1.push_str(trimmed);
                continue;
            }
        }
        out.push((role.clone(), trimmed.to_owned()));
    }
    out
}

/// Accepts either no preview or a bare base64 JPEG preview (no data URL).
/// The frontend is responsible for downscaling the preview to 1280px.
fn validate_jpeg(jpeg: &str) -> Result<(), String> {
    if jpeg.is_empty() {
        return Ok(());
    }
    if jpeg.len() > MAX_JPEG_BASE64_BYTES
        || !jpeg.len().is_multiple_of(4)
        || !jpeg.starts_with("/9j/")
    {
        return Err(ERR_PREVIEW.to_owned());
    }
    let padding = if jpeg.ends_with("==") {
        2
    } else if jpeg.ends_with('=') {
        1
    } else {
        0
    };
    let body_len = jpeg.len() - padding;
    for (index, byte) in jpeg.bytes().enumerate() {
        let valid = if index < body_len {
            byte.is_ascii_alphanumeric() || byte == b'+' || byte == b'/'
        } else {
            byte == b'='
        };
        if !valid {
            return Err(ERR_PREVIEW.to_owned());
        }
    }
    Ok(())
}

fn validate_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > MAX_KEY_BYTES {
        return Err(ERR_KEY_INVALID.to_owned());
    }
    if key.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
        return Err(ERR_KEY_INVALID.to_owned());
    }
    Ok(())
}

fn endpoint(provider: Provider, model: &str) -> Result<String, String> {
    match provider {
        Provider::Ollama => Ok("http://127.0.0.1:11434/v1/chat/completions".to_owned()),
        Provider::Studio => Ok("http://127.0.0.1:1234/v1/chat/completions".to_owned()),
        Provider::Mlx => Ok("http://127.0.0.1:8080/v1/chat/completions".to_owned()),
        Provider::Openai => Ok("https://api.openai.com/v1/chat/completions".to_owned()),
        Provider::Meta => Ok("https://api.meta.ai/v1/chat/completions".to_owned()),
        Provider::Anthropic => Ok("https://api.anthropic.com/v1/messages".to_owned()),
        Provider::Google => {
            validate_model(Provider::Google, model)?;
            Ok(format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
            ))
        }
        Provider::ClaudeCode | Provider::Codex => Err(ERR_PROVIDER_UNSUPPORTED.to_owned()),
    }
}

fn build_payload(
    provider: Provider,
    model: &str,
    prompt: &str,
    system: &str,
    jpeg: &str,
    history: &[(String, String)],
) -> Result<Value, String> {
    let has_image = !jpeg.is_empty();
    let turns = normalize_history(history);
    match provider {
        Provider::Ollama | Provider::Studio | Provider::Mlx | Provider::Openai | Provider::Meta => {
            let user_content = if has_image {
                let mut image_url = json!({"url": format!("data:image/jpeg;base64,{jpeg}")});
                if provider == Provider::Openai {
                    image_url["detail"] = Value::String("high".to_owned());
                }
                json!([
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": image_url
                    }
                ])
            } else {
                Value::String(prompt.to_owned())
            };
            let mut messages = Vec::new();
            if !system.is_empty() {
                messages.push(json!({"role": "system", "content": system}));
            }
            for (role, content) in &turns {
                messages.push(json!({"role": role, "content": content}));
            }
            messages.push(json!({"role": "user", "content": user_content}));
            let mut body = json!({
                "model": model,
                "stream": true,
                "messages": messages
            });
            if provider == Provider::Meta {
                body["reasoning_effort"] = Value::String("low".to_owned());
            }
            Ok(body)
        }
        Provider::Anthropic => {
            let mut prior = turns;
            let current_prompt = if prior.last().is_some_and(|(role, _)| role == "user") {
                let (_, trailing) = prior.pop().unwrap();
                format!("{trailing}\n\n{prompt}")
            } else {
                prompt.to_owned()
            };
            let mut messages = Vec::with_capacity(prior.len() + 1);
            for (role, text) in prior {
                messages.push(json!({"role": role, "content": [{"type": "text", "text": text}]}));
            }
            let mut content = Vec::new();
            if has_image {
                content.push(json!({
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/jpeg",
                        "data": jpeg
                    }
                }));
            }
            content.push(json!({"type": "text", "text": current_prompt}));
            messages.push(json!({"role": "user", "content": content}));
            let mut body = json!({
                "model": model,
                "max_tokens": 2048,
                "stream": true,
                "messages": messages
            });
            if !system.is_empty() {
                body["system"] = Value::String(system.to_owned());
            }
            Ok(body)
        }
        Provider::Google => {
            let mut prior = turns;
            let current_prompt = if prior.last().is_some_and(|(role, _)| role == "user") {
                let (_, trailing) = prior.pop().unwrap();
                format!("{trailing}\n\n{prompt}")
            } else {
                prompt.to_owned()
            };
            let mut contents = Vec::with_capacity(prior.len() + 1);
            for (role, text) in prior {
                let gemini_role = if role == "assistant" { "model" } else { "user" };
                contents.push(json!({"role": gemini_role, "parts": [{"text": text}]}));
            }
            let mut parts = vec![json!({"text": current_prompt})];
            if has_image {
                parts.push(json!({
                    "inlineData": {"mimeType": "image/jpeg", "data": jpeg}
                }));
            }
            contents.push(json!({"role": "user", "parts": parts}));
            let mut body = json!({
                "contents": contents,
                "generationConfig": {"maxOutputTokens": 2048}
            });
            if !system.is_empty() {
                body["systemInstruction"] = json!({"parts": [{"text": system}]});
            }
            Ok(body)
        }
        Provider::ClaudeCode | Provider::Codex => Err(ERR_PROVIDER_UNSUPPORTED.to_owned()),
    }
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .tls_backend_rustls()
        .build()
        .map_err(|_| ERR_CLIENT.to_owned())
}

fn sensitive_header(value: &str) -> Result<HeaderValue, String> {
    let mut header = HeaderValue::from_str(value).map_err(|_| ERR_KEY_HEADER.to_owned())?;
    header.set_sensitive(true);
    Ok(header)
}

fn apply_auth(
    builder: reqwest::RequestBuilder,
    provider: Provider,
    key: Option<&str>,
) -> Result<reqwest::RequestBuilder, String> {
    match provider {
        Provider::Ollama | Provider::Studio | Provider::Mlx => Ok(builder),
        Provider::Openai | Provider::Meta => {
            let key = key.ok_or_else(|| ERR_NO_KEY.to_owned())?;
            Ok(builder.header(AUTHORIZATION, sensitive_header(&format!("Bearer {key}"))?))
        }
        Provider::Anthropic => {
            let key = key.ok_or_else(|| ERR_NO_KEY.to_owned())?;
            Ok(builder
                .header("x-api-key", sensitive_header(key)?)
                .header("anthropic-version", "2023-06-01"))
        }
        Provider::Google => {
            let key = key.ok_or_else(|| ERR_NO_KEY.to_owned())?;
            Ok(builder.header("x-goog-api-key", sensitive_header(key)?))
        }
        Provider::ClaudeCode | Provider::Codex => Err(ERR_PROVIDER_UNSUPPORTED.to_owned()),
    }
}

fn entry_for(provider: Provider) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, provider.id()).map_err(|_| ERR_KEY_READ.to_owned())
}

fn load_api_key(provider: Provider) -> Result<String, String> {
    let entry = entry_for(provider)?;
    match entry.get_password() {
        Ok(key) if !key.is_empty() => Ok(key),
        Ok(_) | Err(keyring::Error::NoEntry) => Err(ERR_NO_KEY.to_owned()),
        Err(_) => Err(ERR_KEY_READ.to_owned()),
    }
}

fn status_message(status: u16) -> &'static str {
    match status {
        401 | 403 => ERR_AUTH,
        404 => ERR_NOT_FOUND,
        429 => ERR_RATE_LIMIT,
        400 | 413 | 422 => ERR_BAD_REQUEST,
        500..=599 => ERR_UNAVAILABLE,
        _ => ERR_PROVIDER,
    }
}

fn is_event_stream(response: &reqwest::Response) -> bool {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| {
            value
                .trim()
                .to_ascii_lowercase()
                .starts_with("text/event-stream")
        })
        .unwrap_or(false)
}

fn remaining_until(deadline: Instant) -> Result<Duration, String> {
    deadline
        .checked_duration_since(Instant::now())
        .filter(|remaining| !remaining.is_zero())
        .ok_or_else(|| ERR_TIMEOUT.to_owned())
}

/// Incremental, bounded SSE parser. Bytes are buffered until a line ending, so
/// UTF-8 code points and CRLF pairs split across network chunks are handled
/// safely. Line, event, and total stream sizes are capped.
struct SseParser {
    line: Vec<u8>,
    data: String,
    has_data: bool,
    total_bytes: usize,
    max_line: usize,
    max_event: usize,
    max_total: usize,
}

impl SseParser {
    fn new() -> Self {
        Self::with_limits(
            MAX_SSE_LINE_BYTES,
            MAX_SSE_EVENT_BYTES,
            MAX_SSE_STREAM_BYTES,
        )
    }

    fn with_limits(max_line: usize, max_event: usize, max_total: usize) -> Self {
        Self {
            line: Vec::new(),
            data: String::new(),
            has_data: false,
            total_bytes: 0,
            max_line,
            max_event,
            max_total,
        }
    }

    fn push(&mut self, chunk: &[u8]) -> Result<Vec<String>, String> {
        if chunk.is_empty() {
            return Ok(Vec::new());
        }
        self.total_bytes = self
            .total_bytes
            .checked_add(chunk.len())
            .ok_or_else(|| ERR_RESPONSE_TOO_LONG.to_owned())?;
        if self.total_bytes > self.max_total {
            return Err(ERR_RESPONSE_TOO_LONG.to_owned());
        }
        let mut events = Vec::new();
        for &byte in chunk {
            if byte == b'\n' {
                self.finish_line(&mut events)?;
            } else {
                if self.line.len() >= self.max_line {
                    return Err(ERR_RESPONSE_TOO_LONG.to_owned());
                }
                self.line.push(byte);
            }
        }
        Ok(events)
    }

    fn finish(&mut self) -> Result<Vec<String>, String> {
        let mut events = Vec::new();
        if !self.line.is_empty() {
            self.finish_line(&mut events)?;
        }
        self.dispatch(&mut events);
        Ok(events)
    }

    fn finish_line(&mut self, events: &mut Vec<String>) -> Result<(), String> {
        let mut line = std::mem::take(&mut self.line);
        if line.last() == Some(&b'\r') {
            line.pop();
        }
        if let Ok(text) = std::str::from_utf8(&line) {
            self.process_line(text, events)?;
        }
        line.clear();
        self.line = line;
        Ok(())
    }

    fn process_line(&mut self, line: &str, events: &mut Vec<String>) -> Result<(), String> {
        if line.is_empty() {
            self.dispatch(events);
            return Ok(());
        }
        if line.starts_with(':') {
            return Ok(());
        }
        let (field, value) = match line.find(':') {
            Some(index) => {
                let field = &line[..index];
                let value = &line[index + 1..];
                (field, value.strip_prefix(' ').unwrap_or(value))
            }
            None => (line, ""),
        };
        if field == "data" {
            let new_len = self
                .data
                .len()
                .saturating_add(usize::from(self.has_data))
                .saturating_add(value.len());
            if new_len > self.max_event {
                return Err(ERR_RESPONSE_TOO_LONG.to_owned());
            }
            if self.has_data {
                self.data.push('\n');
            }
            self.data.push_str(value);
            self.has_data = true;
        }
        Ok(())
    }

    fn dispatch(&mut self, events: &mut Vec<String>) {
        if self.has_data {
            events.push(std::mem::take(&mut self.data));
            self.has_data = false;
        }
    }
}

enum EventOutcome {
    Deltas(Vec<String>),
    Done,
}

fn decode_sse_event(provider: Provider, data: &str) -> Result<EventOutcome, String> {
    let trimmed = data.trim();
    if trimmed.is_empty() {
        return Ok(EventOutcome::Deltas(Vec::new()));
    }
    if trimmed == "[DONE]" {
        return Ok(EventOutcome::Done);
    }
    let value: Value = match serde_json::from_str(trimmed) {
        Ok(value) => value,
        Err(_) => return Ok(EventOutcome::Deltas(Vec::new())),
    };
    if value.get("error").is_some_and(|error| !error.is_null())
        || value.get("type").and_then(Value::as_str) == Some("error")
    {
        return Err(ERR_PROVIDER_REPORTED.to_owned());
    }
    let mut deltas = Vec::new();
    match provider {
        Provider::Ollama | Provider::Studio | Provider::Mlx | Provider::Openai | Provider::Meta => {
            if let Some(text) = value
                .get("choices")
                .and_then(Value::as_array)
                .and_then(|choices| choices.first())
                .and_then(|choice| choice.get("delta"))
                .and_then(|delta| delta.get("content"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    deltas.push(text.to_owned());
                }
            }
        }
        Provider::Anthropic => {
            if value.get("type").and_then(Value::as_str) == Some("message_stop") {
                return Ok(EventOutcome::Done);
            }
            if let Some(text) = value
                .get("delta")
                .and_then(|delta| delta.get("text"))
                .and_then(Value::as_str)
            {
                if !text.is_empty() {
                    deltas.push(text.to_owned());
                }
            }
        }
        Provider::Google => {
            if let Some(parts) = value
                .get("candidates")
                .and_then(Value::as_array)
                .and_then(|candidates| candidates.first())
                .and_then(|candidate| candidate.get("content"))
                .and_then(|content| content.get("parts"))
                .and_then(Value::as_array)
            {
                for part in parts {
                    if let Some(text) = part.get("text").and_then(Value::as_str) {
                        if !text.is_empty() {
                            deltas.push(text.to_owned());
                        }
                    }
                }
            }
        }
        Provider::ClaudeCode | Provider::Codex => {}
    }
    Ok(EventOutcome::Deltas(deltas))
}

fn dispatch_events(
    provider: Provider,
    events: Vec<String>,
    stream: &Channel<String>,
    emitted_bytes: &mut usize,
    cancel: &watch::Receiver<u64>,
    generation: u64,
) -> Result<bool, String> {
    for data in events {
        if is_cancelled(cancel, generation) {
            return Ok(true);
        }
        match decode_sse_event(provider, &data)? {
            EventOutcome::Done => return Ok(true),
            EventOutcome::Deltas(deltas) => {
                for delta in deltas {
                    if delta.is_empty() {
                        continue;
                    }
                    if is_cancelled(cancel, generation) {
                        return Ok(true);
                    }
                    let next = emitted_bytes.saturating_add(delta.len());
                    if next > MAX_OUTPUT_BYTES {
                        return Err(ERR_RESPONSE_TOO_LONG.to_owned());
                    }
                    *emitted_bytes = next;
                    stream.send(delta).map_err(|_| ERR_DELIVERY.to_owned())?;
                }
            }
        }
    }
    Ok(false)
}

/// Streams a chat completion as plain text deltas over `stream`. The command
/// resolves `Ok(())` when the provider finishes or the request is cancelled.
#[tauri::command]
pub async fn assist(
    provider: String,
    model: String,
    prompt: String,
    system: String,
    jpeg: String,
    history: Option<Vec<Value>>,
    stream: tauri::ipc::Channel<String>,
    state: tauri::State<'_, AssistantState>,
) -> Result<(), String> {
    let mut cancel = state.cancel.subscribe();
    let generation = *cancel.borrow();
    let provider = Provider::parse(&provider)?;
    validate_model(provider, &model)?;
    validate_prompt(&prompt)?;
    validate_system(&system)?;
    validate_jpeg(&jpeg)?;
    let history = parse_history(history)?;
    if let Some(cli) = provider.cli() {
        let emit = |text: String| stream.send(text).map_err(|_| ());
        return cli::run(
            cli,
            &model,
            &prompt,
            &system,
            &jpeg,
            &history,
            emit,
            &mut cancel,
            generation,
        )
        .await;
    }
    let url = endpoint(provider, &model)?;
    let payload = build_payload(provider, &model, &prompt, &system, &jpeg, &history)?;
    let api_key = if provider.is_local() {
        None
    } else {
        Some(load_api_key(provider)?)
    };

    if is_cancelled(&cancel, generation) {
        return Ok(());
    }

    let client = build_client()?;
    let builder = client
        .post(url.as_str())
        .header(ACCEPT, "text/event-stream")
        .json(&payload);
    let builder = apply_auth(builder, provider, api_key.as_deref())?;
    let deadline = Instant::now() + MAX_TOTAL_DURATION;
    let send_budget = remaining_until(deadline)?.min(SEND_TIMEOUT);

    let response = tokio::select! {
        biased;
        _ = wait_for_cancel(&mut cancel, generation) => return Ok(()),
        result = tokio::time::timeout(send_budget, builder.send()) => result,
    };
    let mut response = match response {
        Ok(Ok(response)) => response,
        Ok(Err(_)) => return Err(ERR_CONNECTION.to_owned()),
        Err(_) => return Err(ERR_TIMEOUT.to_owned()),
    };

    if !response.status().is_success() {
        return Err(status_message(response.status().as_u16()).to_owned());
    }
    if !is_event_stream(&response) {
        return Err(ERR_UNEXPECTED_RESPONSE.to_owned());
    }

    let mut parser = SseParser::new();
    let mut emitted_bytes = 0usize;
    loop {
        let chunk_budget = remaining_until(deadline)?.min(CHUNK_TIMEOUT);
        let next = tokio::select! {
            biased;
            _ = wait_for_cancel(&mut cancel, generation) => return Ok(()),
            result = tokio::time::timeout(chunk_budget, response.chunk()) => result,
        };
        match next {
            Ok(Ok(Some(chunk))) => {
                let events = parser.push(&chunk)?;
                if dispatch_events(
                    provider,
                    events,
                    &stream,
                    &mut emitted_bytes,
                    &cancel,
                    generation,
                )? {
                    break;
                }
            }
            Ok(Ok(None)) => {
                let events = parser.finish()?;
                let _ = dispatch_events(
                    provider,
                    events,
                    &stream,
                    &mut emitted_bytes,
                    &cancel,
                    generation,
                )?;
                break;
            }
            Ok(Err(_)) => return Err(ERR_CONNECTION_LOST.to_owned()),
            Err(_) => return Err(ERR_TIMEOUT.to_owned()),
        }
    }
    Ok(())
}

/// Cancels any in-flight [`assist`] request. Safe to call when idle.
#[tauri::command]
pub fn cancel_assist(state: tauri::State<'_, AssistantState>) {
    request_cancel(&state);
}

/// Reports where a CLI provider's command is installed, or `None` when it
/// cannot be found. Never runs the CLI itself.
#[tauri::command]
pub async fn cli_status(provider: String) -> Result<Option<String>, String> {
    let cli = Provider::parse(&provider)?
        .cli()
        .ok_or_else(|| ERR_PROVIDER_UNSUPPORTED.to_owned())?;
    Ok(cli::locate(cli)
        .await
        .map(|path| path.to_string_lossy().into_owned()))
}

/// Reports whether a cloud provider has a saved API key. Local and CLI
/// providers need no key and report `false` without touching the Keychain.
#[tauri::command]
pub fn key_status(provider: String) -> Result<bool, String> {
    let provider = Provider::parse(&provider)?;
    if provider.is_local() || provider.cli().is_some() {
        return Ok(false);
    }
    let entry = entry_for(provider)?;
    match entry.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(_) => Err(ERR_KEY_READ.to_owned()),
    }
}

/// Saves a cloud provider API key in the macOS Keychain.
#[tauri::command]
pub fn store_key(provider: String, key: String) -> Result<(), String> {
    let provider = Provider::parse(&provider)?;
    if provider.is_local() {
        return Err(ERR_LOCAL_NO_KEY.to_owned());
    }
    if provider.cli().is_some() {
        return Err(ERR_CLI_NO_KEY.to_owned());
    }
    validate_key(&key)?;
    let entry = entry_for(provider)?;
    entry
        .set_password(&key)
        .map_err(|_| ERR_KEY_WRITE.to_owned())
}

/// Removes a cloud provider API key from the macOS Keychain. Removing a
/// missing key succeeds.
#[tauri::command]
pub fn remove_key(provider: String) -> Result<(), String> {
    let provider = Provider::parse(&provider)?;
    if provider.is_local() {
        return Err(ERR_LOCAL_NO_KEY.to_owned());
    }
    if provider.cli().is_some() {
        return Err(ERR_CLI_NO_KEY.to_owned());
    }
    let entry = entry_for(provider)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(ERR_KEY_REMOVE.to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn deltas(provider: Provider, data: &str) -> Vec<String> {
        match decode_sse_event(provider, data).unwrap() {
            EventOutcome::Deltas(deltas) => deltas,
            EventOutcome::Done => panic!("expected deltas"),
        }
    }

    fn is_done(provider: Provider, data: &str) -> bool {
        matches!(
            decode_sse_event(provider, data).unwrap(),
            EventOutcome::Done
        )
    }

    #[test]
    fn fixed_providers_and_endpoints() {
        for (name, expected) in [
            ("ollama", "http://127.0.0.1:11434/v1/chat/completions"),
            ("studio", "http://127.0.0.1:1234/v1/chat/completions"),
            ("mlx", "http://127.0.0.1:8080/v1/chat/completions"),
            ("openai", "https://api.openai.com/v1/chat/completions"),
            ("meta", "https://api.meta.ai/v1/chat/completions"),
            ("anthropic", "https://api.anthropic.com/v1/messages"),
        ] {
            let provider = Provider::parse(name).unwrap();
            assert_eq!(endpoint(provider, "test-model").unwrap(), expected);
            assert_eq!(provider.id(), name);
        }
        let google = Provider::parse("google").unwrap();
        assert_eq!(
            endpoint(google, "gemini-2.5-flash").unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
        );
        for bad in [
            "",
            "OPENAI",
            "openai ",
            "http://127.0.0.1:11434",
            "localhost",
        ] {
            assert_eq!(
                Provider::parse(bad).err().unwrap(),
                ERR_PROVIDER_UNSUPPORTED
            );
        }
    }

    #[test]
    fn model_validation_blocks_url_injection() {
        assert!(validate_model(Provider::Openai, "gpt-4o-mini").is_ok());
        assert!(validate_model(Provider::Meta, "muse-ember-1.1").is_ok());
        assert!(validate_model(Provider::Ollama, "llama3.2:3b").is_ok());
        assert!(validate_model(Provider::Ollama, "library/llama3").is_ok());
        assert!(validate_model(Provider::Google, "gemini-2.5-flash").is_ok());

        for bad in [
            "",
            "bad model",
            "bad\nmodel",
            "../secret",
            "a/b",
            "a//b",
            "a..b",
            "/leading",
            "trailing/",
            "a?b=c",
            "a#b",
        ] {
            assert!(validate_model(Provider::Openai, bad).is_err(), "{bad:?}");
        }
        assert!(validate_model(Provider::Google, "library/gemini").is_err());
        assert!(validate_model(Provider::Google, "gemini:latest").is_err());
        assert!(validate_model(Provider::Openai, &"a".repeat(MAX_MODEL_BYTES + 1)).is_err());
        assert!(endpoint(Provider::Google, "../other").is_err());
    }

    #[test]
    fn prompt_system_and_jpeg_validation() {
        assert!(validate_prompt("Warm the shadows").is_ok());
        assert_eq!(validate_prompt("").unwrap_err(), ERR_PROMPT);
        assert_eq!(validate_prompt(" \n\t ").unwrap_err(), ERR_PROMPT);
        assert_eq!(
            validate_prompt(&"x".repeat(MAX_PROMPT_BYTES + 1)).unwrap_err(),
            ERR_PROMPT_TOO_LONG
        );
        assert!(validate_system("").is_ok());
        assert_eq!(
            validate_system(&"x".repeat(MAX_SYSTEM_BYTES + 1)).unwrap_err(),
            ERR_SYSTEM_TOO_LONG
        );

        assert!(validate_jpeg("").is_ok());
        assert!(validate_jpeg("/9j/4A==").is_ok());
        assert!(validate_jpeg("/9j/4A=").is_err());
        assert!(validate_jpeg("data:image/jpeg;base64,/9j/4A==").is_err());
        assert!(validate_jpeg("/9j/4A==\n").is_err());
        assert!(validate_jpeg("AAAA").is_err());
        assert!(validate_jpeg("/9j/4A==AAAA").is_err());
        assert!(validate_jpeg("/9j/4 A=").is_err());
        let oversized = format!("/9j/{}", "A".repeat(MAX_JPEG_BASE64_BYTES));
        assert_eq!(validate_jpeg(&oversized).unwrap_err(), ERR_PREVIEW);
    }

    #[test]
    fn payloads_send_bare_base64_as_jpeg() {
        let openai = build_payload(
            Provider::Openai,
            "gpt-4o-mini",
            "Warm it",
            "Be brief",
            "/9j/4A==",
            &[],
        )
        .unwrap();
        assert_eq!(openai["model"], "gpt-4o-mini");
        assert_eq!(openai["stream"], true);
        assert_eq!(openai["messages"][0]["role"], "system");
        assert_eq!(openai["messages"][0]["content"], "Be brief");
        assert_eq!(openai["messages"][1]["content"][0]["text"], "Warm it");
        assert_eq!(
            openai["messages"][1]["content"][1]["image_url"]["url"],
            "data:image/jpeg;base64,/9j/4A=="
        );
        assert_eq!(
            openai["messages"][1]["content"][1]["image_url"]["detail"],
            "high"
        );

        let local = build_payload(Provider::Ollama, "llama3.2:3b", "Hi", "", "", &[]).unwrap();
        assert_eq!(local["messages"].as_array().unwrap().len(), 1);
        assert_eq!(local["messages"][0]["role"], "user");
        assert!(local["messages"][0]["content"].is_string());

        let meta = build_payload(
            Provider::Meta,
            "muse-ember-1.1",
            "Warm it",
            "Be brief",
            "/9j/4A==",
            &[],
        )
        .unwrap();
        assert_eq!(meta["model"], "muse-ember-1.1");
        assert_eq!(meta["stream"], true);
        assert_eq!(meta["reasoning_effort"], "low");
        assert_eq!(meta["messages"][0]["role"], "system");
        assert_eq!(meta["messages"][0]["content"], "Be brief");
        assert_eq!(meta["messages"][1]["content"][0]["text"], "Warm it");
        assert_eq!(
            meta["messages"][1]["content"][1]["image_url"]["url"],
            "data:image/jpeg;base64,/9j/4A=="
        );
        assert!(meta["messages"][1]["content"][1]["image_url"].get("detail").is_none());

        let anthropic = build_payload(
            Provider::Anthropic,
            "claude-sonnet",
            "Warm it",
            "Be brief",
            "/9j/4A==",
            &[],
        )
        .unwrap();
        assert_eq!(anthropic["max_tokens"], 2048);
        assert_eq!(anthropic["stream"], true);
        assert_eq!(anthropic["system"], "Be brief");
        assert_eq!(anthropic["messages"][0]["content"][0]["type"], "image");
        assert_eq!(
            anthropic["messages"][0]["content"][0]["source"]["media_type"],
            "image/jpeg"
        );
        assert_eq!(
            anthropic["messages"][0]["content"][0]["source"]["data"],
            "/9j/4A=="
        );
        assert_eq!(anthropic["messages"][0]["content"][1]["text"], "Warm it");

        let google = build_payload(
            Provider::Google,
            "gemini-2.5-flash",
            "Warm it",
            "Be brief",
            "/9j/4A==",
            &[],
        )
        .unwrap();
        assert_eq!(google["systemInstruction"]["parts"][0]["text"], "Be brief");
        assert_eq!(google["contents"][0]["parts"][0]["text"], "Warm it");
        assert_eq!(
            google["contents"][0]["parts"][1]["inlineData"]["mimeType"],
            "image/jpeg"
        );
        assert_eq!(
            google["contents"][0]["parts"][1]["inlineData"]["data"],
            "/9j/4A=="
        );
        assert_eq!(google["generationConfig"]["maxOutputTokens"], 2048);
    }

    #[test]
    fn history_validation_and_multiturn_payloads() {
        assert!(parse_history(None).unwrap().is_empty());
        assert!(parse_history(Some(vec![json!({"role": "system", "content": "nope"})])).is_err());
        assert!(parse_history(Some(vec![json!({"role": "user", "content": "   "})])).is_err());
        let too_many = vec![json!({"role": "user", "content": "hi"}); MAX_HISTORY_MESSAGES + 1];
        assert!(parse_history(Some(too_many)).is_err());

        let parsed = parse_history(Some(vec![
            json!({"role": "assistant", "content": "Ignored leading assistant"}),
            json!({"role": "user", "content": "Why is it flat?"}),
            json!({"role": "assistant", "content": "Low midtone contrast."}),
            json!({"role": "user", "content": "Brighten it slightly."}),
        ]))
        .unwrap();
        assert_eq!(parsed.len(), 4);

        let openai = build_payload(
            Provider::Openai,
            "gpt-4o-mini",
            "Warm it up too.",
            "Be brief",
            "/9j/4A==",
            &parsed,
        )
        .unwrap();
        assert_eq!(openai["messages"].as_array().unwrap().len(), 5);
        assert_eq!(openai["messages"][0]["role"], "system");
        assert_eq!(openai["messages"][1]["role"], "user");
        assert_eq!(openai["messages"][2]["role"], "assistant");
        assert_eq!(openai["messages"][3]["role"], "user");
        assert_eq!(openai["messages"][4]["role"], "user");

        let anthropic = build_payload(
            Provider::Anthropic,
            "claude-sonnet",
            "Warm it up too.",
            "Be brief",
            "/9j/4A==",
            &parsed,
        )
        .unwrap();
        assert_eq!(anthropic["messages"].as_array().unwrap().len(), 3);
        assert_eq!(anthropic["messages"][0]["role"], "user");
        assert_eq!(anthropic["messages"][1]["role"], "assistant");
        assert_eq!(anthropic["messages"][2]["role"], "user");
        assert_eq!(
            anthropic["messages"][2]["content"][1]["text"],
            "Brighten it slightly.\n\nWarm it up too."
        );

        let google = build_payload(
            Provider::Google,
            "gemini-2.5-flash",
            "Warm it up too.",
            "Be brief",
            "/9j/4A==",
            &parsed,
        )
        .unwrap();
        assert_eq!(google["contents"].as_array().unwrap().len(), 3);
        assert_eq!(google["contents"][0]["role"], "user");
        assert_eq!(google["contents"][1]["role"], "model");
        assert_eq!(google["contents"][2]["role"], "user");
        assert_eq!(
            google["contents"][2]["parts"][0]["text"],
            "Brighten it slightly.\n\nWarm it up too."
        );
    }

    #[test]
    fn sse_parser_handles_splits_crlf_comments_and_multiline_data() {
        let mut parser = SseParser::new();
        let mut events = Vec::new();
        let input = "data: {\"text\":\"café 😀\"}\r\n\r\n".as_bytes();
        for byte in input.chunks(1) {
            events.extend(parser.push(byte).unwrap());
        }
        events.extend(parser.finish().unwrap());
        assert_eq!(events.len(), 1);
        assert!(events[0].contains("café 😀"));

        let mut parser = SseParser::new();
        let mut events = parser
            .push(b": keepalive\nevent: message\nid: 1\ndata: first\ndata: second\n\n")
            .unwrap();
        assert_eq!(events, vec!["first\nsecond".to_owned()]);
        assert!(parser.push(b"data: tail").unwrap().is_empty());
        events = parser.finish().unwrap();
        assert_eq!(events, vec!["tail".to_owned()]);

        let mut parser = SseParser::new();
        assert!(parser.push(b"data: one\r").unwrap().is_empty());
        assert!(parser.push(b"\n\r").unwrap().is_empty());
        assert_eq!(parser.push(b"\n").unwrap(), vec!["one".to_owned()]);
    }

    #[test]
    fn sse_parser_is_bounded() {
        let mut parser = SseParser::with_limits(16, 16, 64);
        assert_eq!(
            parser.push(b"data: 01234567890123456789\n").unwrap_err(),
            ERR_RESPONSE_TOO_LONG
        );

        let mut parser = SseParser::with_limits(100, 8, 64);
        assert_eq!(
            parser.push(b"data: 123456789\n").unwrap_err(),
            ERR_RESPONSE_TOO_LONG
        );

        let mut parser = SseParser::with_limits(100, 100, 8);
        assert_eq!(
            parser.push(b"123456789").unwrap_err(),
            ERR_RESPONSE_TOO_LONG
        );
    }

    #[test]
    fn decodes_provider_deltas_and_sanitizes_errors() {
        assert_eq!(
            deltas(
                Provider::Openai,
                r#"{"choices":[{"delta":{"content":"Hello"}}]}"#
            ),
            vec!["Hello".to_owned()]
        );
        assert_eq!(
            deltas(
                Provider::Ollama,
                r#"{"choices":[{"delta":{"content":" local"}}]}"#
            ),
            vec![" local".to_owned()]
        );
        assert_eq!(
            deltas(
                Provider::Meta,
                r#"{"choices":[{"delta":{"content":" from Meta"}}]}"#
            ),
            vec![" from Meta".to_owned()]
        );
        assert!(is_done(Provider::Openai, "[DONE]"));
        assert!(is_done(Provider::Meta, "[DONE]"));
        assert_eq!(
            deltas(
                Provider::Anthropic,
                r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}"#
            ),
            vec!["Hi".to_owned()]
        );
        assert!(is_done(Provider::Anthropic, r#"{"type":"message_stop"}"#));
        assert_eq!(
            deltas(
                Provider::Google,
                r#"{"candidates":[{"content":{"parts":[{"text":"A"},{"text":"B"}]}}]}"#
            ),
            vec!["A".to_owned(), "B".to_owned()]
        );
        assert!(deltas(Provider::Openai, "not json").is_empty());
        assert!(deltas(Provider::Google, r#"{"candidates":[]}"#).is_empty());
        assert_eq!(
            deltas(
                Provider::Openai,
                r#"{"error":null,"choices":[{"delta":{"content":"ok"}}]}"#
            ),
            vec!["ok".to_owned()]
        );

        let error = decode_sse_event(
            Provider::Openai,
            r#"{"error":{"message":"raw body sk-secret"}}"#,
        )
        .err()
        .unwrap();
        assert_eq!(error, ERR_PROVIDER_REPORTED);
        assert!(!error.contains("sk-secret"));
        assert!(!error.contains("raw body"));

        let error = decode_sse_event(
            Provider::Anthropic,
            r#"{"type":"error","error":{"message":"secret detail"}}"#,
        )
        .err()
        .unwrap();
        assert_eq!(error, ERR_PROVIDER_REPORTED);
        assert!(!error.contains("secret detail"));
    }

    #[test]
    fn meta_uses_bearer_auth() {
        let client = build_client().unwrap();
        let url = endpoint(Provider::Meta, "muse-ember-1.1").unwrap();
        let request = apply_auth(client.post(url), Provider::Meta, Some("meta-test-key"))
            .unwrap()
            .build()
            .unwrap();
        assert_eq!(
            request
                .headers()
                .get(AUTHORIZATION)
                .unwrap()
                .to_str()
                .unwrap(),
            "Bearer meta-test-key"
        );
        assert_eq!(
            apply_auth(
                build_client()
                    .unwrap()
                    .post("https://api.meta.ai/v1/chat/completions"),
                Provider::Meta,
                None
            )
            .unwrap_err(),
            ERR_NO_KEY
        );
    }

    #[test]
    fn status_messages_are_fixed_and_sanitized() {
        assert_eq!(status_message(401), ERR_AUTH);
        assert_eq!(status_message(403), ERR_AUTH);
        assert_eq!(status_message(404), ERR_NOT_FOUND);
        assert_eq!(status_message(429), ERR_RATE_LIMIT);
        assert_eq!(status_message(400), ERR_BAD_REQUEST);
        assert_eq!(status_message(503), ERR_UNAVAILABLE);
        assert_eq!(status_message(418), ERR_PROVIDER);
        for status in [400, 401, 403, 404, 429, 500, 503, 418] {
            let message = status_message(status);
            assert!(!message.contains("body"));
            assert!(!message.contains("http"));
        }
    }

    #[test]
    fn key_validation_is_bounded() {
        assert!(validate_key("sk-test-123").is_ok());
        assert_eq!(validate_key("").unwrap_err(), ERR_KEY_INVALID);
        assert_eq!(validate_key("has space").unwrap_err(), ERR_KEY_INVALID);
        assert_eq!(validate_key("line\nbreak").unwrap_err(), ERR_KEY_INVALID);
        assert_eq!(
            validate_key(&"x".repeat(MAX_KEY_BYTES + 1)).unwrap_err(),
            ERR_KEY_INVALID
        );
    }

    #[test]
    fn local_providers_need_no_key_and_bad_providers_fail() {
        for name in ["ollama", "studio", "mlx"] {
            assert!(!key_status(name.to_owned()).unwrap());
            assert_eq!(
                store_key(name.to_owned(), "sk-test".to_owned()).unwrap_err(),
                ERR_LOCAL_NO_KEY
            );
            assert_eq!(remove_key(name.to_owned()).unwrap_err(), ERR_LOCAL_NO_KEY);
        }
        assert_eq!(
            key_status("unknown".to_owned()).unwrap_err(),
            ERR_PROVIDER_UNSUPPORTED
        );
        assert_eq!(
            store_key("unknown".to_owned(), "sk-test".to_owned()).unwrap_err(),
            ERR_PROVIDER_UNSUPPORTED
        );
        assert_eq!(
            remove_key("unknown".to_owned()).unwrap_err(),
            ERR_PROVIDER_UNSUPPORTED
        );
        // Invalid cloud keys are rejected before any Keychain entry is opened.
        assert_eq!(
            store_key("openai".to_owned(), "has space".to_owned()).unwrap_err(),
            ERR_KEY_INVALID
        );
    }

    #[test]
    fn cli_providers_need_no_key_and_reject_flag_models() {
        for name in ["claude-code", "codex"] {
            let provider = Provider::parse(name).unwrap();
            assert_eq!(provider.id(), name);
            assert!(provider.cli().is_some() && !provider.is_local());
            assert!(!key_status(name.to_owned()).unwrap());
            assert_eq!(
                store_key(name.to_owned(), "sk-test".to_owned()).unwrap_err(),
                ERR_CLI_NO_KEY
            );
            assert_eq!(remove_key(name.to_owned()).unwrap_err(), ERR_CLI_NO_KEY);
            assert!(validate_model(provider, "sonnet").is_ok());
            assert!(validate_model(provider, "gpt-5.5-codex").is_ok());
            for bad in ["-p", "--dangerously-skip-permissions", "_x", ".x", "a/b", "a b"] {
                assert!(validate_model(provider, bad).is_err(), "{bad:?}");
            }
        }
        assert!(Provider::parse("openai").unwrap().cli().is_none());
    }

    #[tokio::test]
    async fn cancellation_bumps_generation_without_cancelling_future_runs() {
        let state = AssistantState::default();
        let mut receiver = state.cancel.subscribe();
        let generation = *receiver.borrow();
        assert!(!is_cancelled(&receiver, generation));

        request_cancel(&state);
        assert!(is_cancelled(&receiver, generation));
        tokio::time::timeout(
            Duration::from_millis(100),
            wait_for_cancel(&mut receiver, generation),
        )
        .await
        .unwrap();

        let next = state.cancel.subscribe();
        let next_generation = *next.borrow();
        assert!(!is_cancelled(&next, next_generation));
    }
}
