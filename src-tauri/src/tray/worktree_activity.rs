use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::image::Image;
use serde::Deserialize;
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use crate::agent_progress::{active_tray_worktrees, TrayWorktree};

use super::{app_display_name, request_quit, show_main_window};

const OPEN_WORKTREE: &str = "tray-open-worktree";
const ROW_LIMIT: usize = 10;

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MergeRequestGroups {
    mine: Vec<MergeRequestRow>,
    team: Vec<MergeRequestRow>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MergeRequestRow {
    url: String,
    title: String,
    project: String,
    author: Option<String>,
    number: u64,
    created_at: i64,
}

#[derive(Default)]
pub(super) struct TrayMergeRequests(Mutex<(u8, MergeRequestGroups)>);

fn clean_label(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect()
}

fn safe_mr_destination(raw: &str) -> bool {
    if raw.len() > 2048 {
        return false;
    }
    tauri::Url::parse(raw).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.username().is_empty()
            && url.password().is_none()
            && url.host().is_some()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.path().rsplit_once("/-/merge_requests/").is_some_and(|(project, iid)| {
                project.trim_matches('/').contains('/') && iid.parse::<u64>().is_ok_and(|id| id > 0)
            })
    })
}

pub(super) fn replace_merge_requests(app: &AppHandle, days: u8, mut groups: MergeRequestGroups) -> Result<(), String> {
    if !matches!(days, 1 | 3 | 7) || groups.mine.len() > 5 || groups.team.len() > 5 {
        return Err("Invalid tray merge request snapshot.".into());
    }
    for items in [&mut groups.mine, &mut groups.team] {
        items.retain(|row| safe_mr_destination(&row.url) && row.number > 0);
        for row in items {
            row.title = clean_label(&row.title, 80);
            row.project = clean_label(&row.project, 55);
            row.author = row.author.as_deref().map(|author| clean_label(author, 32)).filter(|author| !author.is_empty());
        }
    }
    *app.state::<TrayMergeRequests>().0.lock().map_err(|_| "Tray activity unavailable.")? = (days, groups);
    Ok(())
}

#[derive(Default, PartialEq, Eq)]
struct MenuRows {
    worktrees: Vec<TrayWorktree>,
    mrs: MergeRequestGroups,
    days: u8,
}

impl MenuRows {
    fn active(&self) -> bool {
        !self.worktrees.is_empty()
    }

    fn has_items(&self) -> bool {
        self.active() || !self.mrs.mine.is_empty() || !self.mrs.team.is_empty()
    }
}

fn recent_mrs(app: &AppHandle) -> (u8, MergeRequestGroups) {
    let (days, mut rows) = app.state::<TrayMergeRequests>().0.lock()
        .map(|state| state.clone()).unwrap_or_default();
    let days = days.max(1);
    let now = chrono::Utc::now().timestamp_millis();
    let oldest = now - i64::from(days) * 86_400_000;
    for group in [&mut rows.mine, &mut rows.team] {
        group.retain(|row| row.created_at > oldest && row.created_at <= now);
    }
    (days, rows)
}

fn menu(app: &AppHandle, rows: &MenuRows, generation: u64) -> tauri::Result<Menu<tauri::Wry>> {
    let mut menu = MenuBuilder::new(app);
    if rows.active() {
        menu = menu.item(&tauri::menu::MenuItem::new(app, "Editing worktrees", false, None::<&str>)?);
    }
    for (index, row) in rows.worktrees.iter().enumerate() {
        let count = row.file_count;
        let files = if count == 1 { "file" } else { "files" };
        menu = menu.text(
            format!("worktree-{generation}-{index}"),
            format!("{} · {} · {count} {files}", row.project, row.worktree),
        );
    }
    let range_label = match rows.days {
        3 => "3 days",
        7 => "1 week",
        _ => "24h",
    };
    let mut range = SubmenuBuilder::new(app, format!("Merge Requests · {range_label}"));
    for (days, label) in [(1, "24h"), (3, "3 days"), (7, "1 week")] {
        range = range.item(&CheckMenuItem::with_id(
            app, format!("range-{days}"), label, true, rows.days.max(1) == days, None::<&str>,
        )?);
    }
    menu = menu.separator().item(&range.build()?);

    for (id, heading, entries) in [
        ("mine", "My Merge Requests", &rows.mrs.mine),
        ("team", "Team Merge Requests", &rows.mrs.team),
    ] {
        if entries.is_empty() {
            continue;
        }
        menu = menu.item(&tauri::menu::MenuItem::new(app, heading, false, None::<&str>)?);
        for (index, row) in entries.iter().enumerate() {
            let author = row.author.as_deref().map(|author| format!(" · @{author}")).unwrap_or_default();
            menu = menu.text(
                format!("{id}-{generation}-{index}"),
                format!("!{} · {}    {}{author}", row.number, row.title, row.project),
            );
        }
    }
    menu.separator()
        .text("open", format!("Open {}", app_display_name()))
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
    for (index, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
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
    app.manage(TrayMergeRequests::default());
    let current = Arc::new(Mutex::new((0u64, MenuRows::default())));
    let menu_targets = Arc::clone(&current);
    let show_activity_menu = Arc::new(AtomicBool::new(false));
    let click_has_menu = Arc::clone(&show_activity_menu);
    let mut builder = TrayIconBuilder::new()
        .tooltip(app_display_name())
        .menu(&menu(app, &MenuRows::default(), 0)?)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "quit" => {
                request_quit(app);
            }
            id => {
                if let Some(days) = id.strip_prefix("range-").and_then(|raw| raw.parse::<u8>().ok()) {
                    if matches!(days, 1 | 3 | 7) {
                        let _ = app.emit_to("main", "tray-mr-range", days);
                    }
                    return;
                }
                let Some((kind, key)) = id.split_once('-') else { return; };
                let Some((generation, index)) = key.split_once('-') else { return; };
                let (Ok(generation), Ok(index)) =
                    (generation.parse::<u64>(), index.parse::<usize>())
                else {
                    return;
                };
                let target = menu_targets.lock().ok().and_then(|state| {
                    if state.0 != generation {
                        return None;
                    }
                    match kind {
                        "worktree" => state.1.worktrees.get(index).map(|row| (OPEN_WORKTREE, row.path.clone())),
                        "mine" => state.1.mrs.mine.get(index).map(|row| ("tray-open-merge-request", row.url.clone())),
                        "team" => state.1.mrs.team.get(index).map(|row| ("tray-open-merge-request", row.url.clone())),
                        _ => None,
                    }
                });
                if let Some((event, destination)) = target {
                    // The existing renderer navigation verifies the exact local
                    // checkout or authorized MR host, and honors leave guards.
                    show_main_window(app);
                    let _ = app.emit_to("main", event, destination);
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
        let mut activity_badge = false;
        loop {
            let mut rows = tauri::async_runtime::spawn_blocking(active_tray_worktrees)
                .await
                .ok()
                .and_then(Result::ok)
                .unwrap_or_default();
            rows.truncate(ROW_LIMIT);
            let (days, mrs) = recent_mrs(&app);
            let rows = MenuRows { worktrees: rows, mrs, days };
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
            let (has_items, editing) = current.lock().ok()
                .map(|state| (state.1.has_items(), state.1.active()))
                .unwrap_or_default();
            if show_activity_menu.load(Ordering::Acquire) != has_items
                && tray.set_show_menu_on_left_click(has_items).is_ok()
            {
                show_activity_menu.store(has_items, Ordering::Release);
            }
            if activity_badge != editing {
                if let Some(icon) = if editing { &active } else { &original } {
                    #[cfg(target_os = "macos")]
                    let result = tray.set_icon_with_as_template(Some(icon.clone()), true);
                    #[cfg(windows)]
                    let result = tray.set_icon(Some(icon.clone()));
                    if result.is_ok() {
                        activity_badge = editing;
                    }
                } else {
                    activity_badge = editing;
                }
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn badge_and_menu_are_independent() {
        let mrs = MergeRequestGroups {
            mine: vec![MergeRequestRow {
                url: "https://git.example/team/repo/-/merge_requests/10".into(),
                title: "Test".into(),
                project: "team/repo".into(),
                author: Some("maya".into()),
                number: 10,
                created_at: 0,
            }],
            team: vec![],
        };
        for editing in [false, true] {
            for new_mrs in [false, true] {
                let rows = MenuRows {
                    days: 1,
                    mrs: if new_mrs { mrs.clone() } else { MergeRequestGroups::default() },
                    worktrees: if editing {
                        vec![TrayWorktree {
                            path: "/unused".into(),
                            project: "repo".into(),
                            worktree: "branch".into(),
                            file_count: 1,
                        }]
                    } else {
                        vec![]
                    },
                };
                assert_eq!(rows.active(), editing);
                assert_eq!(rows.has_items(), editing || new_mrs);
            }
        }
    }

    #[test]
    fn menu_destinations_are_canonical_mr_urls() {
        assert!(safe_mr_destination("https://git.example/group/repo/-/merge_requests/10"));
        assert!(!safe_mr_destination("https://secret@git.example/group/repo/-/merge_requests/10"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/merge_requests/10?debug=1"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/issues/10"));
        assert!(!safe_mr_destination("https://git.example/group/repo/-/merge_requests/10/diffs"));
    }
}
