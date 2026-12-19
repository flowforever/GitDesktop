//! Jira-only encrypted local storage, shared by the desktop and standalone MCP.
//!
//! A randomly generated key is kept in a separate per-user app config directory;
//! nothing is read from the OS credential store. This protects a copied credential
//! record without its key, not an adversary who can read both as the same OS user.
use std::fs::{self, DirBuilder, File, OpenOptions};
use std::io::{self, Read, Write as _};
use std::path::{Path, PathBuf};

use ring::{
    aead, digest,
    rand::{SecureRandom as _, SystemRandom},
};
use serde::{de::DeserializeOwned, Serialize};
use zeroize::Zeroizing;

use crate::{
    app_identity::APP_IDENTIFIER,
    error::{AppError, AppResult},
};

const MAGIC: &[u8] = b"GDEJIRA\x01";
const KEY_BYTES: usize = 32;
const MAX_RECORD_BYTES: usize = 64 * 1024;

fn unavailable() -> AppError {
    AppError::Jira("Could not access the encrypted local Jira credentials. Check the app's local storage permissions, then reconnect Jira in Settings.".into())
}

struct Vault {
    records: PathBuf,
    keys: PathBuf,
}

impl Vault {
    fn local() -> AppResult<Self> {
        let app_data = dirs::data_local_dir()
            .ok_or_else(unavailable)?
            .join(APP_IDENTIFIER);
        let app_config = dirs::config_local_dir()
            .ok_or_else(unavailable)?
            .join(APP_IDENTIFIER);
        Ok(Self {
            records: app_data.join("jira-credentials"),
            keys: app_config.join("jira-vault-key"),
        })
    }

    fn record_path(&self, scope: &str) -> PathBuf {
        use std::fmt::Write as _;
        let mut name = String::new();
        for byte in digest::digest(&digest::SHA256, scope.as_bytes()).as_ref() {
            write!(name, "{byte:02x}").expect("writing to String cannot fail");
        }
        self.records.join(name)
    }

    fn key(&self, create: bool) -> AppResult<aead::LessSafeKey> {
        let path = self.keys.join("key.v1");
        let bytes = match read_private(&path, KEY_BYTES)? {
            Some(bytes) => Zeroizing::new(bytes),
            None if create => {
                private_dir(&self.keys)?;
                let mut original = Zeroizing::new(vec![0; KEY_BYTES]);
                SystemRandom::new()
                    .fill(&mut original)
                    .map_err(|_| unavailable())?;
                let mut temporary =
                    tempfile::NamedTempFile::new_in(&self.keys).map_err(|_| unavailable())?;
                temporary
                    .write_all(&original)
                    .and_then(|()| temporary.as_file().sync_all())
                    .map_err(|_| unavailable())?;
                // The desktop and MCP can race on first connection. Never replace a winner's key.
                match temporary.persist_noclobber(&path) {
                    Ok(_) => original,
                    Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => {
                        Zeroizing::new(read_private(&path, KEY_BYTES)?.ok_or_else(unavailable)?)
                    }
                    Err(_) => return Err(unavailable()),
                }
            }
            None => return Err(unavailable()),
        };
        aead::UnboundKey::new(&aead::CHACHA20_POLY1305, &bytes)
            .map(aead::LessSafeKey::new)
            .map_err(|_| unavailable())
    }

    fn save<T: Serialize>(&self, scope: &str, value: &T) -> AppResult<()> {
        let mut plaintext = Zeroizing::new(serde_json::to_vec(value).map_err(|_| unavailable())?);
        if plaintext.len() > MAX_RECORD_BYTES - MAGIC.len() - aead::NONCE_LEN - aead::MAX_TAG_LEN {
            return Err(unavailable());
        }
        let mut nonce = [0; aead::NONCE_LEN];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| unavailable())?;
        private_dir(&self.records)?;
        let key = self.key(true)?;
        key.seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(scope.as_bytes()),
            &mut *plaintext,
        )
        .map_err(|_| unavailable())?;
        let mut temporary =
            tempfile::NamedTempFile::new_in(&self.records).map_err(|_| unavailable())?;
        temporary
            .write_all(MAGIC)
            .and_then(|()| temporary.write_all(&nonce))
            .and_then(|()| temporary.write_all(&plaintext))
            .and_then(|()| temporary.as_file().sync_all())
            .map_err(|_| unavailable())?;
        temporary
            .persist(self.record_path(scope))
            .map_err(|_| unavailable())?;
        Ok(())
    }

    fn load<T: DeserializeOwned>(&self, scope: &str) -> AppResult<Option<T>> {
        let Some(bytes) = read_private(&self.record_path(scope), MAX_RECORD_BYTES)? else {
            return Ok(None);
        };
        let mut bytes = Zeroizing::new(bytes);
        let payload = bytes.strip_prefix(MAGIC).ok_or_else(unavailable)?;
        let nonce = payload.get(..aead::NONCE_LEN).ok_or_else(unavailable)?;
        let nonce = aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| unavailable())?;
        let plaintext = self
            .key(false)?
            .open_in_place(
                nonce,
                aead::Aad::from(scope.as_bytes()),
                &mut bytes[MAGIC.len() + aead::NONCE_LEN..],
            )
            .map_err(|_| unavailable())?;
        serde_json::from_slice(plaintext)
            .map(Some)
            .map_err(|_| unavailable())
    }

    fn clear(&self, scope: &str) -> AppResult<()> {
        match fs::remove_file(self.record_path(scope)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(unavailable()),
        }
    }
}

fn private_dir(path: &Path) -> AppResult<()> {
    fs::create_dir_all(path.parent().ok_or_else(unavailable)?).map_err(|_| unavailable())?;
    let builder = DirBuilder::new();
    #[cfg(unix)]
    let builder = {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = builder;
        builder.mode(0o700);
        builder
    };
    match builder.create(path) {
        Ok(()) => (),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
        Err(_) => return Err(unavailable()),
    }
    let meta = fs::symlink_metadata(path).map_err(|_| unavailable())?;
    if !meta.is_dir() || !private_metadata(&meta) {
        return Err(unavailable());
    }
    Ok(())
}

fn private_metadata(meta: &fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // SAFETY: geteuid has no arguments and no memory safety preconditions.
        if meta.mode() & 0o077 != 0 || meta.uid() != unsafe { libc::geteuid() } {
            return false;
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Do not follow reparse points, including directory junctions.
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !meta.file_type().is_symlink()
}

fn read_private(path: &Path, limit: usize) -> AppResult<Option<Vec<u8>>> {
    for target in [path.parent().ok_or_else(unavailable)?, path] {
        let meta = match fs::symlink_metadata(target) {
            Ok(meta) => meta,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err(unavailable()),
        };
        if !private_metadata(&meta) || (target == path && !meta.is_file()) {
            return Err(unavailable());
        }
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file: File = match options.open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(unavailable()),
    };
    let meta = file.metadata().map_err(|_| unavailable())?;
    if !meta.is_file() || !private_metadata(&meta) {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| unavailable())?;
    if bytes.len() > limit {
        return Err(unavailable());
    }
    Ok(Some(bytes))
}

pub(super) async fn save<T: Serialize + Send + 'static>(scope: String, value: T) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || Vault::local()?.save(&scope, &value))
        .await
        .map_err(|_| unavailable())?
}

pub(super) async fn load<T: DeserializeOwned + Send + 'static>(
    scope: String,
) -> AppResult<Option<T>> {
    tauri::async_runtime::spawn_blocking(move || Vault::local()?.load(&scope))
        .await
        .map_err(|_| unavailable())?
}

pub(super) async fn clear(scope: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || Vault::local()?.clear(&scope))
        .await
        .map_err(|_| unavailable())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_roundtrip_from_fresh_handle_and_disconnect() {
        let tmp = tempfile::tempdir().unwrap();
        let new = || Vault {
            records: tmp.path().join("records"),
            keys: tmp.path().join("keys"),
        };
        let site = "cloud:sample.atlassian.net";
        let token = "fixture API token across app restarts";
        assert_eq!(new().load::<String>(site).unwrap(), None);
        assert!(!new().keys.exists());
        new().save(site, &token).unwrap();
        let raw = fs::read(new().record_path(site)).unwrap();
        assert!(!raw
            .windows(token.len())
            .any(|window| window == token.as_bytes()));
        assert_eq!(new().load::<String>(site).unwrap().as_deref(), Some(token));
        new().save(site, &token).unwrap();
        assert_ne!(fs::read(new().record_path(site)).unwrap(), raw);
        new().clear(site).unwrap();
        new().clear(site).unwrap();
        assert_eq!(new().load::<String>(site).unwrap(), None);
    }

    #[test]
    fn simultaneous_first_saves_share_one_key() {
        let tmp = tempfile::tempdir().unwrap();
        let vault = Vault {
            records: tmp.path().join("records"),
            keys: tmp.path().join("keys"),
        };
        let start = std::sync::Barrier::new(2);
        std::thread::scope(|scope| {
            let a = scope.spawn(|| {
                start.wait();
                vault.save("a", &"first")
            });
            let b = scope.spawn(|| {
                start.wait();
                vault.save("b", &"second")
            });
            a.join().unwrap().unwrap();
            b.join().unwrap().unwrap();
        });
        assert_eq!(vault.load::<String>("a").unwrap().as_deref(), Some("first"));
        assert_eq!(
            vault.load::<String>("b").unwrap().as_deref(),
            Some("second")
        );
    }

    #[test]
    fn wrong_site_tampering_and_key_loss_fail_closed() {
        let tmp = tempfile::tempdir().unwrap();
        let vault = Vault {
            records: tmp.path().join("records"),
            keys: tmp.path().join("keys"),
        };
        let a = "data-center:https://jira.example.test/team-a";
        let b = "data-center:https://jira.example.test/team-b";
        vault.save(a, &"fixture").unwrap();
        let source = vault.record_path(a);
        fs::copy(&source, vault.record_path(b)).unwrap();
        assert!(vault.load::<String>(b).is_err());
        let mut bytes = fs::read(&source).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        fs::write(&source, bytes).unwrap();
        assert!(vault.load::<String>(a).is_err());
        vault.save(a, &"replacement").unwrap();
        fs::remove_file(vault.keys.join("key.v1")).unwrap();
        assert!(vault.load::<String>(a).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn key_and_records_are_private_and_symlink_read_fails_closed() {
        use std::os::unix::fs::{symlink, PermissionsExt as _};
        let tmp = tempfile::tempdir().unwrap();
        let vault = Vault {
            records: tmp.path().join("records"),
            keys: tmp.path().join("keys"),
        };
        vault.save("a", &"fixture").unwrap();
        let key = vault.keys.join("key.v1");
        let record = vault.record_path("a");
        for (path, mode) in [
            (&vault.keys, 0o700),
            (&vault.records, 0o700),
            (&key, 0o600),
            (&record, 0o600),
        ] {
            assert_eq!(
                fs::metadata(path).unwrap().permissions().mode() & 0o777,
                mode
            );
        }
        fs::rename(&key, vault.keys.join("renamed")).unwrap();
        symlink(vault.keys.join("renamed"), &key).unwrap();
        assert!(vault.load::<String>("a").is_err());
    }
}
