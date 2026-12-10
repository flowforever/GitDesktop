//! Private stdio app-server per MR turn; no discovery of other clients' threads.
use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, ChildStdout, Command};
use tokio::sync::{mpsc, oneshot, Notify};

use super::{
    clip_target, kill_process_tree, sanitize_child_env, stage_host_codex_images, timeout_message,
    valid_cancel_id, wait_for_executing_capture, AgentKind, AgentSessionImage, EventSink, ReviewEvent,
    CHILD_REAP_GRACE, SESSION_TIMEOUT,
};
use crate::error::{AppError, AppResult};

const STARTUP_TIMEOUT: Duration = Duration::from_secs(25);
const ACK_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_WIRE_LINE: usize = 16 * 1024 * 1024;
const START_TURN_ID: u64 = 4;
const MAX_FOLLOWUP_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone, Copy)]
pub(super) enum ApprovalMode {
    Ask,
    AutoReview,
}

impl ApprovalMode {
    fn reviewer(self) -> &'static str {
        match self {
            Self::Ask => "user",
            Self::AutoReview => "auto_review",
        }
    }
}

type Approvals = HashMap<String, (String, oneshot::Sender<bool>)>;
static APPROVALS: OnceLock<Mutex<Approvals>> = OnceLock::new();

fn approvals() -> &'static Mutex<Approvals> {
    APPROVALS.get_or_init(|| Mutex::new(HashMap::new()))
}

struct ApprovalGuard(String);
impl Drop for ApprovalGuard {
    fn drop(&mut self) {
        approvals().lock().unwrap_or_else(|p| p.into_inner()).remove(&self.0);
    }
}

pub(super) fn resolve_approval(session: &str, token: &str, approved: bool) -> AppResult<()> {
    let mut pending = approvals().lock().unwrap_or_else(|p| p.into_inner());
    if !pending.get(token).is_some_and(|(owner, _)| owner == session) {
        return Err(invalid("This Codex approval request is no longer active."));
    }
    let (_, reply) = pending.remove(token).ok_or_else(unavailable)?;
    reply.send(approved).map_err(|_| unavailable())
}

// Only surface permission profiles we can describe completely, never a
// wildcard or a permission-policy amendment. The grant is scoped to this turn.
fn displayable_permissions(request: &Value) -> Option<Value> {
    let source = request.as_object()?;
    if source.keys().any(|key| key != "network" && key != "fileSystem") {
        return None;
    }
    let mut grant = serde_json::Map::new();
    if let Some(network) = source.get("network").filter(|entry| !entry.is_null()) {
        if network.as_object()?.len() != 1 || network["enabled"].as_bool() != Some(true) {
            return None;
        }
        grant.insert("network".into(), network.clone());
    }
    if let Some(files) = source.get("fileSystem").filter(|entry| !entry.is_null()) {
        let files = files.as_object()?;
        if files.keys().any(|key| key != "read" && key != "write") {
            return None;
        }
        for paths in files.values().filter(|entry| !entry.is_null()) {
            if !paths.as_array()?.iter().all(|path| {
                path.as_str().is_some_and(|path| Path::new(path).is_absolute()
                    && !path.contains(['*', '?', '[', ']']))
            }) {
                return None;
            }
        }
        grant.insert("fileSystem".into(), Value::Object(files.clone()));
    }
    (!grant.is_empty()).then_some(Value::Object(grant))
}

fn approval_detail<'a>(msg: &'a Value, thread: &str, turn: &str) -> Option<(&'a str, String, Option<Value>)> {
    let params = msg.get("params")?;
    if turn.is_empty() || params["threadId"].as_str()? != thread || params["turnId"].as_str()? != turn {
        return None;
    }
    let (action, scope, grant) = match msg["method"].as_str()? {
        "item/commandExecution/requestApproval" => {
            let command = params["command"].as_str();
            let network = params.pointer("/networkApprovalContext/host").and_then(Value::as_str);
            if command.is_none() && network.is_none() {
                return None;
            }
            let mut scope = String::new();
            if let Some(command) = command {
                let cwd = params["cwd"].as_str()?;
                if !Path::new(cwd).is_absolute() {
                    return None;
                }
                scope.push_str(&format!("Working directory: {cwd}\nCommand: {command}\n"));
            }
            if let Some(network) = network {
                scope.push_str(&format!("Network host: {network}\n"));
            }
            ("Command or network", scope, None)
        }
        // The older file-change grantRoot can persist beyond this reply.
        // Refuse it rather than representing it in the UI as a one-time grant.
        "item/permissions/requestApproval" => {
            let grant = displayable_permissions(params.get("permissions")?)?;
            let detail = serde_json::to_string_pretty(&grant).ok()?;
            ("File or network access for this reply", format!("{detail}\n"), Some(grant))
        }
        _ => return None,
    };
    let detail = format!("{scope}{}", params["reason"].as_str().unwrap_or(""));
    (detail.len() <= 12_000 && !detail.chars().any(|ch| (ch.is_control() && !matches!(ch, '\n' | '\r' | '\t')) || matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')))
        .then_some((action, detail, grant))
}

async fn prompt_server_request(
    stdin: &mut ChildStdin, msg: &Value, session: &str, thread: &str, turn: &str,
    sink: &dyn EventSink,
) -> AppResult<bool> {
    let Some(id) = msg.get("id") else { return Ok(false); };
    let Some((action, detail, grant)) = approval_detail(msg, thread, turn) else {
        return Ok(false);
    };
    let token = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    approvals().lock().unwrap_or_else(|p| p.into_inner()).insert(token.clone(), (session.into(), tx));
    let guard = ApprovalGuard(token.clone());
    sink.send(ReviewEvent::ApprovalRequested {id:token.clone(), action:action.into(), detail, turn_scope:grant.is_some()});
    let approved = matches!(tokio::time::timeout(Duration::from_secs(90), rx).await, Ok(Ok(true)));
    drop(guard);
    sink.send(ReviewEvent::ApprovalResolved {id:token});
    let result = if let Some(grant) = grant {
        json!({"permissions":if approved {grant} else {json!({})}, "scope":"turn"})
    } else {
        json!({"decision":if approved {"accept"} else {"decline"}})
    };
    write(stdin, json!({"id":id,"result":result})).await?;
    Ok(true)
}


struct FollowUp {
    input: Vec<Value>,
    // Keep validated local files alive until the turn finishes.
    images: Option<tempfile::TempDir>,
    ack: oneshot::Sender<AppResult<()>>,
}

struct TurnHandle {
    turn_id: String,
    followups: mpsc::Sender<FollowUp>,
}

type Registry = HashMap<String, TurnHandle>;
static ACTIVE: OnceLock<Mutex<Registry>> = OnceLock::new();

fn registry() -> &'static Mutex<Registry> {
    ACTIVE.get_or_init(|| Mutex::new(HashMap::new()))
}

struct Registered<'a>(&'a str);
impl Drop for Registered<'_> {
    fn drop(&mut self) {
        registry()
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(self.0);
    }
}

fn invalid(message: &str) -> AppError {
    AppError::InvalidArgument(message.into())
}
fn unavailable() -> AppError {
    AppError::Command("Codex is not accepting follow-ups for this turn.".into())
}

pub(super) async fn steer(
    session_id: String,
    expected_turn_id: String,
    user_prompt: String,
    images: Vec<AgentSessionImage>,
) -> AppResult<()> {
    if !valid_cancel_id(&session_id)
        || !valid_cancel_id(&expected_turn_id)
        || user_prompt.trim().is_empty()
        || user_prompt.len() > MAX_FOLLOWUP_BYTES
    {
        return Err(invalid("Invalid Codex follow-up."));
    }
    let tx = registry()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .get(&session_id)
        .filter(|active| active.turn_id == expected_turn_id)
        .map(|active| active.followups.clone())
        .ok_or_else(unavailable)?;
    let (ack, receiver) = oneshot::channel();
    let mut staging_args = vec!["-".into()];
    let images = stage_host_codex_images(AgentKind::Codex, false, images, &mut staging_args)?;
    tx.try_send(FollowUp {
        input: user_input(user_prompt, &staging_args),
        images,
        ack,
    })
    .map_err(|_| unavailable())?;
    match tokio::time::timeout(ACK_TIMEOUT, receiver).await {
        Ok(Ok(result)) => result,
        _ => Err(AppError::Command(
            "Codex did not confirm this follow-up. Check the current turn before sending it again."
                .into(),
        )),
    }
}

fn user_input(prompt: String, exec_args: &[String]) -> Vec<Value> {
    let mut input = vec![json!({"type":"text", "text":prompt, "text_elements":[]})];
    input.extend(exec_args.iter().filter_map(|arg| {
        arg.strip_prefix("--image=")
            .map(|path| json!({"type":"localImage", "path":path}))
    }));
    input
}

fn request(id: u64, method: &str, params: Value) -> Value {
    json!({"id":id, "method":method, "params":params})
}

fn steer_request(id: u64, thread: &str, turn: &str, input: Vec<Value>) -> Value {
    request(
        id,
        "turn/steer",
        json!({"threadId":thread, "expectedTurnId":turn, "input":input}),
    )
}

async fn write(stdin: &mut ChildStdin, value: Value) -> AppResult<()> {
    let mut wire = serde_json::to_vec(&value)
        .map_err(|_| AppError::Command("Could not encode Codex input.".into()))?;
    wire.push(b'\n');
    tokio::time::timeout(ACK_TIMEOUT, stdin.write_all(&wire))
        .await
        .map_err(|_| AppError::Command("Codex stopped reading its input.".into()))??;
    Ok(())
}

/// Read on a separate task so selecting an IPC submission cannot discard a
/// partially read line; cap bytes before allocating more than the protocol budget.
async fn read_wire(stdout: ChildStdout, tx: mpsc::Sender<Value>) {
    let mut reader = BufReader::new(stdout);
    let mut line = Vec::new();
    loop {
        let Ok(buf) = reader.fill_buf().await else {
            return;
        };
        if buf.is_empty() {
            return;
        }
        let newline = buf.iter().position(|b| *b == b'\n');
        let take = newline.map_or(buf.len(), |i| i + 1);
        if line.len() + take > MAX_WIRE_LINE {
            return;
        }
        line.extend_from_slice(&buf[..take]);
        reader.consume(take);
        if newline.is_some() {
            if let Ok(v) = serde_json::from_slice(&line) {
                if tx.send(v).await.is_err() {
                    return;
                }
            }
            line.clear();
        }
    }
}

fn rpc_result(message: &Value, missing: &str) -> AppResult<Value> {
    if let Some(msg) = message.pointer("/error/message").and_then(Value::as_str) {
        return Err(AppError::Command(msg.chars().take(1200).collect()));
    }
    message
        .get("result")
        .cloned()
        .ok_or_else(|| AppError::Command(missing.into()))
}

async fn deny_server_request(stdin: &mut ChildStdin, msg: &Value) -> AppResult<bool> {
    let (Some(id), Some(method)) = (msg.get("id"), msg["method"].as_str()) else {
        return Ok(false);
    };
    let reply = match method {
        "item/permissions/requestApproval" => {
            json!({"id":id,"result":{"permissions":{},"scope":"turn"}})
        }
        "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
            json!({"id":id,"result":{"decision":"decline"}})
        }
        _ => json!({"id":id,"error":{"code":-32601,"message":"Not available in MR AI Chat"}}),
    };
    write(stdin, reply).await?;
    Ok(true)
}

async fn startup_call(
    stdin: &mut ChildStdin,
    wire: &mut mpsc::Receiver<Value>,
    id: u64,
    method: &str,
    params: Value,
) -> AppResult<Value> {
    write(stdin, request(id, method, params)).await?;
    tokio::time::timeout(STARTUP_TIMEOUT, async {
        while let Some(msg) = wire.recv().await {
            if deny_server_request(stdin, &msg).await? {
                continue;
            }
            if msg["id"].as_u64() == Some(id) {
                return rpc_result(&msg, "Codex returned an invalid response.");
            }
        }
        Err(AppError::Command(
            "Codex App Server is unavailable. Update the installed Codex CLI.".into(),
        ))
    })
    .await
    .map_err(|_| AppError::Command("Codex App Server did not start in time.".into()))?
}

fn thread_params(
    cwd: &str,
    resume: Option<&str>,
    model: &str,
    read_only: bool,
) -> AppResult<Value> {
    let mut params = json!({
        "cwd":cwd,
        "approvalPolicy":"never",
        "sandbox":if read_only {"read-only"} else {"workspace-write"},
    });
    if !model.trim().is_empty() {
        params["model"] = model.into();
    }
    if let Some(id) = resume {
        if !valid_cancel_id(id) {
            return Err(invalid("Invalid Codex thread ID."));
        }
        params["threadId"] = id.into();
        params["excludeTurns"] = true.into();
    }
    Ok(params)
}

/// Return only server names that the MR chat has not opted in to. These
/// feed one private-process config override, never a saved setting.
fn ambient_mcp_to_disable(result: &Value, trusted_self: bool) -> Option<Vec<String>> {
    let config = result["config"].as_object()?;
    match config.get("mcp_servers") {
        None | Some(Value::Null) => Some(Vec::new()),
        Some(Value::Object(servers)) => {
            let mut names = Vec::new();
            for (name, settings) in servers {
                let settings = settings.as_object()?;
                if (trusted_self && name == "gitdesktop")
                    || settings.get("enabled").and_then(Value::as_bool) == Some(false)
                {
                    continue;
                }
                // A bare TOML key cannot escape into a different config key.
                // If this server's name needs quoting, fail closed instead.
                if name.is_empty()
                    || !name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                {
                    return None;
                }
                names.push(name.clone());
            }
            Some(names)
        }
        _ => None,
    }
}

#[cfg(test)]
fn approved_thread<'a>(
    response: &'a Value,
    resume: Option<&str>,
    read_only: bool,
) -> AppResult<&'a str> {
    approved_thread_with(response, resume, read_only, None)
}

fn approved_thread_with<'a>(
    response: &'a Value,
    resume: Option<&str>,
    read_only: bool,
    approval: Option<ApprovalMode>,
) -> AppResult<&'a str> {
    let expected = if read_only { "readOnly" } else { "workspaceWrite" };
    let Some(thread) = response
        .pointer("/thread/id")
        .and_then(Value::as_str)
        .filter(|id| valid_cancel_id(id))
    else {
        return Err(AppError::Command("Codex did not return a thread ID.".into()));
    };
    // Do not run a model if the backend ignored the requested policy or thread.
    if resume.is_some_and(|id| thread != id) {
        return Err(AppError::Command("Codex resumed a different thread.".into()));
    }
    if response["approvalPolicy"].as_str() != Some(if approval.is_some() { "on-request" } else { "never" })
        || approval.is_some_and(|mode| response["approvalsReviewer"].as_str() != Some(mode.reviewer()))
        || response.pointer("/sandbox/type").and_then(Value::as_str) != Some(expected)
    {
        return Err(AppError::Command(
            "Codex did not apply the requested sandbox and approval policy.".into(),
        ));
    }
    Ok(thread)
}

pub(super) enum Outcome {
    Finished(Option<ReviewEvent>),
    // No model turn was requested. The caller may keep the original exec path.
    UseExec,
    // No thread/turn has started. A fresh private server may be tried with
    // explicit disabling overrides, which config/read must verify again.
    RetryWithoutAmbientMcp(Vec<String>),
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn run(
    binary: &Path,
    exec_args: &[String],
    cwd: &str,
    session_id: &str,
    resume: Option<&str>,
    model: &str,
    effort: &str,
    read_only: bool,
    prompt: &str,
    trusted_self: bool,
    approval: Option<ApprovalMode>,
    cancel: Arc<Notify>,
    sink: &dyn EventSink,
) -> AppResult<Outcome> {
    let first = run_attempt(
        binary, exec_args, cwd, session_id, resume, model, effort, read_only, prompt,
        trusted_self, approval, cancel.clone(), sink, &[],
    )
    .await?;
    let Outcome::RetryWithoutAmbientMcp(names) = first else {
        return Ok(first);
    };
    let retry = run_attempt(
        binary, exec_args, cwd, session_id, resume, model, effort, read_only, prompt,
        trusted_self, approval, cancel, sink, &names,
    )
    .await?;
    Ok(match retry {
        Outcome::RetryWithoutAmbientMcp(_) => Outcome::UseExec,
        outcome => outcome,
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_attempt(
    binary: &Path,
    exec_args: &[String],
    cwd: &str,
    session_id: &str,
    resume: Option<&str>,
    model: &str,
    effort: &str,
    read_only: bool,
    prompt: &str,
    trusted_self: bool,
    approval: Option<ApprovalMode>,
    cancel: Arc<Notify>,
    sink: &dyn EventSink,
    disabled_ambient: &[String],
) -> AppResult<Outcome> {
    if wait_for_executing_capture(&cancel).await {
        return Ok(Outcome::Finished(None));
    }
    let mut cmd = Command::new(binary);
    sanitize_child_env(&mut cmd);
    cmd.arg("app-server")
        .arg("--listen")
        .arg("stdio://")
        .current_dir(cwd)
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    // Keep existing config (reasoning, sandbox network, Windows sandbox, MCP);
    // positional exec flags, incl. the model and image paths, never become argv.
    for kv in exec_args.windows(2).filter(|p| p[0] == "-c") {
        cmd.arg("-c").arg(&kv[1]);
    }
    for name in disabled_ambient {
        cmd.arg("-c")
            .arg(format!("mcp_servers.{name}.enabled=false"));
    }
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let mut child = cmd.spawn().map_err(|error| {
        if error.kind() == ErrorKind::NotFound {
            AppError::Command("Codex CLI not found.".into())
        } else {
            AppError::Io(error)
        }
    })?;
    let mut stdin = child.stdin.take().expect("stdin was piped");
    let stdout = child.stdout.take().expect("stdout was piped");
    let (tx, mut wire) = mpsc::channel(8);
    let reader = tokio::spawn(read_wire(stdout, tx));
    let input = user_input(prompt.into(), exec_args);
    let result = tokio::select! {
        biased;
        _ = cancel.notified() => Ok(Outcome::Finished(None)),
        _ = tokio::time::sleep(SESSION_TIMEOUT) => Ok(Outcome::Finished(Some(ReviewEvent::Error {
            message: timeout_message("session", SESSION_TIMEOUT, false),
            partial_text: None,
            timed_out: true,
        }))),
        result = async {
            if startup_call(&mut stdin, &mut wire, 1, "initialize", json!({
                "clientInfo":{"name":"giteverything","title":"GitEverything","version":env!("CARGO_PKG_VERSION")},
                "capabilities":null
            })).await.is_err() || write(&mut stdin, json!({"method":"initialized"})).await.is_err() {
                return Ok(Outcome::UseExec);
            }
            let Ok(config) = startup_call(&mut stdin, &mut wire, 2, "config/read", json!({
                "cwd":cwd,"includeLayers":false
            })).await else { return Ok(Outcome::UseExec); };
            // The streaming transport can invoke tools that one-shot host exec
            // could not. Never opt into wider MCP permissions unintentionally.
            let Some(ambient) = ambient_mcp_to_disable(&config, trusted_self) else {
                return Ok(Outcome::UseExec);
            };
            if !ambient.is_empty() {
                return if disabled_ambient.is_empty() {
                    Ok(Outcome::RetryWithoutAmbientMcp(ambient))
                } else {
                    Ok(Outcome::UseExec)
                };
            }
            let method = if resume.is_some() { "thread/resume" } else { "thread/start" };
            let mut thread_options = thread_params(cwd, resume, model, read_only)?;
            if let Some(mode) = approval {
                thread_options["approvalPolicy"] = "on-request".into();
                thread_options["approvalsReviewer"] = mode.reviewer().into();
            }
            let response = match startup_call(
                &mut stdin, &mut wire, 3, method, thread_options
            ).await {
                Ok(response) => response,
                Err(_) => return Ok(Outcome::UseExec),
            };
            let thread = approved_thread_with(&response, resume, read_only, approval)?.to_owned();
            let current = std::fs::canonicalize(cwd)?;
            let actual = response["cwd"].as_str()
                .and_then(|path| std::fs::canonicalize(path).ok());
            if actual.as_ref() != Some(&current) {
                return Err(AppError::Command("Codex selected a different working directory.".into()));
            }
            sink.send(ReviewEvent::NativeSession {id:thread.clone()});
            let sandbox = if read_only {
                json!({"type":"readOnly","networkAccess":false})
            } else {
                json!({
                    "type":"workspaceWrite",
                    "writableRoots":[],
                    "networkAccess":approval.is_none(),
                    "excludeTmpdirEnvVar":false,
                    "excludeSlashTmp":false,
                })
            };
            let mut params = json!({
                "threadId":thread,
                "input":input,
                "approvalPolicy":if approval.is_some() {"on-request"} else {"never"},
                "sandboxPolicy":sandbox
            });
            if let Some(mode) = approval {
                params["approvalsReviewer"] = mode.reviewer().into();
            }
            if let Some(e) = super::codex_effort(effort) {
                params["effort"] = e.into();
            }
            write(&mut stdin, request(START_TURN_ID, "turn/start", params)).await?;
            drive_turn(&mut stdin, &mut wire, session_id, &thread, approval.is_some(), sink)
                .await.map(|event| Outcome::Finished(Some(event)))
        } => result,
    };
    // EOF gives a completed run a short opportunity to flush history. Always
    // terminate its process group before reaping the pid.
    drop(stdin);
    #[cfg(unix)]
    if matches!(&result, Ok(Outcome::Finished(Some(ReviewEvent::Done { .. })))) {
        if let Some(pid) = child.id() {
            super::wait_exit_unreaped(pid, Duration::from_millis(500)).await;
        }
    }
    kill_process_tree(&mut child);
    reader.abort();
    let _ = tokio::time::timeout(CHILD_REAP_GRACE, child.wait()).await;
    if let Ok(Outcome::Finished(Some(event))) = &result {
        sink.send(event.clone());
    }
    result
}

async fn drive_turn(
    stdin: &mut ChildStdin,
    wire: &mut mpsc::Receiver<Value>,
    session_id: &str,
    thread: &str,
    approvals_enabled: bool,
    sink: &dyn EventSink,
) -> AppResult<ReviewEvent> {
    let (tx, mut followups) = mpsc::channel::<FollowUp>(1);
    let mut registration = None;
    let mut turn = String::new();
    let mut next_rpc = START_TURN_ID;
    let mut waiting: Option<(u64, oneshot::Sender<AppResult<()>>)> = None;
    let mut images = Vec::new();
    let mut final_text = String::new();
    let mut streamed = HashMap::<String, String>::new();

    loop {
        tokio::select! {
            message = wire.recv() => {
                let Some(msg) = message else {
                    return Ok(ReviewEvent::error("Codex stopped before completing its response."));
                };
                if approvals_enabled && prompt_server_request(stdin, &msg, session_id, thread, &turn, sink).await? {
                    continue;
                }
                if deny_server_request(stdin, &msg).await? {
                    continue;
                }
                if let Some(id) = msg["id"].as_u64() {
                    if id == START_TURN_ID {
                        let result = rpc_result(&msg, "Codex did not start a turn.")?;
                        let Some(turn_id) = result.pointer("/turn/id").and_then(Value::as_str)
                            .filter(|id| valid_cancel_id(id)) else {
                            return Err(AppError::Command("Codex did not return a turn ID.".into()));
                        };
                        if !turn.is_empty() && turn != turn_id {
                            return Err(AppError::Command("Codex reported conflicting turn IDs.".into()));
                        }
                        turn = turn_id.into();
                        if registration.is_none()
                            && result.pointer("/turn/status").and_then(Value::as_str) == Some("inProgress")
                        {
                            let mut active = registry().lock().unwrap_or_else(|p| p.into_inner());
                            if active.contains_key(session_id) {
                                return Err(invalid("This Codex turn is already registered."));
                            }
                            active.insert(session_id.into(), TurnHandle {
                                turn_id: turn.clone(),
                                followups: tx.clone(),
                            });
                            registration = Some(Registered(session_id));
                            drop(active);
                            sink.send(ReviewEvent::SteeringReady {turn_id:turn.clone()});
                        }
                    } else if waiting.as_ref().is_some_and(|(rpc, _)| *rpc == id) {
                        if let Some((_, reply)) = waiting.take() {
                            let result = rpc_result(&msg, "Codex did not acknowledge the follow-up.")
                                .and_then(|result| {
                                    if result["turnId"].as_str() == Some(turn.as_str()) {
                                        Ok(())
                                    } else {
                                        Err(unavailable())
                                    }
                                });
                            let _ = reply.send(result);
                        }
                    }
                    continue;
                }
                let params = &msg["params"];
                if params["threadId"].as_str() != Some(thread) {
                    continue;
                }
                let method = msg["method"].as_str().unwrap_or_default();
                // A fast turn can emit started before sending the turn/start response.
                if method == "turn/started" && turn.is_empty() {
                    if let Some(id) = params.pointer("/turn/id").and_then(Value::as_str)
                        .filter(|id| valid_cancel_id(id)) {
                        turn = id.into();
                    }
                    continue;
                }
                let event_turn = params["turnId"].as_str()
                    .or_else(|| params.pointer("/turn/id").and_then(Value::as_str));
                if turn.is_empty() || event_turn != Some(turn.as_str()) {
                    continue;
                }
                match method {
                    "item/agentMessage/delta" => {
                        if let (Some(id), Some(delta)) =
                            (params["itemId"].as_str(), params["delta"].as_str())
                        {
                            streamed.entry(id.into()).or_default().push_str(delta);
                            sink.send(ReviewEvent::Delta {text:delta.into()});
                        }
                    }
                    "item/started" => {
                        let item = &params["item"];
                        if item["type"].as_str() == Some("commandExecution") {
                            if let Some(command) = item["command"].as_str() {
                                sink.send(ReviewEvent::Tool {
                                    tool: super::codex_command_kind(command).into(),
                                    target: Some(clip_target(command)),
                                });
                            }
                        } else if item["type"].as_str() == Some("fileChange") {
                            sink.send(ReviewEvent::Tool {tool:"edit".into(), target:None});
                        }
                    }
                    "item/completed" => {
                        let item = &params["item"];
                        if item["type"].as_str() == Some("agentMessage") {
                            if let Some(text) = item["text"].as_str() {
                                final_text = text.into();
                                let previous = item["id"].as_str()
                                    .and_then(|id| streamed.remove(id)).unwrap_or_default();
                                if let Some(suffix) = text.strip_prefix(&previous).filter(|s| !s.is_empty()) {
                                    sink.send(ReviewEvent::Delta {text:suffix.into()});
                                }
                            }
                        }
                    }
                    "turn/completed" => {
                        let status = params.pointer("/turn/status").and_then(Value::as_str);
                        return Ok(if status == Some("completed") {
                            ReviewEvent::Done {text:final_text,is_error:false,cost_usd:None}
                        } else {
                            ReviewEvent::error(params.pointer("/turn/error/message")
                                .and_then(Value::as_str).unwrap_or("Codex did not complete the turn."))
                        });
                    }
                    _ => {}
                }
            }
            followup = followups.recv(), if registration.is_some() && waiting.is_none() => {
                let Some(followup) = followup else {continue;};
                if followup.ack.is_closed() {
                    continue;
                }
                if followup.images.is_some() && images.len() >= 12 {
                    let _ = followup.ack.send(Err(invalid("Too many image follow-ups in one turn.")));
                    continue;
                }
                next_rpc += 1;
                write(stdin, steer_request(next_rpc, thread, &turn, followup.input)).await?;
                images.extend(followup.images);
                waiting = Some((next_rpc, followup.ack));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn followup_request_names_exact_thread_and_expected_turn() {
        assert_eq!(
            steer_request(8, "thread-a", "turn-one", user_input("Actually, tests only".into(), &[])),
            json!({"id":8,"method":"turn/steer","params":{
                "threadId":"thread-a","expectedTurnId":"turn-one",
                "input":[{"type":"text","text":"Actually, tests only","text_elements":[]}]
            }})
        );
    }

    #[test]
    fn refuses_a_different_thread_or_weaker_policy() {
        let mut response = json!({
            "thread":{"id":"thread-a"},
            "approvalPolicy":"never", "sandbox":{"type":"readOnly"}
        });
        assert!(approved_thread(&response, Some("thread-a"), true).is_ok());
        assert!(approved_thread(&response, Some("thread-b"), true).is_err());
        assert!(approved_thread(&response, Some("thread-a"), false).is_err());
        response["approvalPolicy"] = "on-request".into();
        assert!(approved_thread(&response, Some("thread-a"), true).is_err());
    }

    #[tokio::test]
    async fn a_stale_ipc_submission_does_not_reach_a_new_turn() {
        let session = "stale-test-session";
        let (tx, mut rx) = mpsc::channel(1);
        registry()
            .lock()
            .unwrap()
            .insert(session.into(), TurnHandle {
                turn_id: "new-turn-id".into(),
                followups: tx,
            });
        let _registered = Registered(session);
        assert!(steer(session.into(), "old-turn-id".into(), "wrong turn".into(), vec![])
            .await.is_err());
        assert!(rx.try_recv().is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn app_server_disables_ambient_tools_and_steers_the_same_active_turn() {
        use std::os::unix::fs::PermissionsExt;

        struct ForwardEvents(mpsc::UnboundedSender<ReviewEvent>);
        impl EventSink for ForwardEvents {
            fn send(&self, event: ReviewEvent) {
                let _ = self.0.send(event);
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let binary = dir.path().join("fake-codex");
        // Fixture blocks the response until it sees a correctly scoped follow-up;
        // a local queue or second turn instead would hang/fail this test.
        std::fs::write(&binary, r#"#!/bin/sh
IFS= read -r init || exit 1
case "$init" in *'"method":"initialize"'*) ;; *) exit 2;; esac
printf '%s\n' '{"id":1,"result":{}}'
IFS= read -r initialized || exit 3
IFS= read -r config || exit 4
case "$config" in *'"method":"config/read"'*) ;; *) exit 4;; esac
case " $* " in
  *" mcp_servers.local-tool.enabled=false "*)
    test -f "$PWD/ambient-retry" || exit 10
    printf '%s\n' '{"id":2,"result":{"config":{"mcp_servers":{"local-tool":{"enabled":false}}}}}'
    ;;
  *)
    : > "$PWD/ambient-retry"
    printf '%s\n' '{"id":2,"result":{"config":{"mcp_servers":{"local-tool":{"enabled":true}}}}}'
    # The first connection must close without starting a thread or model turn.
    IFS= read -r unexpected && exit 11
    exit 0
    ;;
esac
IFS= read -r thread || exit 4
case "$thread" in *'"method":"thread/start"'*) ;; *) exit 5;; esac
case "$thread" in *'"approvalPolicy":"never"'*) ;; *) exit 5;; esac
case "$thread" in *'"sandbox":"read-only"'*) ;; *) exit 5;; esac
printf '{"id":3,"result":{"thread":{"id":"thread-test"},"cwd":"%s","approvalPolicy":"never","sandbox":{"type":"readOnly"}}}\n' "$PWD"
IFS= read -r start || exit 6
case "$start" in *'"method":"turn/start"'*'"threadId":"thread-test"'*) ;; *) exit 7;; esac
printf '%s\n' '{"id":4,"result":{"turn":{"id":"turn-test","status":"inProgress"}}}'
IFS= read -r followup || exit 8
case "$followup" in *'"method":"turn/steer"'*) ;; *) exit 9;; esac
case "$followup" in *'"expectedTurnId":"turn-test"'*) ;; *) exit 9;; esac
case "$followup" in *'tests only'*) ;; *) exit 9;; esac
case "$followup" in *'"threadId":"thread-test"'*) ;; *) exit 9;; esac
printf '%s\n' '{"id":5,"result":{"turnId":"turn-test"}}'
printf '%s\n' '{"method":"item/agentMessage/delta","params":{"threadId":"thread-test","turnId":"turn-test","itemId":"msg","delta":"Testing"}}'
printf '%s\n' '{"method":"item/completed","params":{"threadId":"thread-test","turnId":"turn-test","item":{"type":"agentMessage","id":"msg","text":"Testing"}}}'
printf '%s\n' '{"method":"turn/completed","params":{"threadId":"thread-test","turn":{"id":"turn-test","status":"completed"}}}'
"#).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();
        let (events, mut rx) = mpsc::unbounded_channel();
        let sink = ForwardEvents(events);
        let cancel = Arc::new(Notify::new());
        let cwd = dir.path().to_str().unwrap();
        let result = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(
                run(&binary, &[], cwd, "fixture-session", None, "", "", true,
                    "Review this change", false, None, cancel, &sink),
                async {
                    assert!(matches!(rx.recv().await, Some(ReviewEvent::NativeSession { .. })));
                    let Some(ReviewEvent::SteeringReady { turn_id }) = rx.recv().await else {
                        panic!("missing readiness");
                    };
                    steer("fixture-session".into(), turn_id, "tests only".into(), vec![])
                        .await.unwrap();
                    assert!(matches!(rx.recv().await, Some(ReviewEvent::Delta { text }) if text == "Testing"));
                }
            )
        }).await.unwrap();
        assert!(matches!(result.0, Ok(Outcome::Finished(Some(ReviewEvent::Done { text, .. }))) if text == "Testing"));
    }

    #[test]
    fn capability_probe_excludes_ambient_mcp_tools() {
        let configured = json!({"config":{"mcp_servers":{
            "gitdesktop":{"enabled":true},
            "other":{"enabled":false}
        }}});
        assert_eq!(ambient_mcp_to_disable(&configured, true), Some(vec![]));
        assert_eq!(
            ambient_mcp_to_disable(&configured, false),
            Some(vec!["gitdesktop".into()])
        );
        assert_eq!(
            ambient_mcp_to_disable(
                &json!({"config":{"mcp_servers":{"local-tool":{"enabled":true}}}}),
                true
            ),
            Some(vec!["local-tool".into()])
        );
        assert!(ambient_mcp_to_disable(
            &json!({"config":{"mcp_servers":{"key.enabled":{"enabled":true}}}}),
            true
        ).is_none());
        assert!(ambient_mcp_to_disable(&json!({}), true).is_none());

    }

    #[test]
    fn actionable_approval_must_match_the_exact_active_thread_and_turn() {
        let request = json!({"method":"item/commandExecution/requestApproval", "params":{
            "threadId":"t", "turnId":"live", "command":"git status", "cwd":std::env::temp_dir(),
            "networkApprovalContext":{"host":"example.test"}
        }});
        assert!(approval_detail(&request, "t", "live").unwrap().1.contains("example.test"));
        assert!(approval_detail(&request, "t", "old").is_none());
        assert!(approval_detail(&request, "different", "live").is_none());
    }

    #[test]
    fn approval_token_is_bound_to_session_and_only_consumed_once() {
        let (tx, mut rx) = oneshot::channel();
        let key = uuid::Uuid::new_v4().to_string();
        approvals().lock().unwrap().insert(key.clone(), ("correct-workspace".into(), tx));
        assert!(resolve_approval("other-workspace", &key, true).is_err());
        assert!(resolve_approval("correct-workspace", &key, false).is_ok());
        assert!(!rx.try_recv().unwrap());
        assert!(resolve_approval("correct-workspace", &key, true).is_err());
    }

    #[test]
    fn staged_paths_are_local_images_not_arbitrary_exec_arguments() {
        let input = user_input(
            "Look here".into(),
            &["-s".into(), "read-only".into(), "--image=/tmp/safe.png".into(), "-".into()],
        );
        assert_eq!(input.len(), 2);
        assert_eq!(input[1], json!({"type":"localImage","path":"/tmp/safe.png"}));
    }
}
