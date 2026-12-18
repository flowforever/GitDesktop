import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { presentError } from "@/lib/error-summary";
import { useT } from "@/lib/i18n/runtime";
import {
  jiraAccount,
  jiraClearAccount,
  jiraSetAccount,
  jiraValidate,
} from "@/lib/jira/api";
import {
  type JiraConnectionKind,
  normalizeJiraConnection,
} from "@/lib/jira/connection";
import { changeJiraCredential } from "@/lib/jira/credential-scope";
import { JIRA_CATALOG_KEY, useJiraCatalog } from "@/lib/jira/queries";
import {
  type JiraCatalog,
  type JiraConnection,
  updateJiraCatalog,
} from "@/lib/jira/store";

export function JiraConnectionsSection() {
  const t = useT();
  const catalog = useJiraCatalog();
  const cache = useQueryClient();
  const formId = useId();
  const [editing, setEditing] = useState<JiraConnection | "new" | null>(null);
  const [kind, setKind] = useState<JiraConnectionKind>("cloud");
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function openForm(connection?: JiraConnection) {
    setEditing(connection ?? "new");
    setName(connection?.name ?? "");
    setSite(connection?.site ?? "");
    setKind(connection?.kind ?? "cloud");
    setEmail("");
    setToken("");
    setError("");
    setNotice("");
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError(presentError(failure).summary);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const canonical = normalizeJiraConnection(kind, site);
    if (
      editing === "new" &&
      catalog.data?.connections.some((c) => c.site === canonical)
    )
      throw new Error(t("This Jira site is already in the list."));
    await changeJiraCredential(canonical, "active", async () => {
      let account: Awaited<ReturnType<typeof jiraValidate>>;
      if (token.trim()) {
        if (kind === "cloud" && !email.trim())
          throw new Error(t("Enter the Jira Cloud account email."));
        account = await jiraSetAccount(
          canonical,
          kind === "cloud" ? email.trim() : "",
          token,
        );
      } else {
        if (!(await jiraAccount(canonical)))
          throw new Error(
            t("Enter a Jira API token or Data Center personal access token."),
          );
        account = await jiraValidate(canonical);
      }
      await update((previous) => {
        const entry = {
          site: canonical,
          kind,
          name: name.trim() || canonical,
          accountId: account.accountId,
          revision: crypto.randomUUID(),
        };
        const found = previous.connections.some((c) => c.site === canonical);
        return {
          ...previous,
          connections: found
            ? previous.connections.map((c) =>
                c.site === canonical ? entry : c,
              )
            : [...previous.connections, entry],
        };
      });
      await cache.invalidateQueries({ queryKey: ["jira-account", canonical] });
    });
    setEditing(null);
    setToken("");
    setNotice(t("Jira connection saved."));
  }

  async function update(change: (value: JiraCatalog) => JiraCatalog) {
    await updateJiraCatalog(change);
    await Promise.all([
      cache.invalidateQueries({ queryKey: JIRA_CATALOG_KEY }),
      cache.invalidateQueries({ queryKey: ["jira-link"] }),
    ]);
  }

  return (
    <section aria-label={t("Jira connections")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {t(
            "Jira credentials are encrypted locally and stay connected across restarts. If upgrading from Keychain storage, enter the existing token once.",
          )}
        </p>
        <Button
          type="button"
          size="sm"
          disabled={busy || editing !== null}
          onClick={() => openForm()}
        >
          {t("Add Jira connection")}
        </Button>
      </div>
      {catalog.isError && (
        <p role="alert">{presentError(catalog.error).summary}</p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-muted-foreground">
          {notice}
        </p>
      )}
      {catalog.data?.connections.map((c) => (
        <div
          key={c.site}
          className="flex flex-wrap items-center gap-2 rounded-lg border p-3"
        >
          <div className="min-w-0 flex-1">
            <p className="font-medium">{c.name}</p>
            <p className="break-all text-xs text-muted-foreground">
              {c.kind === "cloud" ? "Jira Cloud" : "Jira Data Center"} ·{" "}
              {c.site}
            </p>
          </div>
          {catalog.data.defaultSite === c.site ? (
            <span className="text-xs text-muted-foreground">
              {t("Default")}
            </span>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  update((value) => ({ ...value, defaultSite: c.site })),
                )
              }
            >
              {t("Set as default")}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await jiraValidate(c.site);
                setNotice(t("Jira connection verified."));
              })
            }
          >
            {t("Test connection")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy || editing !== null}
            onClick={() => openForm(c)}
          >
            {t("Edit")}
          </Button>
          {c.accountId && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy || editing !== null}
              onClick={() =>
                void run(async () => {
                  await changeJiraCredential(
                    c.site,
                    "disconnected",
                    async () => {
                      await jiraClearAccount(c.site);
                      await update((value) => ({
                        ...value,
                        connections: value.connections.map((item) =>
                          item.site === c.site
                            ? {
                                ...item,
                                accountId: undefined,
                                revision: crypto.randomUUID(),
                              }
                            : item,
                        ),
                      }));
                      await cache.invalidateQueries({
                        queryKey: ["jira-account", c.site],
                      });
                    },
                  );
                })
              }
            >
              {t("Disconnect Jira")}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy || editing !== null}
            onClick={() =>
              void run(() =>
                update((value) => ({
                  connections: value.connections.filter(
                    (item) => item.site !== c.site,
                  ),
                  defaultSite:
                    value.defaultSite === c.site ? null : value.defaultSite,
                })),
              )
            }
          >
            {t("Remove from list")}
          </Button>
        </div>
      ))}
      {editing && (
        <fieldset disabled={busy} className="grid gap-2 rounded-lg border p-3">
          <Label htmlFor={`${formId}-kind`}>{t("Instance type")}</Label>
          <select
            id={`${formId}-kind`}
            disabled={editing !== "new"}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value === "cloud" ? "cloud" : "data-center");
              setToken("");
            }}
            className="h-8 rounded-md border bg-background px-2"
          >
            <option value="cloud">Jira Cloud</option>
            <option value="data-center">Jira Data Center</option>
          </select>
          <Label htmlFor={`${formId}-name`}>{t("Display name")}</Label>
          <Input
            id={`${formId}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Label htmlFor={`${formId}-site`}>{t("Jira site")}</Label>
          <Input
            id={`${formId}-site`}
            value={site}
            readOnly={editing !== "new"}
            onChange={(event) => setSite(event.target.value)}
            placeholder={
              kind === "cloud"
                ? "yourteam.atlassian.net"
                : "https://jira.example.com/jira"
            }
            spellCheck={false}
          />
          {kind === "cloud" && (
            <>
              <Label htmlFor={`${formId}-email`}>
                {t("Atlassian account email")}
              </Label>
              <Input
                id={`${formId}-email`}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </>
          )}
          <Label htmlFor={`${formId}-token`}>
            {kind === "cloud" ? t("API token") : t("Personal access token")}
          </Label>
          <Input
            id={`${formId}-token`}
            type="password"
            autoComplete="new-password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t("Leave blank to reuse the saved credential")}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(null);
                setToken("");
                setError("");
              }}
            >
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void run(save)}>
              {t("Test and save")}
            </Button>
          </div>
        </fieldset>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "Removing a connection from this list leaves existing explicit repository links and their saved credentials in place.",
        )}
      </p>
    </section>
  );
}
