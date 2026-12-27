//! Assistant requests through a coding-agent CLI installed on this Mac
//! (Claude Code or Codex), using the account the user signed in to there.
//! No API key is read or stored by this app.
//!
//! The CLI runs with no tools, no MCP servers and no project context: in an
//! empty temporary directory, with the prompt and preview passed on stdin (or
//! as a temporary file for Codex's `--image`). Arguments are passed directly,
//! never through a shell. Errors are fixed, user-safe messages; the CLI's own
//! stderr is discarded.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::watch;

use super::{
    wait_for_cancel, ERR_DELIVERY, ERR_NOT_FOUND, ERR_RATE_LIMIT, ERR_RESPONSE_TOO_LONG,
    ERR_TIMEOUT, MAX_OUTPUT_BYTES, MAX_SSE_LINE_BYTES, MAX_SSE_STREAM_BYTES, MAX_TOTAL_DURATION,
};

const ERR_CLI_START: &str = "The CLI could not be started.";
const ERR_CLI_WORKDIR: &str = "Could not prepare a working folder for the CLI.";
const ERR_CLI_SIGN_IN: &str = "The CLI is not signed in. Run it once in Terminal to sign in.";
/// Model names the user can pick to let the CLI use its own configured model.
pub const DEFAULT_MODEL: &str = "default";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cli {
    Claude,
    Codex,
}

impl Cli {
    pub fn binary(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Claude => "Claude Code",
            Self::Codex => "Codex",
        }
    }

    pub fn missing(self) -> String {
        format!(
            "The {} CLI was not found. Install it and sign in from Terminal, then try again.",
            self.name()
        )
    }

    fn failed(self) -> String {
        format!(
            "The {} CLI returned an error. Check that it works and is signed in from Terminal.",
            self.name()
        )
    }
}

// ---------------------------------------------------------------- locating

/// Directories a GUI app does not have on its PATH but CLIs are usually
/// installed in. Checked before asking the login shell.
fn candidate_dirs(home: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = home {
        for rel in [
            ".local/bin",
            ".claude/local",
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
            "Library/pnpm",
            ".cargo/bin",
        ] {
            dirs.push(home.join(rel));
        }
    }
    dirs.push(PathBuf::from("/opt/homebrew/bin"));
    dirs.push(PathBuf::from("/usr/local/bin"));
    dirs
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path)
            .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        path.is_file()
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Finds the CLI on PATH, in the usual install folders, and finally through
/// the user's login shell (which sees nvm, asdf and shell-profile PATHs).
pub async fn locate(cli: Cli) -> Option<PathBuf> {
    let name = cli.binary();
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let candidate = dir.join(name);
            if is_executable(&candidate) {
                return Some(candidate);
            }
        }
    }
    for dir in candidate_dirs(home_dir().as_deref()) {
        let candidate = dir.join(name);
        if is_executable(&candidate) {
            return Some(candidate);
        }
    }
    login_shell_lookup(name).await
}

async fn login_shell_lookup(name: &str) -> Option<PathBuf> {
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/zsh".into());
    // `name` is one of two fixed literals, never user input.
    let mut command = Command::new(shell);
    command
        .args(["-ilc", &format!("command -v {name}")])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(5), command.output())
        .await
        .ok()?
        .ok()?;
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with('/') && line.ends_with(name))
        .map(PathBuf::from)
        .filter(|path| is_executable(path))
}

/// PATH for the child: the CLI's own folder first (npm installs need the
/// `node` beside them), then the usual install folders, then the app's PATH.
fn child_path(binary: &Path) -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(parent) = binary.parent() {
        dirs.push(parent.to_path_buf());
    }
    dirs.extend(candidate_dirs(home_dir().as_deref()));
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    for fallback in ["/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
        dirs.push(PathBuf::from(fallback));
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

// ---------------------------------------------------------------- requests

/// A private, empty folder the CLI runs in; removed when dropped.
struct Workdir(PathBuf);

impl Workdir {
    fn create() -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "photograph-assist-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir(&dir).map_err(|_| ERR_CLI_WORKDIR.to_owned())?;
        Ok(Self(dir))
    }
}

impl Drop for Workdir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Decodes base64 that `validate_jpeg` has already checked.
fn decode_base64(input: &str) -> Option<Vec<u8>> {
    fn value(byte: u8) -> Option<u32> {
        Some(match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        } as u32)
    }
    let bytes = input.trim_end_matches('=').as_bytes();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut acc = 0u32;
        for (i, &byte) in chunk.iter().enumerate() {
            acc |= value(byte)? << (18 - 6 * i);
        }
        let produced = match chunk.len() {
            4 => 3,
            3 => 2,
            2 => 1,
            _ => return None,
        };
        for i in 0..produced {
            out.push((acc >> (16 - 8 * i)) as u8);
        }
    }
    Some(out)
}

/// Arguments for the CLI. The model is validated by the caller; `default`
/// leaves the choice to the CLI's own configuration.
fn build_args(cli: Cli, model: &str, system: &str, image: Option<&Path>) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    match cli {
        Cli::Claude => {
            args.extend(
                [
                    "-p",
                    "--input-format",
                    "stream-json",
                    "--output-format",
                    "stream-json",
                    "--verbose",
                    "--include-partial-messages",
                    "--tools",
                    "",
                    "--strict-mcp-config",
                    "--setting-sources",
                    "",
                    "--disable-slash-commands",
                    "--no-session-persistence",
                    "--max-turns",
                    "1",
                ]
                .map(String::from),
            );
            if model != DEFAULT_MODEL {
                args.extend(["--model".to_owned(), model.to_owned()]);
            }
            if !system.is_empty() {
                args.extend(["--system-prompt".to_owned(), system.to_owned()]);
            }
        }
        Cli::Codex => {
            args.extend(
                ["exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only"]
                    .map(String::from),
            );
            if model != DEFAULT_MODEL {
                args.extend(["--model".to_owned(), model.to_owned()]);
            }
            // Last, so nothing after it is read as another image. With no
            // prompt argument, `codex exec` reads the prompt from stdin.
            if let Some(image) = image {
                args.extend(["--image".to_owned(), image.to_string_lossy().into_owned()]);
            }
        }
    }
    args
}

fn format_history(history: &[(String, String)]) -> String {
    if history.is_empty() {
        return String::new();
    }
    let mut out = String::from("Conversation so far:\n");
    for (role, content) in history {
        let label = if role == "assistant" { "Assistant" } else { "User" };
        out.push_str(label);
        out.push_str(": ");
        out.push_str(content.trim());
        out.push('\n');
    }
    out.push_str("\nCurrent request:\n");
    out
}

/// What is written to the CLI's stdin.
fn build_stdin(
    cli: Cli,
    prompt: &str,
    system: &str,
    jpeg: &str,
    history: &[(String, String)],
) -> String {
    let full_prompt = format!("{}{prompt}", format_history(history));
    match cli {
        Cli::Claude => {
            let mut content = Vec::new();
            if !jpeg.is_empty() {
                content.push(json!({
                    "type": "image",
                    "source": {"type": "base64", "media_type": "image/jpeg", "data": jpeg}
                }));
            }
            content.push(json!({"type": "text", "text": full_prompt}));
            let message = json!({
                "type": "user",
                "message": {"role": "user", "content": content}
            });
            format!("{message}\n")
        }
        // Codex has no system-prompt flag, so the instructions lead the prompt.
        Cli::Codex if system.is_empty() => full_prompt,
        Cli::Codex => format!("{system}\n\n---\n\n{full_prompt}"),
    }
}

#[derive(Debug, PartialEq)]
enum LineOutcome {
    Text(String),
    Done,
    Fail(String),
    Skip,
}

/// Per-run decoding state: whether text has already streamed, and the last
/// error code a CLI reported before its final result.
#[derive(Default)]
struct Decoder {
    streamed: bool,
    error_code: Option<String>,
}

fn error_for_code(cli: Cli, code: &str) -> String {
    let code = code.to_ascii_lowercase();
    if code.contains("model") || code.contains("not_found") {
        ERR_NOT_FOUND.to_owned()
    } else if code.contains("rate") || code.contains("usage") || code.contains("limit") {
        ERR_RATE_LIMIT.to_owned()
    } else if code.contains("auth") || code.contains("login") || code.contains("sign") {
        ERR_CLI_SIGN_IN.to_owned()
    } else {
        cli.failed()
    }
}

impl Decoder {
    fn line(&mut self, cli: Cli, line: &str) -> LineOutcome {
        // CLIs may print diagnostics that are not JSON: skip them.
        let Ok(value) = serde_json::from_str::<Value>(line.trim()) else {
            return LineOutcome::Skip;
        };
        let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
        match cli {
            Cli::Claude => match kind {
                "stream_event" => {
                    let event = &value["event"];
                    if event["type"] == "content_block_delta" && event["delta"]["type"] == "text_delta"
                    {
                        if let Some(text) = event["delta"]["text"].as_str() {
                            if !text.is_empty() {
                                self.streamed = true;
                                return LineOutcome::Text(text.to_owned());
                            }
                        }
                    }
                    LineOutcome::Skip
                }
                "assistant" => {
                    if let Some(code) = value.get("error").and_then(Value::as_str) {
                        self.error_code = Some(code.to_owned());
                    }
                    LineOutcome::Skip
                }
                "result" => {
                    if value["is_error"].as_bool().unwrap_or(false)
                        || value["subtype"].as_str().is_some_and(|s| s != "success")
                    {
                        let code = self.error_code.take().unwrap_or_default();
                        return LineOutcome::Fail(error_for_code(cli, &code));
                    }
                    // Older CLIs without partial messages: deliver the result once.
                    match value["result"].as_str() {
                        Some(text) if !self.streamed && !text.is_empty() => {
                            self.streamed = true;
                            LineOutcome::Text(text.to_owned())
                        }
                        _ => LineOutcome::Done,
                    }
                }
                _ => LineOutcome::Skip,
            },
            Cli::Codex => {
                // Current `codex exec --json` events.
                match kind {
                    "item.completed" => {
                        let item = &value["item"];
                        if item["type"] == "agent_message" {
                            if let Some(text) = item["text"].as_str() {
                                if !text.is_empty() {
                                    self.streamed = true;
                                    return LineOutcome::Text(text.to_owned());
                                }
                            }
                        }
                        return LineOutcome::Skip;
                    }
                    "turn.completed" => return LineOutcome::Done,
                    "turn.failed" | "error" => {
                        let code = value["error"]["code"]
                            .as_str()
                            .or_else(|| value["error"]["message"].as_str())
                            .or_else(|| value["message"].as_str())
                            .unwrap_or("");
                        return LineOutcome::Fail(error_for_code(cli, code));
                    }
                    _ => {}
                }
                // Older `codex exec --json`: {"msg": {"type": ...}}.
                let msg = &value["msg"];
                match msg["type"].as_str().unwrap_or("") {
                    "agent_message" => match msg["message"].as_str() {
                        Some(text) if !self.streamed && !text.is_empty() => {
                            self.streamed = true;
                            LineOutcome::Text(text.to_owned())
                        }
                        _ => LineOutcome::Skip,
                    },
                    "task_complete" => LineOutcome::Done,
                    "error" | "stream_error" => {
                        LineOutcome::Fail(error_for_code(cli, msg["message"].as_str().unwrap_or("")))
                    }
                    _ => LineOutcome::Skip,
                }
            }
        }
    }
}

/// Bounded newline splitter for the CLI's JSONL output.
struct Lines {
    line: Vec<u8>,
    total: usize,
}

impl Lines {
    fn new() -> Self {
        Self { line: Vec::new(), total: 0 }
    }

    fn push(&mut self, chunk: &[u8]) -> Result<Vec<String>, String> {
        self.total = self.total.saturating_add(chunk.len());
        if self.total > MAX_SSE_STREAM_BYTES {
            return Err(ERR_RESPONSE_TOO_LONG.to_owned());
        }
        let mut lines = Vec::new();
        for &byte in chunk {
            if byte == b'\n' {
                lines.push(String::from_utf8_lossy(&std::mem::take(&mut self.line)).into_owned());
            } else if self.line.len() >= MAX_SSE_LINE_BYTES {
                return Err(ERR_RESPONSE_TOO_LONG.to_owned());
            } else {
                self.line.push(byte);
            }
        }
        Ok(lines)
    }

    fn finish(&mut self) -> Option<String> {
        (!self.line.is_empty())
            .then(|| String::from_utf8_lossy(&std::mem::take(&mut self.line)).into_owned())
    }
}

/// Runs one request through `cli`, sending text to `emit` as it arrives.
/// Resolves `Ok(())` when the CLI finishes or the request is cancelled.
pub async fn run(
    cli: Cli,
    model: &str,
    prompt: &str,
    system: &str,
    jpeg: &str,
    history: &[(String, String)],
    mut emit: impl FnMut(String) -> Result<(), ()>,
    cancel: &mut watch::Receiver<u64>,
    generation: u64,
) -> Result<(), String> {
    let binary = locate(cli).await.ok_or_else(|| cli.missing())?;
    let workdir = Workdir::create()?;
    let image = if cli == Cli::Codex && !jpeg.is_empty() {
        let path = workdir.0.join("preview.jpg");
        let bytes = decode_base64(jpeg).ok_or_else(|| ERR_CLI_WORKDIR.to_owned())?;
        std::fs::write(&path, bytes).map_err(|_| ERR_CLI_WORKDIR.to_owned())?;
        Some(path)
    } else {
        None
    };

    let mut child = Command::new(&binary)
        .args(build_args(cli, model, system, image.as_deref()))
        .current_dir(&workdir.0)
        .env("PATH", child_path(&binary))
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| ERR_CLI_START.to_owned())?;

    // Write stdin concurrently so a large preview cannot deadlock on a full pipe.
    let input = build_stdin(cli, prompt, system, jpeg, history);
    let mut stdin = child.stdin.take().ok_or_else(|| ERR_CLI_START.to_owned())?;
    let writer = tokio::spawn(async move {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.shutdown().await;
    });
    let mut stdout = child.stdout.take().ok_or_else(|| ERR_CLI_START.to_owned())?;

    let deadline = Instant::now() + MAX_TOTAL_DURATION;
    let mut decoder = Decoder::default();
    let mut lines = Lines::new();
    let mut emitted = 0usize;
    let mut buffer = vec![0u8; 16 * 1024];
    let mut finished = false;

    let mut handle = |outcome: LineOutcome, emitted: &mut usize| -> Result<bool, String> {
        match outcome {
            LineOutcome::Text(text) => {
                *emitted = emitted.saturating_add(text.len());
                if *emitted > MAX_OUTPUT_BYTES {
                    return Err(ERR_RESPONSE_TOO_LONG.to_owned());
                }
                emit(text).map_err(|_| ERR_DELIVERY.to_owned())?;
                Ok(false)
            }
            LineOutcome::Done => Ok(true),
            LineOutcome::Fail(message) => Err(message),
            LineOutcome::Skip => Ok(false),
        }
    };

    let result: Result<(), String> = 'read: loop {
        let remaining = match deadline.checked_duration_since(Instant::now()) {
            Some(left) if !left.is_zero() => left,
            _ => break 'read Err(ERR_TIMEOUT.to_owned()),
        };
        let read = tokio::select! {
            biased;
            _ = wait_for_cancel(cancel, generation) => break 'read Ok(()),
            result = tokio::time::timeout(remaining, stdout.read(&mut buffer)) => result,
        };
        let count = match read {
            Ok(Ok(count)) => count,
            Ok(Err(_)) => break 'read Err(cli.failed()),
            Err(_) => break 'read Err(ERR_TIMEOUT.to_owned()),
        };
        let batch = if count == 0 {
            lines.finish().into_iter().collect()
        } else {
            match lines.push(&buffer[..count]) {
                Ok(batch) => batch,
                Err(error) => break 'read Err(error),
            }
        };
        for line in batch {
            match handle(decoder.line(cli, &line), &mut emitted) {
                Ok(true) => finished = true,
                Ok(false) => {}
                Err(error) => break 'read Err(error),
            }
        }
        if finished {
            break 'read Ok(());
        }
        if count == 0 {
            // Output ended without a final event: trust the exit status.
            let status = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
            break 'read match status {
                Ok(Ok(status)) if status.success() && decoder.streamed => Ok(()),
                _ => Err(cli.failed()),
            };
        }
    };

    writer.abort();
    let _ = child.start_kill();
    let _ = child.wait().await;
    drop(workdir);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_round_trips() {
        assert_eq!(decode_base64("/9j/4A==").unwrap(), vec![0xff, 0xd8, 0xff, 0xe0]);
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGk=").unwrap(), b"hi");
        assert_eq!(decode_base64("YWJj").unwrap(), b"abc");
        assert!(decode_base64("a$==").is_none());
    }

    #[test]
    fn claude_args_lock_the_cli_down() {
        let args = build_args(Cli::Claude, "sonnet", "Be brief", None);
        let has = |flag: &str| args.iter().any(|a| a == flag);
        for flag in ["-p", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands"] {
            assert!(has(flag), "{flag}");
        }
        let after = |flag: &str| &args[args.iter().position(|a| a == flag).unwrap() + 1];
        assert_eq!(after("--tools"), "");
        assert_eq!(after("--setting-sources"), "");
        assert_eq!(after("--model"), "sonnet");
        assert_eq!(after("--system-prompt"), "Be brief");
        assert_eq!(after("--max-turns"), "1");

        let defaults = build_args(Cli::Claude, DEFAULT_MODEL, "", None);
        assert!(!defaults.iter().any(|a| a == "--model" || a == "--system-prompt"));
    }

    #[test]
    fn codex_args_are_read_only_with_image_last() {
        let args = build_args(Cli::Codex, "gpt-x", "Be brief", Some(Path::new("/tmp/p.jpg")));
        assert_eq!(&args[..5], ["exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only"]);
        assert_eq!(args[args.len() - 2..], ["--image", "/tmp/p.jpg"]);
        assert!(args.iter().any(|a| a == "gpt-x"));
        // The system prompt goes on stdin, never into argv.
        assert!(!args.iter().any(|a| a.contains("Be brief")));
        let defaults = build_args(Cli::Codex, DEFAULT_MODEL, "", None);
        assert!(!defaults.iter().any(|a| a == "--model" || a == "--image"));
    }

    #[test]
    fn stdin_payloads() {
        let claude: Value = serde_json::from_str(
            build_stdin(Cli::Claude, "Warm it", "sys", "/9j/4A==", &[]).trim(),
        )
        .unwrap();
        assert_eq!(claude["type"], "user");
        assert_eq!(claude["message"]["content"][0]["source"]["data"], "/9j/4A==");
        assert_eq!(claude["message"]["content"][1]["text"], "Warm it");
        let text_only: Value =
            serde_json::from_str(build_stdin(Cli::Claude, "Hi", "", "", &[]).trim()).unwrap();
        assert_eq!(text_only["message"]["content"].as_array().unwrap().len(), 1);
        assert_eq!(build_stdin(Cli::Codex, "Warm it", "", "", &[]), "Warm it");
        let codex = build_stdin(Cli::Codex, "Warm it", "Be brief", "", &[]);
        assert!(codex.starts_with("Be brief") && codex.ends_with("Warm it"));

        let history = vec![
            ("user".to_owned(), "Why is it flat?".to_owned()),
            ("assistant".to_owned(), "Low contrast in midtones.".to_owned()),
        ];
        let claude_hist: Value = serde_json::from_str(
            build_stdin(Cli::Claude, "Open shadows", "sys", "/9j/4A==", &history).trim(),
        )
        .unwrap();
        let claude_text = claude_hist["message"]["content"][1]["text"].as_str().unwrap();
        assert!(claude_text.contains("User: Why is it flat?"));
        assert!(claude_text.contains("Assistant: Low contrast in midtones."));
        assert!(claude_text.ends_with("Open shadows"));

        let codex_hist = build_stdin(Cli::Codex, "Open shadows", "Be brief", "", &history);
        assert!(codex_hist.starts_with("Be brief"));
        assert!(codex_hist.contains("Conversation so far:"));
        assert!(codex_hist.contains("Assistant: Low contrast in midtones."));
        assert!(codex_hist.ends_with("Open shadows"));
    }

    #[test]
    fn decodes_claude_stream() {
        let mut d = Decoder::default();
        assert_eq!(d.line(Cli::Claude, r#"{"type":"system","subtype":"init"}"#), LineOutcome::Skip);
        assert_eq!(d.line(Cli::Claude, "[claude-code:warning] not json"), LineOutcome::Skip);
        assert_eq!(
            d.line(Cli::Claude, r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"A beach"}}}"#),
            LineOutcome::Text("A beach".into())
        );
        assert_eq!(d.line(Cli::Claude, r#"{"type":"assistant","message":{}}"#), LineOutcome::Skip);
        // Already streamed: the final result is not delivered twice.
        assert_eq!(
            d.line(Cli::Claude, r#"{"type":"result","subtype":"success","is_error":false,"result":"A beach"}"#),
            LineOutcome::Done
        );

        let mut d = Decoder::default();
        assert_eq!(
            d.line(Cli::Claude, r#"{"type":"result","subtype":"success","is_error":false,"result":"Whole"}"#),
            LineOutcome::Text("Whole".into())
        );
    }

    #[test]
    fn claude_errors_are_fixed_messages() {
        let mut d = Decoder::default();
        d.line(Cli::Claude, r#"{"type":"assistant","error":"model_not_found","message":{}}"#);
        assert_eq!(
            d.line(Cli::Claude, r#"{"type":"result","subtype":"success","is_error":true,"result":"raw detail"}"#),
            LineOutcome::Fail(ERR_NOT_FOUND.into())
        );
        let mut d = Decoder::default();
        d.line(Cli::Claude, r#"{"type":"assistant","error":"authentication_failed","message":{}}"#);
        assert_eq!(
            d.line(Cli::Claude, r#"{"type":"result","is_error":true}"#),
            LineOutcome::Fail(ERR_CLI_SIGN_IN.into())
        );
        let mut d = Decoder::default();
        match d.line(Cli::Claude, r#"{"type":"result","subtype":"error_max_turns","is_error":false,"result":"secret"}"#) {
            LineOutcome::Fail(message) => assert!(!message.contains("secret")),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn decodes_codex_events() {
        let mut d = Decoder::default();
        assert_eq!(d.line(Cli::Codex, r#"{"type":"thread.started","thread_id":"x"}"#), LineOutcome::Skip);
        assert_eq!(
            d.line(Cli::Codex, r#"{"type":"item.completed","item":{"id":"1","type":"reasoning","text":"thinking"}}"#),
            LineOutcome::Skip
        );
        assert_eq!(
            d.line(Cli::Codex, r#"{"type":"item.completed","item":{"id":"2","type":"agent_message","text":"Warmer"}}"#),
            LineOutcome::Text("Warmer".into())
        );
        assert_eq!(d.line(Cli::Codex, r#"{"type":"turn.completed","usage":{}}"#), LineOutcome::Done);
        assert_eq!(
            d.line(Cli::Codex, r#"{"type":"turn.failed","error":{"message":"You've hit your usage limit"}}"#),
            LineOutcome::Fail(ERR_RATE_LIMIT.into())
        );

        let mut old = Decoder::default();
        assert_eq!(
            old.line(Cli::Codex, r#"{"id":"0","msg":{"type":"agent_message","message":"Old"}}"#),
            LineOutcome::Text("Old".into())
        );
        assert_eq!(old.line(Cli::Codex, r#"{"id":"0","msg":{"type":"task_complete"}}"#), LineOutcome::Done);
    }

    #[test]
    fn line_splitter_is_bounded_and_keeps_utf8() {
        let mut lines = Lines::new();
        let input = "{\"a\":\"café 😀\"}\n{\"b\":1}\npartial".as_bytes();
        let mut out = Vec::new();
        for byte in input.chunks(1) {
            out.extend(lines.push(byte).unwrap());
        }
        assert_eq!(out, vec!["{\"a\":\"café 😀\"}".to_owned(), "{\"b\":1}".to_owned()]);
        assert_eq!(lines.finish().unwrap(), "partial");
        let mut big = Lines::new();
        assert!(big.push(&vec![b'x'; MAX_SSE_LINE_BYTES + 1]).is_err());
    }
}
