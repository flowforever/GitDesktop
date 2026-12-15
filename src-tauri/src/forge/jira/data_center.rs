//! Read-only Jira Data Center API v2. The exact HTTPS base URL (including its
//! context path) scopes the PAT. The client verifies TLS and never redirects.
use super::{account_info_from_myself, JiraAccountInfo, JiraStoredAccount, JiraUser};
use crate::error::{AppError, AppResult};
use std::{sync::OnceLock, time::Duration};
use tauri_plugin_http::reqwest::{redirect, Client, Url};

const KEY_TOKEN: &str = "jira-data-center-pat";

pub(super) fn site(input: &str) -> AppResult<String> {
    let invalid = || {
        AppError::Jira("Enter the Jira Data Center HTTPS base URL, including its context path (for example https://jira.example.com/jira).".into())
    };
    let input = input.trim();
    let Some(rest) = input.strip_prefix("https://") else {
        return Err(invalid());
    };
    if input.contains(['\\', '%'])
        || rest
            .split('/')
            .next()
            .is_some_and(|authority| authority.contains('@'))
        || input.split('/').any(|part| matches!(part, "." | ".."))
    {
        return Err(invalid());
    }
    let parsed = Url::parse(input).map_err(|_| invalid())?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.host_str().is_none()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !parsed
            .path()
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._~-".contains(c))
    {
        return Err(invalid());
    }
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

fn namespace(site: &str) -> String {
    // Encode the complete canonical base: forge references reject ':' and '/',
    // and context paths and non-default ports must remain distinct.
    use std::fmt::Write as _;

    let mut name = String::from("jira-data-center-");
    for byte in site.bytes() {
        write!(&mut name, "{byte:02x}").expect("writing to String cannot fail");
    }
    name
}

fn client() -> AppResult<&'static Client> {
    static CLIENT: OnceLock<Option<Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(Duration::from_secs(10))
                .timeout(Duration::from_secs(30))
                .https_only(true)
                .redirect(redirect::Policy::none())
                .build()
                .ok()
        })
        .as_ref()
        .ok_or_else(|| AppError::Jira("Could not initialize the Data Center TLS client.".into()))
}

async fn pat(base: &str) -> AppResult<Option<String>> {
    let name = namespace(base);
    tauri::async_runtime::spawn_blocking(move || {
        crate::secrets::read_forge_secret(&name, KEY_TOKEN)
    })
    .await
    .map_err(|_| AppError::Jira("Could not read the Data Center credential.".into()))?
}

async fn get_with<T: serde::de::DeserializeOwned>(
    base: &str,
    token: &str,
    path: &str,
    query: &[(&str, &str)],
) -> AppResult<T> {
    let mut response = client()?.get(format!("{base}/rest/api/2/{path}"))
        .header("Accept", "application/json").bearer_auth(token).query(query)
        .send().await.map_err(|_| AppError::Jira(
            "Could not reach Jira Data Center. Check the URL, TLS certificate, and network or VPN.".into()
        ))?;
    if !response.status().is_success() {
        return Err(AppError::Jira(format!(
            "Jira Data Center returned HTTP {}. Check the site URL and PAT access; redirects are not followed.",
            response.status().as_u16()
        )));
    }
    const MAX_BODY: usize = 8 * 1024 * 1024;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unreadable())? {
        if bytes.len() + chunk.len() > MAX_BODY {
            return Err(AppError::Jira(
                "The Jira Data Center response is too large.".into(),
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| unreadable())
}

fn unreadable() -> AppError {
    AppError::Jira("Jira Data Center returned an unreadable response.".into())
}

fn identity(me: JiraUser) -> AppResult<JiraAccountInfo> {
    let info = account_info_from_myself(me, "");
    if info.account_id.trim().is_empty() {
        return Err(unreadable());
    }
    Ok(info)
}

pub(super) async fn get<T: serde::de::DeserializeOwned>(
    base: &str,
    path: &str,
    query: &[(&str, &str)],
) -> AppResult<T> {
    let token = pat(base).await?.filter(|t| !t.is_empty()).ok_or_else(|| {
        AppError::Jira("Connect this Jira Data Center site in Settings first.".into())
    })?;
    get_with(base, &token, path, query).await
}

pub(super) async fn validate(base: &str) -> AppResult<JiraAccountInfo> {
    identity(get(base, "myself", &[]).await?)
}

pub(super) async fn connect(base: &str, token: &str) -> AppResult<JiraAccountInfo> {
    let token = token.trim();
    if token.is_empty() {
        return Err(AppError::InvalidArgument(
            "A Jira Data Center PAT is required.".into(),
        ));
    }
    let info = identity(get_with(base, token, "myself", &[]).await?)?;
    let (name, token) = (namespace(base), token.to_string());
    tauri::async_runtime::spawn_blocking(move || {
        crate::secrets::set_forge_secret(&name, KEY_TOKEN, &token)
    })
    .await
    .map_err(|_| AppError::Jira("Could not save the Data Center credential.".into()))??;
    Ok(info)
}

pub(super) async fn account(base: &str) -> AppResult<Option<JiraStoredAccount>> {
    Ok(pat(base)
        .await?
        .filter(|t| !t.is_empty())
        .map(|_| JiraStoredAccount {
            email: String::new(),
        }))
}

pub(super) async fn clear(base: &str) -> AppResult<()> {
    let name = namespace(base);
    tauri::async_runtime::spawn_blocking(move || {
        crate::secrets::delete_forge_secret(&name, KEY_TOKEN)
    })
    .await
    .map_err(|_| AppError::Jira("Could not remove the Data Center credential.".into()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_includes_the_https_context_path_and_rejects_unsafe_urls() {
        let base = site(" https://JIRA.example.test:443/jira/ ").unwrap();
        assert_eq!(base, "https://jira.example.test/jira");
        assert_ne!(namespace(&base), namespace("https://jira.example.test"));
        for bad in [
            "http://jira.example.test",
            "https://u@jira.example.test",
            "https://jira.example.test/jira?x=1",
            "https://jira.example.test/jira#x",
            "https://jira.example.test/jira/../",
            "https://jira.example.test/%2e%2e/jira",
            "https://jira.example.test\\evil.test",
        ] {
            assert!(site(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn credential_namespace_uses_safe_characters_and_keeps_sites_distinct() {
        let sites = [
            "https://jira.example.test",
            "https://jira.example.test/jira",
            "https://jira.example.test:8443/jira",
            "https://[2001:db8::1]/jira",
        ];
        let names: std::collections::HashSet<_> = sites
            .into_iter()
            .map(|url| namespace(&site(url).unwrap()))
            .collect();
        assert_eq!(names.len(), sites.len());
        assert!(names.iter().all(|name| name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))));
        assert_eq!(
            namespace(&site("https://JIRA.example.test:443/jira/").unwrap()),
            namespace("https://jira.example.test/jira")
        );
    }

    #[test]
    fn v2_identity_requires_an_account_name_or_id() {
        let me =
            serde_json::from_str(r#"{ "name": "sample", "displayName": "Example User" }"#).unwrap();
        assert_eq!(identity(me).unwrap().account_id, "sample");
        assert!(identity(serde_json::from_str(r#"{ "status": "OK" }"#).unwrap()).is_err());
    }
}
