use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::image::Image;
use tauri::menu::{Menu, MenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter};

use crate::agent_progress::{active_tray_worktrees, TrayWorktree};

use super::{app_display_name, request_quit, show_main_window};

const OPEN_WORKTREE: &str = "tray-open-worktree";
const ROW_LIMIT: usize = 10;

fn menu(app: &AppHandle, rows: &[TrayWorktree], generation: u64) -> tauri::Result<Menu<tauri::Wry>> {
    let mut menu = MenuBuilder::new(app);
    for (index, row) in rows.iter().take(ROW_LIMIT).enumerate() {
        let count = row.file_count;
        let files = if count == 1 { "file" } else { "files" };
        menu = menu.text(
            format!("worktree-{generation}-{index}"),
            format!("{} · {} · {count} {files}", row.project, row.worktree),
        );
    }
    if !rows.is_empty() {
        menu = menu.separator();
    }
    menu.text("open", format!("Open {}", app_display_name()))
        .separator()
        .text("quit", "Quit")
        .build()
}

/// Put the activity mark in the transparent margin of the installed icon.
/// Use a white ring so the mark remains readable against either OS appearance.
#[cfg(windows)]
fn active_icon(icon: &Image<'_>) -> Image<'static> {
    let mut rgba = icon.rgba().to_vec();
    let width = icon.width();
    let height = icon.height();
    let side = width.min(height) as f64;
    let radius = side * 0.14;
    let center_x = f64::from(width) - radius - side * 0.035;
    let center_y = f64::from(height) - radius - side * 0.035;
    let inner = radius * 0.72;
    for (index, pixel) in rgba.chunks_exact_mut(4).enumerate() {
        let x = (index % width as usize) as f64 + 0.5 - center_x;
        let y = (index / width as usize) as f64 + 0.5 - center_y;
        let distance = x * x + y * y;
        if distance <= radius * radius {
            let color = if distance > inner * inner {
                [255, 255, 255, 255]
            } else {
                [180, 31, 60, 255]
            };
            pixel.copy_from_slice(&color);
        }
    }
    Image::new_owned(rgba, width, height)
}

#[cfg(target_os = "macos")]
fn template_icon(active: bool) -> Image<'static> {
    let mut rgba = Vec::with_capacity(36 * 36 * 4);
    let disk = |x: f64, y: f64, cx: f64, cy: f64, radius: f64| {
        radius + 0.5 - (x - cx).hypot(y - cy)
    };
    for y in 0..36 {
        for x in 0..36 {
            let (x, y) = (f64::from(x) + 0.5, f64::from(y) + 0.5);
            // Branch stems, two end nodes and the brand's AI spark.
            let stem = disk(x, y, 11.0, y.clamp(9.0, 26.0), 1.4);
            let diagonal = ((y + x - 32.0).abs() / std::f64::consts::SQRT_2)
                .max((x - 21.5).max(11.0 - x));
            let branch = 1.8 - diagonal;
            let top = disk(x, y, 11.0, 8.0, 3.2);
            let bottom = disk(x, y, 11.0, 27.0, 3.2);
            let spark = 4.7 - (x - 24.5).abs() - (y - 9.0).abs();
            let badge = if active {
                disk(x, y, 29.0, 28.0, 3.8)
            } else {
                0.0
            };
            let alpha = stem.max(branch).max(top).max(bottom).max(spark).max(badge);
            rgba.extend_from_slice(&[0, 0, 0, (alpha.clamp(0.0, 1.0) * 255.0) as u8]);
        }
    }
    Image::new_owned(rgba, 36, 36)
}

pub(super) fn setup(app: &AppHandle) -> tauri::Result<()> {
    // Current generation only: an item from an open but outdated platform menu
    // must not open whatever worktree now happens to occupy the same row.
    let current = Arc::new(Mutex::new((0u64, Vec::<TrayWorktree>::new())));
    let menu_targets = Arc::clone(&current);
    let show_activity_menu = Arc::new(AtomicBool::new(false));
    let click_has_menu = Arc::clone(&show_activity_menu);
    let mut builder = TrayIconBuilder::new()
        .tooltip(app_display_name())
        .menu(&menu(app, &[], 0)?)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "quit" => {
                request_quit(app);
            }
            id => {
                let Some((generation, index)) =
                    id.strip_prefix("worktree-").and_then(|id| id.split_once('-'))
                else {
                    return;
                };
                let (Ok(generation), Ok(index)) =
                    (generation.parse::<u64>(), index.parse::<usize>())
                else {
                    return;
                };
                let path = menu_targets.lock().ok().and_then(|state| {
                    if state.0 == generation {
                        state.1.get(index).map(|row| row.path.clone())
                    } else {
                        None
                    }
                });
                if let Some(path) = path {
                    // Never launch a command from an event path. The existing
                    // renderer navigation validates the exact checkout and
                    // honors the user's pending Settings leave guard.
                    show_main_window(app);
                    let _ = app.emit_to("main", OPEN_WORKTREE, path);
                }
            }
        })
        .on_tray_icon_event(move |tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) && !click_has_menu.load(Ordering::Acquire)
            {
                show_main_window(tray.app_handle());
            }
        });
    #[cfg(windows)]
    let original = app.default_window_icon().map(|icon| {
        Image::new_owned(icon.rgba().to_vec(), icon.width(), icon.height())
    });
    #[cfg(target_os = "macos")]
    let (original, active) = (Some(template_icon(false)), Some(template_icon(true)));
    #[cfg(target_os = "macos")]
    {
        builder = builder.icon_as_template(true);
    }
    #[cfg(windows)]
    let active = original.as_ref().map(active_icon);
    if let Some(icon) = &original {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut generation = 0u64;
        loop {
            let mut rows = tauri::async_runtime::spawn_blocking(active_tray_worktrees)
                .await
                .ok()
                .and_then(Result::ok)
                .unwrap_or_default();
            rows.truncate(ROW_LIMIT);
            let Some(changed) = current.lock().ok().map(|state| state.1 != rows)
            else {
                break;
            };
            if changed {
                let next = generation.wrapping_add(1);
                if let Ok(native_menu) = menu(&app, &rows, next) {
                    if tray.set_menu(Some(native_menu)).is_ok() {
                        if let Ok(mut state) = current.lock() {
                            *state = (next, rows);
                        }
                        generation = next;
                    }
                }
            }
            // Only switch after the new menu lands. Retry if the OS refused
            // the mode change, without repeatedly updating an unchanged icon.
            let is_active = current.lock().ok().is_some_and(|state| !state.1.is_empty());
            if show_activity_menu.load(Ordering::Acquire) != is_active
                && tray.set_show_menu_on_left_click(is_active).is_ok()
            {
                show_activity_menu.store(is_active, Ordering::Release);
                if let Some(icon) = if is_active { &active } else { &original } {
                    #[cfg(target_os = "macos")]
                    let _ = tray.set_icon_with_as_template(Some(icon.clone()), true);
                    #[cfg(windows)]
                    let _ = tray.set_icon(Some(icon.clone()));
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
    Ok(())
}
