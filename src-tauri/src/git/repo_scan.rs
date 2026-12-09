use std::fs::{self, Metadata};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::error::{AppError, AppResult};

const MAX_ENTRIES: usize = 200_000;
const MAX_REPOS: usize = 2_000;
const SCAN_BUDGET: Duration = Duration::from_secs(30);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRepository {
    path: String,
    name: String,
    bare: bool,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoScan {
    repositories: Vec<ScanRepository>,
    skipped: usize,
    limited: bool,
}

fn path_is_link(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Also exclude junctions and volume mount points, not just symlinks.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}

fn plain_metadata(path: &Path) -> Option<Metadata> {
    fs::symlink_metadata(path)
        .ok()
        .filter(|metadata| !path_is_link(metadata))
}

fn is_git_directory(path: &Path) -> bool {
    plain_metadata(&path.join("HEAD")).is_some_and(|m| m.is_file())
        && plain_metadata(&path.join("objects")).is_some_and(|m| m.is_dir())
        && plain_metadata(&path.join("refs")).is_some_and(|m| m.is_dir())
}

fn scan(root: PathBuf, max_entries: usize, max_repos: usize, budget: Duration) -> io::Result<RepoScan> {
    // Opening the root independently distinguishes inaccessible roots from
    // unreadable children (only the latter permit a partial result).
    let root_entries = fs::read_dir(&root)?;
    let started = Instant::now();
    let mut result = RepoScan::default();
    let mut entries = 0;
    let mut stack = Vec::new();
    let mut next = Some((root, root_entries));
    loop {
        if started.elapsed() >= budget {
            result.limited = true;
            break;
        }
        if let Some((path, children)) = next.take() {
            // Auto Scan only imports standalone main checkouts. A .git file
            // points elsewhere (for example, a linked worktree or submodule);
            // leave it unopened. Bare storage is never an import candidate.
            let marker = path.join(".git");
            let main_checkout =
                plain_metadata(&marker).is_some_and(|m| m.is_dir()) && is_git_directory(&marker);
            let bare = !main_checkout && is_git_directory(&path);
            if main_checkout {
                if result.repositories.len() == max_repos {
                    result.limited = true;
                    break;
                }
                if let Some(full_path) = path.to_str() {
                    let name = path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or(full_path);
                    result.repositories.push(ScanRepository {
                        path: full_path.to_owned(),
                        name: name.to_owned(),
                        bare: false,
                    });
                } else {
                    result.skipped += 1;
                }
            }
            // Keep at most one directory handle per level. A bare repository
            // contains Git storage rather than a nested checkout tree.
            if !bare {
                stack.push(children);
            }
        }
        let Some(children) = stack.last_mut() else {
            break;
        };
        let Some(child) = children.next() else {
            stack.pop();
            continue;
        };
        entries += 1;
        if entries > max_entries {
            result.limited = true;
            break;
        }
        let Ok(child) = child else {
            result.skipped += 1;
            continue;
        };
        if child.file_name() == ".git" {
            continue;
        }
        let Ok(kind) = child.file_type() else {
            result.skipped += 1;
            continue;
        };
        if !kind.is_dir() {
            continue;
        }
        let child_path = child.path();
        match fs::symlink_metadata(&child_path) {
            Ok(meta) if meta.is_dir() && !path_is_link(&meta) => match fs::read_dir(&child_path) {
                Ok(children) => next = Some((child_path, children)),
                Err(_) => result.skipped += 1,
            },
            Ok(_) => {}
            Err(_) => result.skipped += 1,
        }
    }
    result.repositories.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    Ok(result)
}

#[tauri::command]
pub async fn scan_local_repositories(path: String) -> AppResult<RepoScan> {
    let path = PathBuf::from(path);
    if !path.is_absolute() {
        return Err(AppError::Command("Choose an absolute folder path to scan.".into()));
    }
    tokio::task::spawn_blocking(move || scan(path, MAX_ENTRIES, MAX_REPOS, SCAN_BUDGET))
        .await
        .map_err(|e| AppError::Command(format!("Could not scan the folder: {e}")))?
        .map_err(AppError::from)
}

// Device / inode identifies an actual checkout directory independent of how
// the user spelled it on case-insensitive volumes. Linked worktrees have
// distinct directories even though they share Git storage.
#[cfg(unix)]
fn checkout_directory_key(path: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    let metadata = fs::metadata(path).ok()?;
    (metadata.is_dir() && metadata.ino() != 0)
        .then(|| format!("{}:{}", metadata.dev(), metadata.ino()))
}

#[cfg(not(unix))]
fn checkout_directory_key(path: &Path) -> Option<String> {
    let canonical = dunce::canonicalize(path).ok()?;
    if !canonical.is_dir() {
        return None;
    }
    Some(canonical.to_str()?.to_owned())
}

/// Read-only, bounded lookup for Repositories registration; never opens Git
/// or assumes that two differently spelled paths refer to one directory.
#[tauri::command]
pub async fn local_checkout_directory_keys(paths: Vec<String>) -> AppResult<Vec<Option<String>>> {
    if paths.len() > MAX_REPOS + 400 {
        return Err(AppError::InvalidArgument(
            "Too many checkout directories.".into(),
        ));
    }
    let budget = Duration::from_secs(4);
    let lookup = tokio::task::spawn_blocking(move || {
        let started = Instant::now();
        paths
            .iter()
            .map(|path| {
                let path = Path::new(path);
                if started.elapsed() < budget && path.is_absolute() {
                    checkout_directory_key(path)
                } else {
                    None
                }
            })
            .collect()
    });
    tokio::time::timeout(budget, lookup)
        .await
        .map_err(|_| AppError::Command("Checkout directory lookup timed out.".into()))?
        .map_err(|e| AppError::Command(format!("Could not identify checkout directories: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git_dir(path: &Path) {
        fs::create_dir_all(path.join("objects")).unwrap();
        fs::create_dir_all(path.join("refs")).unwrap();
        fs::write(path.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }

    #[test]
    fn directory_identity_distinguishes_checkouts_and_matches_real_aliases() {
        let tmp = tempfile::tempdir().unwrap();
        let upper = tmp.path().join("Project");
        let lower = tmp.path().join("project");
        let linked = tmp.path().join("project-linked");
        fs::create_dir(&upper).unwrap();
        fs::create_dir(&linked).unwrap();
        fs::write(linked.join(".git"), b"gitdir: ../Project/.git/worktrees/linked").unwrap();
        let upper_key = checkout_directory_key(&upper).unwrap();
        assert_eq!(
            checkout_directory_key(&upper.join(".")),
            Some(upper_key.clone())
        );
        assert_ne!(checkout_directory_key(&linked), Some(upper_key.clone()));
        match fs::create_dir(&lower) {
            Ok(()) => assert_ne!(checkout_directory_key(&lower), Some(upper_key)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                assert_eq!(checkout_directory_key(&lower), Some(upper_key))
            }
            Err(error) => panic!("could not create checkout fixture: {error}"),
        }
    }

    #[test]
    fn scans_only_main_checkouts_and_does_not_enter_git_storage() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("projects");
        git_dir(&root.join(".git"));
        git_dir(&root.join("team/project/.git"));
        git_dir(&root.join(".git/objects/not-a-checkout/.git"));
        git_dir(&root.join("backup.git"));
        git_dir(&root.join("backup.git/objects/not-a-checkout/.git"));
        let linked = root.join("linked");
        fs::create_dir_all(&linked).unwrap();
        fs::write(linked.join(".git"), "gitdir: ../.git/worktrees/linked\n").unwrap();
        let submodule = root.join("vendor/submodule");
        fs::create_dir_all(&submodule).unwrap();
        fs::write(submodule.join(".git"), "gitdir: ../../.git/modules/submodule\n").unwrap();
        fs::create_dir_all(root.join("not-git/.git")).unwrap();

        let linked_only = scan(linked, 1000, 100, SCAN_BUDGET).unwrap();
        assert!(linked_only.repositories.is_empty());
        assert!(!linked_only.limited);
        assert_eq!(linked_only.skipped, 0);

        let result = scan(root, 1000, 100, SCAN_BUDGET).unwrap();
        let found: Vec<_> = result
            .repositories
            .iter()
            .map(|r| (r.name.as_str(), r.bare))
            .collect();
        assert_eq!(found, [("projects", false), ("project", false)]);
        assert!(!result.limited);
        assert_eq!(result.skipped, 0);
    }

    #[test]
    fn reports_partial_results_when_scan_budgets_are_reached() {
        let tmp = tempfile::tempdir().unwrap();
        git_dir(&tmp.path().join("one/.git"));
        git_dir(&tmp.path().join("two/.git"));
        assert!(scan(tmp.path().to_owned(), 1, 100, SCAN_BUDGET).unwrap().limited);
        let capped = scan(tmp.path().to_owned(), 1000, 1, SCAN_BUDGET).unwrap();
        assert!(capped.limited);
        assert_eq!(capped.repositories.len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_directory_symlinks_inside_the_root() {
        let root = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        git_dir(&external.path().join(".git"));
        std::os::unix::fs::symlink(external.path(), root.path().join("outside")).unwrap();
        std::os::unix::fs::symlink(root.path(), root.path().join("cycle")).unwrap();
        let linked_marker = root.path().join("linked-git-marker");
        fs::create_dir(&linked_marker).unwrap();
        std::os::unix::fs::symlink(external.path().join(".git"), linked_marker.join(".git")).unwrap();
        let result = scan(root.path().to_owned(), 1000, 100, SCAN_BUDGET).unwrap();
        assert!(result.repositories.is_empty());
        assert!(!result.limited);
    }
}
