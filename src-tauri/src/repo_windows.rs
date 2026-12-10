//! Detached repository windows transfer UI state in memory, not via URLs.
//! The registry keys on a local checkout, not its remote or Git common dir.
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const PREFIX: &str = "repo-work-";
const MAIN: &str = "main";

#[derive(Default)]
pub struct RepoWindows {
    next: AtomicU64,
    entries: Mutex<HashMap<String, Entry>>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Booting,
    Ready,
    Active,
    Returning,
    Closing,
}

struct Entry {
    label: String,
    snapshot: Value,
    phase: Phase,
    parked: bool,
}

impl RepoWindows {
    fn entries(&self) -> Result<MutexGuard<'_, HashMap<String, Entry>>, String> {
        self.entries.lock().map_err(|_| "Repository window registry is unavailable.".into())
    }
}

fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != MAIN {
        return Err("Only the main window can perform this repository action.".into());
    }
    Ok(())
}

fn checkout_id(path: &str) -> Result<String, String> {
    let b = path.as_bytes();
    let slash = |b: u8| b == b'/' || b == b'\\';
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && slash(b[2]);
    let unc = b.len() >= 2 && slash(b[0]) && slash(b[1]);
    if path.is_empty() || path.len() > 32_768 || path.contains('\0') || !(path.starts_with('/') || drive || unc) {
        return Err("Invalid repository checkout path.".into());
    }
    let normalized = if drive || unc {
        path.replace('\\', "/").to_lowercase()
    } else {
        path.to_owned()
    };
    Ok(serde_json::json!(["repository", normalized.trim_end_matches('/')]).to_string())
}

fn snapshot_key(snapshot: &Value) -> Result<String, String> {
    if snapshot.to_string().len() > 4 * 1024 * 1024 {
        return Err("This repository tab is too large to move.".into());
    }
    checkout_id(snapshot["document"]["repoPath"].as_str().ok_or("Missing repository checkout.")?)
}

#[tauri::command]
pub async fn repo_window_open(window: WebviewWindow, snapshot: Value) -> Result<String, String> {
    require_main(&window)?;
    let key = snapshot_key(&snapshot)?;
    let title: String = snapshot["document"]["repoName"]
        .as_str().unwrap_or("Repository").chars().filter(|ch| !ch.is_control()).take(200).collect();
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    let label = format!("{PREFIX}{}", state.next.fetch_add(1, Ordering::Relaxed));
    {
        let mut entries = state.entries()?;
        if entries.contains_key(&key) {
            return Err("This checkout already has a window.".into());
        }
        entries.insert(key.clone(), Entry { label: label.clone(), snapshot, phase: Phase::Booting, parked: false });
    }
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(title).inner_size(1050.0, 740.0).min_inner_size(640.0, 600.0).visible(false);
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    if let Err(error) = builder.build() {
        state.entries()?.remove(&key);
        return Err(error.to_string());
    }
    Ok(label)
}

#[tauri::command]
pub async fn repo_window_boot(window: WebviewWindow) -> Result<Value, String> {
    let state = window.app_handle().state::<RepoWindows>();
    let entries = state.entries()?;
    let entry = entries.values().find(|entry| entry.label == window.label() && entry.phase != Phase::Closing)
        .ok_or("This repository window is no longer registered.")?;
    let phase = match entry.phase {
        Phase::Booting | Phase::Ready => "starting",
        Phase::Active => "active",
        Phase::Returning => "returning",
        Phase::Closing => return Err("This repository window is closing.".into()),
    };
    Ok(serde_json::json!({ "snapshot": entry.snapshot, "phase": phase }))
}

#[tauri::command]
pub async fn repo_window_ready(window: WebviewWindow) -> Result<(), String> {
    let state = window.app_handle().state::<RepoWindows>();
    {
        let mut entries = state.entries()?;
        let entry = entries.values_mut().find(|entry| entry.label == window.label())
            .ok_or("This repository window no longer exists.")?;
        if !matches!(entry.phase, Phase::Booting | Phase::Ready) {
            return Err("This repository window is not waiting for a readiness receipt.".into());
        }
        entry.phase = Phase::Ready;
    }
    window.emit_to(MAIN, "repo-window-ready", window.label()).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn repo_window_activate(window: WebviewWindow, label: String) -> Result<(), String> {
    require_main(&window)?;
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    {
        let mut entries = state.entries()?;
        let entry = entries.values_mut().find(|entry| entry.label == label && entry.phase == Phase::Ready)
            .ok_or("The repository window is not ready.")?;
        entry.phase = Phase::Active;
    }
    let result: Result<(), String> = (|| {
        let target = app.get_webview_window(&label).ok_or_else(|| "The repository window closed.".to_owned())?;
        target.show().map_err(|error| error.to_string())?;
        if let Err(error) = target.emit_to(label.as_str(), "repo-window-activated", &label) {
            let _ = target.hide();
            return Err(error.to_string());
        }
        // Visibility is the commit point. An OS focus refusal does not create a
        // second owner or roll back a successful move.
        let _ = target.set_focus();
        Ok(())
    })();
    if result.is_err() {
        if let Some(entry) = state.entries()?.values_mut().find(|entry| entry.label == label) {
            entry.phase = Phase::Ready;
        }
    }
    result
}

#[tauri::command]
pub async fn repo_window_manifest(window: WebviewWindow) -> Result<Value, String> {
    require_main(&window)?;
    let state = window.app_handle().state::<RepoWindows>();
    let entries = state.entries()?;
    Ok(serde_json::json!(entries.iter().filter_map(|(id, entry)| {
        if !matches!(entry.phase, Phase::Active | Phase::Returning) {
            return None;
        }
        Some(serde_json::json!({
            "id": id,
            "label": entry.label,
            "returning": entry.phase == Phase::Returning,
        }))
    }).collect::<Vec<_>>()))
}

#[tauri::command]
pub async fn repo_window_navigate_main(window: WebviewWindow, request: Value) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    {
        let entries = state.entries()?;
        let (key, _) = entries.iter()
            .find(|(_, entry)| entry.label == window.label() && entry.phase == Phase::Active)
            .ok_or("This repository window does not own a checkout.")?;
        if request.to_string().len() > 64 * 1024 {
            return Err("The navigation request is too large.".into());
        }
        match request["kind"].as_str() {
            Some("checkout") => {
                checkout_id(request["path"].as_str().ok_or("Missing repository checkout.")?)?;
            }
            Some("review") => {
                let requested = checkout_id(request["path"].as_str().ok_or("Missing repository checkout.")?)?;
                if &requested != key || !request["number"].as_u64().is_some_and(|n| n > 0) {
                    return Err("The review is not for this checkout.".into());
                }
            }
            Some("settings" | "repositories" | "help") => {}
            _ => return Err("Unsupported repository window navigation.".into()),
        }
    }
    app.emit_to(MAIN, "repo-window-main-navigation", serde_json::json!({
        "source": window.label(),
        "request": request,
    })).map_err(|error| error.to_string())?;
    crate::tray::show_main_window(app);
    Ok(())
}

#[tauri::command]
pub async fn repo_window_focus(
    window: WebviewWindow,
    id: String,
    tab: Option<String>,
) -> Result<bool, String> {
    require_main(&window)?;
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    let label = state.entries()?.get(&id).filter(|entry| entry.phase == Phase::Active)
        .map(|entry| entry.label.clone());
    let Some(label) = label else { return Ok(false); };
    let target = app.get_webview_window(&label).ok_or("The repository window closed.")?;
    target.show().and_then(|_| target.unminimize())
        .map_err(|error| error.to_string())?;
    if let Some(tab) = tab {
        target.emit_to(label.as_str(), "repo-window-focus-tab", tab)
            .map_err(|error| error.to_string())?;
    }
    let _ = target.set_focus();
    Ok(true)
}

#[tauri::command]
pub async fn repo_window_return(window: WebviewWindow, snapshot: Value) -> Result<(), String> {
    let key = snapshot_key(&snapshot)?;
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    {
        let mut entries = state.entries()?;
        let entry = entries.get_mut(&key).filter(|entry| entry.label == window.label() && entry.phase == Phase::Active)
            .ok_or("This repository no longer belongs to this window.")?;
        entry.snapshot = snapshot;
        entry.phase = Phase::Returning;
    }
    let result = window.hide().and_then(|_| app.emit_to(MAIN, "repo-window-returned", window.label()));
    if let Err(error) = result {
        if let Some(entry) = state.entries()?.get_mut(&key) {
            entry.phase = Phase::Active;
        }
        let _ = window.show();
        return Err(error.to_string());
    }
    crate::tray::show_main_window(app);
    Ok(())
}

#[tauri::command]
pub async fn repo_window_read_return(window: WebviewWindow, label: String) -> Result<Value, String> {
    require_main(&window)?;
    let state = window.app_handle().state::<RepoWindows>();
    let entries = state.entries()?;
    entries.values().find(|entry| entry.label == label && entry.phase == Phase::Returning)
        .map(|entry| entry.snapshot.clone()).ok_or_else(|| "The repository window is not returning.".into())
}

#[tauri::command]
pub async fn repo_window_finish(window: WebviewWindow, label: String, landed: bool) -> Result<(), String> {
    require_main(&window)?;
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    let target = app.get_webview_window(&label).ok_or("The repository window closed.")?;
    let previous = {
        let mut entries = state.entries()?;
        let entry = entries.values_mut().find(|entry| entry.label == label)
            .ok_or("The repository window is not registered.")?;
        let previous = entry.phase;
        match (previous, landed) {
            (Phase::Returning | Phase::Closing, true) | (Phase::Booting | Phase::Ready, false) => {
                entry.phase = Phase::Closing;
            }
            (Phase::Returning, false) => {
                entry.phase = Phase::Active;
                drop(entries);
                target.show().map_err(|error| error.to_string())?;
                target.emit_to(label.as_str(), "repo-window-return-cancelled", &label)
                    .map_err(|error| error.to_string())?;
                let _ = target.set_focus();
                return Ok(());
            }
            _ => return Err("This repository window cannot be closed during this handoff.".into()),
        }
        previous
    };
    if let Err(error) = target.destroy() {
        if !landed {
            if let Some(entry) = state.entries()?.values_mut().find(|entry| entry.label == label) {
                entry.phase = previous;
            }
        }
        return Err(error.to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn repo_window_set_parked(window: WebviewWindow, parked: bool) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<RepoWindows>();
    let mut entries = state.entries()?;
    let entry = entries.values_mut().find(|entry| entry.label == window.label())
        .ok_or("The repository window is not registered.")?;
    entry.parked = parked;
    app.state::<crate::state::AppState>()
        .set_parked_repo_writes(entries.values().any(|entry| entry.parked));
    Ok(())
}

pub fn forget(app: &AppHandle, label: &str) {
    if let Ok(mut entries) = app.state::<RepoWindows>().entries() {
        entries.retain(|_, entry| entry.label != label);
        app.state::<crate::state::AppState>()
            .set_parked_repo_writes(entries.values().any(|entry| entry.parked));
    }
    let _ = app.emit_to(MAIN, "repo-window-destroyed", label);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_checkouts_are_not_grouped_by_remote_or_parent() {
        assert_eq!(checkout_id("/repo/").unwrap(), r#"["repository","/repo"]"#);
        assert_ne!(checkout_id("/Repo").unwrap(), checkout_id("/repo").unwrap());
        assert_ne!(checkout_id("/repo").unwrap(), checkout_id("/repo/worktree").unwrap());
    }

    #[test]
    fn windows_drive_and_unc_match_frontend_ids() {
        assert_eq!(checkout_id(r"C:\Code\Repo").unwrap(), r#"["repository","c:/code/repo"]"#);
        assert_eq!(checkout_id(r"\\Host\Share\Repo").unwrap(), r#"["repository","//host/share/repo"]"#);
        assert!(checkout_id("repo").is_err());
        assert!(checkout_id("/repo\0other").is_err());
    }
}
