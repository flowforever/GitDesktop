import { invoke, isTauri } from "@tauri-apps/api/core";

// Only event codes cross this boundary, never an error or event payload.
type DiagnosticEvent =
  | "update_available"
  | "update_not_available"
  | "update_check_failed"
  | "update_install_started"
  | "update_installer_ready"
  | "update_install_failed"
  | "release_notes_api_loaded"
  | "release_notes_api_rate_limited"
  | "release_notes_api_timeout"
  | "release_notes_api_failed"
  | "release_notes_feed_loaded"
  | "release_notes_feed_failed"
  | "ui_error";

export function recordDiagnostic(event: DiagnosticEvent) {
  if (!isTauri()) return;
  void invoke("record_diagnostic_event", { event }).catch(() => undefined);
}
