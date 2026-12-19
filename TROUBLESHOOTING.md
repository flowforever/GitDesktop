# GitEverything troubleshooting

Start with the [illustrated user manual](https://flowforever.github.io/GitEverything/en/troubleshooting/) ([简体中文](https://flowforever.github.io/GitEverything/zh-CN/troubleshooting/)). These instructions apply to the formal release of the flowforever fork, not to upstream GitDesktop builds.

## An update check fails

Open **Settings → About**, note the installed version, and run **Check for updates**. A failed request is different from a successful check that found no later version. The stable updater uses a public GitHub release asset and does not depend on a GitHub CLI login.

You can time the request independently of the app, without updating anything:

```sh
curl -fsSL --max-time 10 -o /dev/null \
  -w 'HTTP %{http_code} · %{time_total}s\n' \
  https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json
```

A successful curl request does not prove the app used the same networking settings. Older versions show a generic failure message and may not expose the underlying updater error. For immediate recovery, download the correct stable installer from [GitEverything Releases](https://github.com/flowforever/GitEverything/releases/latest).

## The app exits unexpectedly

- **macOS**: open **Console → Crash Reports** and look for the app or the `gitdesktop-flowforever` process around the failure time. Reports can also be in `~/Library/Logs/DiagnosticReports/`. You can try a live stream with `log stream --style compact --info --predicate 'process == "gitdesktop-flowforever"'`; the absence of entries does not rule out a failure.
- **Windows**: in Event Viewer, open **Windows Logs → Application** and look for an **Application Error** from the GitEverything process. Check the faulting application name, exception code, and fault offset. The formal installer and Start menu may retain **GitDesktop Flowforever** for compatibility.
- **Linux**: when using an AppImage, run the downloaded file from a terminal and inspect its standard error. On a systemd installation, inspect the most recent matching crash with `coredumpctl list`.

## A tool or provider is missing

**Settings → About** shows which tools are installed and signed in. GitHub review and Actions features can require `gh`, GitLab features can require `glab`, and AI surfaces have separate provider or CLI requirements. Confirm the host, account and checkout before changing any credentials.

## Share only the necessary details

Record the app version, OS, failure time, and shortest reproduction. Before sharing logs or screenshots, remove tokens, private paths, and proprietary data. For a fork-specific issue, use the communication channel you already have with the fork maintainer. Do not submit a private vulnerability to a public issue; see [SECURITY.md](SECURITY.md).
