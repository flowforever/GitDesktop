//! Local support diagnostics. Keep this schema allowlisted: never add an
//! arbitrary message, error, URL, CLI argument, path or response body.
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::{
    fmt::Write as _,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const RETENTION_MS: i64 = 30 * 24 * 60 * 60 * 1_000;
const MAX_RECORDS: usize = 4_096;
const MAX_BYTES: u64 = 512 * 1_024;
const FILE: &str = "support-diagnostics.json";
const REPORT_HEADER: &str = "GitEverything diagnostic report\n";
static STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticEvent {
    AppStarted,
    UpdateAvailable,
    UpdateNotAvailable,
    UpdateCheckFailed,
    UpdateInstallStarted,
    UpdateInstallerReady,
    UpdateInstallFailed,
    ReleaseNotesApiLoaded,
    ReleaseNotesApiRateLimited,
    ReleaseNotesApiTimeout,
    ReleaseNotesApiFailed,
    ReleaseNotesFeedLoaded,
    ReleaseNotesFeedFailed,
    UiError,
}

impl DiagnosticEvent {
    fn code(self) -> &'static str {
        match self {
            Self::AppStarted => "app.started",
            Self::UpdateAvailable => "updater.update_available",
            Self::UpdateNotAvailable => "updater.no_update",
            Self::UpdateCheckFailed => "updater.check_failed",
            Self::UpdateInstallStarted => "updater.install_started",
            Self::UpdateInstallerReady => "updater.installer_ready",
            Self::UpdateInstallFailed => "updater.install_failed",
            Self::ReleaseNotesApiLoaded => "updater.release_notes_api_loaded",
            Self::ReleaseNotesApiRateLimited => "updater.release_notes_api_rate_limited",
            Self::ReleaseNotesApiTimeout => "updater.release_notes_api_timeout",
            Self::ReleaseNotesApiFailed => "updater.release_notes_api_failed",
            Self::ReleaseNotesFeedLoaded => "updater.release_notes_feed_loaded",
            Self::ReleaseNotesFeedFailed => "updater.release_notes_feed_failed",
            Self::UiError => "ui.error",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Record {
    at: i64,
    event: DiagnosticEvent,
}

fn store_path(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join(FILE))
        .map_err(|_| "Diagnostics storage is unavailable.")
}

fn read(path: &Path) -> io::Result<Vec<Record>> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "Diagnostic store too large"));
    }
    serde_json::from_slice(&bytes).map_err(io::Error::other)
}

fn write(path: &Path, records: &[Record]) -> io::Result<()> {
    let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(dir)?;
    let mut replacement = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut replacement, records).map_err(io::Error::other)?;
    replacement.flush()?;
    replacement.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn clean(records: &mut Vec<Record>, now: i64) {
    records.retain(|record| record.at >= now.saturating_sub(RETENTION_MS) && record.at <= now);
    records.sort_by_key(|record| record.at);
    let excess = records.len().saturating_sub(MAX_RECORDS);
    records.drain(..excess);
}

fn access(path: &Path, now: i64, event: Option<DiagnosticEvent>) -> io::Result<Vec<Record>> {
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| io::Error::other("Diagnostic storage lock unavailable"))?;
    let mut records = read(path)?;
    let old_len = records.len();
    clean(&mut records, now);
    let mut changed = old_len != records.len();
    if let Some(event) = event {
        let duplicate = event != DiagnosticEvent::AppStarted
            && records.iter().rev().take_while(|r| r.at >= now - 30_000).any(|r| r.event == event);
        if !duplicate {
            records.push(Record { at: now, event });
            if records.len() > MAX_RECORDS {
                records.remove(0);
            }
            changed = true;
        }
    }
    if changed {
        write(path, &records)?;
    }
    Ok(records)
}

fn format_timestamp(value: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(value)
        .map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true))
        .unwrap_or_default()
}

fn render_report(
    records: &[Record],
    version: &str,
    start_ms: i64,
    end_ms: i64,
    now: i64,
) -> Result<String, &'static str> {
    if start_ms >= end_ms || end_ms <= now.saturating_sub(RETENTION_MS) || end_ms > now {
        return Err("Invalid diagnostic report time range.");
    }
    let start_ms = start_ms.max(now.saturating_sub(RETENTION_MS));
    let mut text = String::from(REPORT_HEADER);
    let _ = writeln!(
        text,
        "App version at export: {version}\nPlatform: {} ({})\nRange (UTC): {} to {}\n",
        std::env::consts::OS,
        std::env::consts::ARCH,
        format_timestamp(start_ms),
        format_timestamp(end_ms)
    );
    let mut count = 0;
    for r in records.iter().filter(|r| (start_ms..=end_ms).contains(&r.at)) {
        let _ = writeln!(text, "{}  {}", format_timestamp(r.at), r.event.code());
        count += 1;
    }
    if count == 0 {
        text.push_str("No diagnostic events in this range.\n");
    }
    Ok(text)
}

pub fn start(app: &AppHandle) {
    let Ok(path) = store_path(app) else { return };
    tauri::async_runtime::spawn(async move {
        let mut event = Some(DiagnosticEvent::AppStarted);
        loop {
            let path = path.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || {
                access(&path, Utc::now().timestamp_millis(), event)
            })
            .await;
            event = None;
            tokio::time::sleep(Duration::from_secs(3_600)).await;
        }
    });
}

#[tauri::command]
pub async fn record_diagnostic_event(app: AppHandle, event: DiagnosticEvent) -> Result<(), String> {
    let path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        access(&path, Utc::now().timestamp_millis(), Some(event))
            .map(|_| ())
            .map_err(|_| "Could not write local diagnostics.".to_owned())
    })
    .await
    .map_err(|_| "Could not write local diagnostics.".to_owned())?
}

#[tauri::command]
pub async fn create_diagnostic_report(
    app: AppHandle,
    start_ms: i64,
    end_ms: i64,
) -> Result<String, String> {
    let path = store_path(&app)?;
    let version = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let now = Utc::now().timestamp_millis();
        let records = access(&path, now, None).map_err(|_| "Could not read local diagnostics.")?;
        render_report(&records, &version, start_ms, end_ms, now).map_err(str::to_owned)
    })
    .await
    .map_err(|_| "Could not read local diagnostics.".to_owned())?
}

#[tauri::command]
pub async fn save_diagnostic_report(app: AppHandle, report: String) -> Result<bool, String> {
    if report.len() as u64 > MAX_BYTES || !report.starts_with(REPORT_HEADER) {
        return Err("Invalid diagnostic report.".to_owned());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // The native save dialog supplies the path, not the webview.
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name("GitEverything-diagnostics.txt")
            .add_filter("Plain text", &["txt"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|_| "Invalid report path.")?;
        fs::write(path, report).map_err(|_| "Could not save diagnostic report.")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Could not save diagnostic report.".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000_000;
    fn event(at: i64) -> Record {
        Record { at, event: DiagnosticEvent::UpdateCheckFailed }
    }

    #[test]
    fn prunes_disk_and_reopens_without_expired_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        write(&path, &[event(NOW - RETENTION_MS - 1), event(NOW - RETENTION_MS), event(NOW - 1)]).unwrap();
        assert_eq!(access(&path, NOW, None).unwrap().len(), 2);
        assert_eq!(read(&path).unwrap()[0].at, NOW - RETENTION_MS);
    }

    #[test]
    fn bounds_storage_and_suppresses_repeated_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let records: Vec<_> = (0..MAX_RECORDS as i64 + 2).map(|i| event(NOW - i)).collect();
        write(&path, &records).unwrap();
        assert_eq!(access(&path, NOW, Some(DiagnosticEvent::UpdateCheckFailed)).unwrap().len(), MAX_RECORDS);
        let records = read(&path).unwrap();
        assert_eq!(records[0].at, NOW - MAX_RECORDS as i64 + 1);
        assert_eq!(records.last().unwrap().at, NOW);
    }

    #[test]
    fn report_filters_exact_bounds_and_rejects_invalid_ranges() {
        let report = render_report(&[event(NOW - 4), event(NOW - 3), event(NOW - 2), event(NOW - 1)], "0.15.67", NOW - 3, NOW - 2, NOW).unwrap();
        assert_eq!(report.matches("updater.check_failed").count(), 2);
        assert!(!report.lines().any(|line| line.starts_with(&format_timestamp(NOW - 4))));
        assert!(render_report(&[], "0.15.67", NOW, NOW - 1, NOW).is_err());
        assert!(render_report(&[], "0.15.67", NOW - RETENTION_MS - 2, NOW - RETENTION_MS - 1, NOW).is_err());
    }

    #[test]
    fn diagnostic_schema_refuses_unstructured_text() {
        assert!(serde_json::from_str::<DiagnosticEvent>(r#""token=value""#).is_err());
        assert!(serde_json::from_str::<Record>(
            r#"{"at":1,"event":"ui_error","payload":"personal data"}"#
        ).is_err());
    }
}
