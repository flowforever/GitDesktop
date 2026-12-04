//! Ownership and handoff for detached review windows. Drafts stay in process
//! memory, never in URLs or on disk as part of a window move.
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const MAIN: &str = "main";
const PREFIX: &str = "mr-review-";

#[derive(Default)]
pub struct ReviewWindows {
    next: AtomicU64,
    entries: Mutex<HashMap<String, Entry>>,
}

struct Entry {
    label: String,
    snapshot: Value,
    ready: bool,
    parked: bool,
    returning: Option<bool>,
}

fn ensure_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != MAIN {
        return Err("Only the main window can move a tab out.".into());
    }
    Ok(())
}

fn snapshot_key(snapshot: &Value) -> Result<String, String> {
    if snapshot.to_string().len() > 32 * 1024 * 1024 {
        return Err("This review is too large to move to another window.".into());
    }
    let doc = &snapshot["document"];
    let host = doc["host"].as_str().ok_or("Missing review host")?;
    let project = doc["repoFullName"].as_str().ok_or("Missing review project")?;
    let number = doc["number"].as_u64().filter(|n| *n > 0).ok_or("Invalid review number")?;
    if host.is_empty() || project.is_empty() || host.len() > 255 || project.len() > 4096 {
        return Err("Invalid review identity".into());
    }
    Ok(serde_json::json!([host.to_lowercase(), project.to_lowercase(), number]).to_string())
}

#[tauri::command]
pub async fn review_window_open(window: WebviewWindow, snapshot: Value) -> Result<String, String> {
    ensure_main(&window)?;
    let key = snapshot_key(&snapshot)?;
    let title = snapshot["document"]["title"].as_str().unwrap_or("Review");
    let title: String = title.chars().filter(|ch| !ch.is_control()).take(200).collect();
    let app = window.app_handle();
    let state = app.state::<ReviewWindows>();
    let label = format!("{PREFIX}{}", state.next.fetch_add(1, Ordering::Relaxed));
    {
        let mut entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
        if entries.contains_key(&key) {
            return Err("This review already has a window.".into());
        }
        entries.insert(key.clone(), Entry { label: label.clone(), snapshot, ready: false, parked: false, returning: None });
    }
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(1050.0, 740.0)
        .min_inner_size(640.0, 600.0)
        .visible(false);
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    if let Err(error) = builder.build() {
        if let Ok(mut entries) = state.entries.lock() {
            entries.remove(&key);
        }
        return Err(error.to_string());
    }
    Ok(label)
}

#[tauri::command]
pub async fn review_window_boot(window: WebviewWindow) -> Result<Value, String> {
    window.app_handle().state::<ReviewWindows>().entries
        .lock().map_err(|_| "Review window registry unavailable")?
        .values().find(|entry| entry.label == window.label())
        .map(|entry| entry.snapshot.clone())
        .ok_or_else(|| "This review window is no longer available.".into())
}

#[tauri::command]
pub async fn review_window_ready(window: WebviewWindow) -> Result<(), String> {
    let state = window.app_handle().state::<ReviewWindows>();
    let mut entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
    let entry = entries.values_mut().find(|entry| entry.label == window.label())
        .ok_or("This review window is no longer available.")?;
    entry.ready = true;
    // The source keeps displaying its tab until this receipt arrives.
    drop(entries);
    window.emit_to(MAIN, "review-window-ready", window.label()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn review_window_show(window: WebviewWindow, label: String) -> Result<(), String> {
    ensure_main(&window)?;
    let app = window.app_handle();
    let ready = app.state::<ReviewWindows>().entries
        .lock().map_err(|_| "Review window registry unavailable")?
        .values().any(|entry| entry.label == label && entry.ready && entry.returning.is_none());
    if !ready {
        return Err("The review window is not ready.".into());
    }
    let target = app.get_webview_window(&label).ok_or("The review window was closed.")?;
    target.show().and_then(|_| target.unminimize()).and_then(|_| target.set_focus())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn review_window_destroy(window: WebviewWindow, label: String) -> Result<(), String> {
    ensure_main(&window)?;
    if !label.starts_with(PREFIX) {
        return Err("Invalid detached review window.".into());
    }
    let app = window.app_handle();
    if let Some(target) = app.get_webview_window(&label) {
        target.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn review_window_set_drag(window: WebviewWindow, dragging: bool) -> Result<(), String> {
    if !window.label().starts_with(PREFIX) {
        return Err("Only a detached review can be docked.".into());
    }
    window.emit_to(MAIN, "review-window-drag", dragging).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn review_window_over_main(window: WebviewWindow) -> Result<bool, String> {
    if !window.label().starts_with(PREFIX) {
        return Ok(false);
    }
    let Some(main) = window.app_handle().get_webview_window(MAIN) else { return Ok(false); };
    if !main.is_visible().unwrap_or(false) || main.is_minimized().unwrap_or(false) {
        return Ok(false);
    }
    let cursor = main.cursor_position().map_err(|e| e.to_string())?;
    let source = window.outer_position().map_err(|e| e.to_string())?;
    let source_size = window.outer_size().map_err(|e| e.to_string())?;
    let sx = cursor.x - f64::from(source.x);
    let sy = cursor.y - f64::from(source.y);
    if sx >= 0.0 && sy >= 0.0 && sx < f64::from(source_size.width) && sy < f64::from(source_size.height) {
        return Ok(false);
    }
    let origin = main.inner_position().map_err(|e| e.to_string())?;
    let size = main.inner_size().map_err(|e| e.to_string())?;
    let scale = main.scale_factor().map_err(|e| e.to_string())?;
    let x = cursor.x - f64::from(origin.x);
    let y = cursor.y - f64::from(origin.y);
    Ok(x >= 0.0 && x < f64::from(size.width) && y >= 0.0 && y <= 50.0 * scale)
}

#[tauri::command]
pub async fn review_window_return(window: WebviewWindow, snapshot: Value, dock: bool) -> Result<(), String> {
    let key = snapshot_key(&snapshot)?;
    let app = window.app_handle();
    let state = app.state::<ReviewWindows>();
    {
        let mut entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
        let entry = entries.get_mut(&key).filter(|entry| entry.label == window.label() && entry.ready && entry.returning.is_none())
            .ok_or("This review no longer belongs to the window.")?;
        entry.snapshot = snapshot;
        entry.returning = Some(dock);
    }
    let result = window.hide().and_then(|_| app.emit_to(MAIN, "review-window-returned", window.label()));
    if let Err(error) = result {
        if let Ok(mut entries) = state.entries.lock() {
            if let Some(entry) = entries.get_mut(&key) {
                entry.returning = None;
            }
        }
        let _ = window.show();
        return Err(error.to_string());
    }
    if dock {
        crate::tray::show_main_window(app);
    }
    Ok(())
}

#[tauri::command]
pub async fn review_window_read_return(window: WebviewWindow, label: String) -> Result<Value, String> {
    ensure_main(&window)?;
    let state = window.app_handle().state::<ReviewWindows>();
    let entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
    let entry = entries.values().find(|entry| entry.label == label)
        .ok_or("The review window was closed.")?;
    let dock = entry.returning.ok_or("The review is not returning to the main window.")?;
    Ok(serde_json::json!({ "label": label, "snapshot": entry.snapshot, "dock": dock }))
}

#[tauri::command]
pub async fn review_window_cancel_dock(
    window: WebviewWindow,
    label: String,
    message: String,
) -> Result<(), String> {
    ensure_main(&window)?;
    let app = window.app_handle();
    {
        let state = app.state::<ReviewWindows>();
        let mut entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
        let entry = entries.values_mut().find(|entry| entry.label == label && entry.returning == Some(true))
            .ok_or("The review is not docking.")?;
        entry.returning = None;
    }
    let target = app.get_webview_window(&label).ok_or("The review window was closed.")?;
    target.show().map_err(|e| e.to_string())?;
    app.emit_to(label.as_str(), "review-window-dock-cancelled", message).map_err(|e| e.to_string())?;
    target.unminimize().and_then(|_| target.set_focus()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn review_window_set_parked(window: WebviewWindow, parked: bool) -> Result<(), String> {
    let app = window.app_handle();
    let state = app.state::<ReviewWindows>();
    let mut entries = state.entries.lock().map_err(|_| "Review window registry unavailable")?;
    if let Some(entry) = entries.values_mut().find(|entry| entry.label == window.label()) {
        entry.parked = parked;
    }
    app.state::<crate::state::AppState>().set_parked_review_writes(entries.values().any(|entry| entry.parked));
    Ok(())
}

#[tauri::command]
pub async fn review_windows_have_parked(app: AppHandle) -> bool {
    app.state::<crate::state::AppState>().has_parked_review_writes()
}

pub fn forget(app: &AppHandle, label: &str) {
    if let Ok(mut entries) = app.state::<ReviewWindows>().entries.lock() {
        entries.retain(|_, entry| entry.label != label);
        app.state::<crate::state::AppState>().set_parked_review_writes(entries.values().any(|entry| entry.parked));
    }
    let _ = app.emit_to(MAIN, "review-window-destroyed", label);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn window_identity_matches_the_work_tab() {
        let snapshot = serde_json::json!({"document":{
            "host":"GitLab.Example","repoFullName":"demo/repo","number":42
        }});
        assert_eq!(snapshot_key(&snapshot).unwrap(), r#"["gitlab.example","demo/repo",42]"#);
        assert!(snapshot_key(&serde_json::json!({"document":{
            "host":"host","repoFullName":"demo/repo","number":0
        }})).is_err());
    }
}
