import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  type AgentConnection,
  type AgentProgressConfig,
  providerName,
  useAgentProgressSettings,
} from "@/features/agent-progress/activity";
import { presentError } from "@/lib/error-summary";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { invoke } from "@/lib/tauri/invoke";
import { SettingsGroup, SettingsHeading, SettingsRow } from "./SettingsLayout";

export function AgentIntegrationsSection() {
  const t = useT();
  const settings = useAgentProgressSettings(true, undefined, true);
  const recentRepos = useSettings().data?.recentRepos;
  const client = useQueryClient();
  const [configRoot, setConfigRoot] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AgentProgressConfig | null>(null);
  const [intent, setIntent] = useState<"install" | "remove">("install");

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ["agent-progress"] });
  };
  const configure = async (
    provider: AgentConnection["provider"],
    action: "preview" | "install" | "remove",
  ) =>
    invoke<AgentProgressConfig>("agent_progress_configure", {
      provider,
      action,
      configRoot:
        provider === "codex" ? configRoot.trim() || undefined : undefined,
    });

  const prepare = async (
    connection: AgentConnection,
    action: "install" | "remove",
  ) => {
    setError("");
    setPending(true);
    setIntent(action);
    try {
      setPreview(await configure(connection.provider, "preview"));
    } catch (err) {
      setError(presentError(err).fullText);
    } finally {
      setPending(false);
    }
  };
  const apply = async () => {
    if (!preview) return;
    setError("");
    setPending(true);
    try {
      await configure(preview.provider, intent);
      setPreview(null);
      await refresh();
    } catch (err) {
      setError(presentError(err).fullText);
    } finally {
      setPending(false);
    }
  };
  const toggle = async (repoPath: string, enabled: boolean) => {
    setPending(true);
    setError("");
    try {
      await invoke("agent_progress_set_scope", { repoPath, enabled });
      await refresh();
    } catch (err) {
      setError(presentError(err).fullText);
    } finally {
      setPending(false);
    }
  };

  const toggleAuto = async (enabled: boolean) => {
    setPending(true);
    setError("");
    try {
      await invoke("agent_progress_set_auto_tracking", { enabled });
      await refresh();
    } catch (err) {
      setError(presentError(err).fullText);
    } finally {
      setPending(false);
    }
  };

  const auto = settings.data?.autoTrackRegistered === true;
  const roots = settings.data?.scopeRoots ?? [];
  const repos = Array.from(
    new Map([
      ...roots.map((path) => [path, undefined] as const),
      ...(recentRepos ?? []).map((repo) => [repo.path, repo.name] as const),
    ]),
  );

  return (
    <div className="space-y-6">
      <SettingsHeading
        title={t("Agent integrations")}
        description={t(
          "See local Codex and Claude Code file activity in Worktrees and Changes.",
        )}
      />
      <SettingsGroup title={t("Local agents")}>
        {settings.isPending && (
          <div
            role="status"
            className="px-4 py-3 text-xs text-muted-foreground"
          >
            {t("Loading agent integrations…")}
          </div>
        )}
        {settings.isError && (
          <SettingsRow
            control={
              <Button variant="outline" onClick={() => void settings.refetch()}>
                {t("Retry")}
              </Button>
            }
          >
            <p role="alert">{t("Could not load agent integrations.")}</p>
          </SettingsRow>
        )}
        {settings.data?.providers.map((connection) => (
          <SettingsRow
            key={connection.provider}
            control={
              <Button
                size="sm"
                variant="outline"
                disabled={pending || connection.supported === false}
                onClick={() =>
                  void prepare(
                    connection,
                    connection.installed ? "remove" : "install",
                  )
                }
              >
                {t(connection.installed ? "Disconnect" : "Connect")}
              </Button>
            }
          >
            <p className="text-sm font-medium text-foreground">
              {providerName(connection.provider)}
            </p>
            <p>
              {connection.supported === false
                ? t("Automatic setup is available on macOS and Linux.")
                : !connection.installed
                  ? t("Not connected")
                  : connection.lastEventAt
                    ? `${t("Last event")}: ${new Date(connection.lastEventAt).toLocaleString()}`
                    : t("Installed · waiting for an event")}
            </p>
            {connection.installed &&
              connection.provider === "codex" &&
              !connection.lastEventAt && (
                <p>
                  {t(
                    "Review and trust the hook in Codex Settings → Hooks or /hooks.",
                  )}
                </p>
              )}
            <p className="break-all font-mono">{connection.configPath}</p>
          </SettingsRow>
        ))}
        {settings.data?.providers.some(
          (provider) =>
            provider.provider === "codex" && provider.supported !== false,
        ) && (
          <SettingsRow
            control={
              <Input
                id="agent-codex-home"
                className="w-52"
                placeholder="~/.codex"
                value={configRoot}
                onChange={(event) => setConfigRoot(event.target.value)}
                disabled={pending}
              />
            }
          >
            <label
              htmlFor="agent-codex-home"
              className="text-sm font-medium text-foreground"
            >
              {t("Custom Codex Home")}
            </label>
            <p>{t("Optional. Leave blank to use the detected Codex Home.")}</p>
          </SettingsRow>
        )}
      </SettingsGroup>
      <SettingsGroup title={t("Tracked repositories")}>
        <SettingsRow
          control={
            <Switch
              id="agent-auto-track"
              aria-describedby="agent-auto-track-hint"
              checked={auto}
              disabled={pending || !settings.data}
              onCheckedChange={(checked) => void toggleAuto(checked)}
            />
          }
        >
          <label
            htmlFor="agent-auto-track"
            className="block cursor-pointer text-sm font-medium text-foreground"
          >
            {t("Automatically track added repositories")}
          </label>
          <p id="agent-auto-track-hint">
            {t(
              "Track local edits only in repositories already added to GitEverything and their linked worktrees. Turning this off restores your manual selections.",
            )}
          </p>
        </SettingsRow>
        {auto ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            {t("Source code, prompts, and patch contents are not sent.")}
          </p>
        ) : (
          <>
            <p className="px-4 py-3 text-xs text-muted-foreground">
              {t(
                "Only selected repositories and their linked worktrees are tracked. Source code, prompts, and patch contents are not sent.",
              )}
            </p>
            {repos.length === 0 && (
              <p className="px-4 py-3 text-xs text-muted-foreground">
                {t("Open a repository to make it available here.")}
              </p>
            )}
            {repos.map(([path, name]) => {
              const enabled = roots.includes(path);
              return (
                <SettingsRow
                  key={path}
                  control={
                    <Button
                      size="sm"
                      variant="outline"
                      aria-pressed={enabled}
                      aria-label={`${t(enabled ? "Stop tracking" : "Track repository")}: ${name ?? path}`}
                      disabled={pending || !settings.data}
                      onClick={() => void toggle(path, !enabled)}
                    >
                      {t(enabled ? "Stop tracking" : "Track repository")}
                    </Button>
                  }
                >
                  {name && (
                    <p className="text-sm font-medium text-foreground">
                      {name}
                    </p>
                  )}
                  <p className="break-all font-mono">{path}</p>
                </SettingsRow>
              );
            })}
          </>
        )}
      </SettingsGroup>
      {error && !preview && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => !open && !pending && setPreview(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-8">
              {t(
                intent === "install"
                  ? "Install local hooks"
                  : "Remove local hooks",
              )}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Only GitEverything’s entries are changed. Existing hooks are kept.",
              )}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <>
              <p className="break-all rounded-md bg-muted p-2 font-mono text-xs">
                {preview.configPath}
              </p>
              {intent === "install" && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {preview.changes.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setPreview(null)}
            >
              {t("Cancel")}
            </Button>
            <Button disabled={pending} onClick={() => void apply()}>
              {t(intent === "install" ? "Install hooks" : "Remove hooks")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
