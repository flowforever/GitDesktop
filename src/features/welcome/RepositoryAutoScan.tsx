import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type LocalRepoScan,
  scanLocalRepositories,
  validateRepo,
} from "@/lib/git/api";
import {
  checkoutPathSpelling,
  resolveCheckoutPaths,
} from "@/lib/git/checkout-paths";
import { normPath } from "@/lib/git/path";
import { useT } from "@/lib/i18n/runtime";
import { MAX_RECENT_REPOS } from "@/lib/settings/api";
import { useRegisterScannedRepos, useSettings } from "@/lib/settings/queries";
import { toastError } from "@/lib/toast";

type ResultRow = LocalRepoScan["repositories"][number];

function relativePath(root: string, path: string) {
  const prefix = root.replace(/[/\\]+$/, "") + "/";
  const normalized = path.replace(/\\/g, "/");
  return normPath(normalized).startsWith(normPath(prefix))
    ? normalized.slice(prefix.length)
    : path;
}

export function RepositoryAutoScan() {
  const t = useT();
  const settings = useSettings().data;
  const { mutateAsync: register } = useRegisterScannedRepos();
  const [busy, setBusy] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [root, setRoot] = useState("");
  const [result, setResult] = useState<LocalRepoScan | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [retry, setRetry] = useState<Set<string>>(() => new Set());
  const [checkoutKeys, setCheckoutKeys] = useState(new Map<string, string>());
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  const addLock = useRef(false);
  const statusId = useId();

  const keyFor = (path: string) =>
    checkoutKeys.get(path) ?? checkoutPathSpelling(path);
  const known = new Set(settings?.recentRepos.map(({ path }) => keyFor(path)));
  for (const key of saved) known.add(key);
  const shown = new Set(known);
  const visible =
    result?.repositories.filter(({ path }) => {
      const key = keyFor(path);
      if (shown.has(key)) return false;
      shown.add(key);
      return true;
    }) ?? [];
  const eligible = visible.filter(({ bare }) => !bare);
  const chosenRows = eligible.filter(({ path }) => selected.has(path));
  const capacity = Math.max(
    0,
    MAX_RECENT_REPOS - (settings?.recentRepos.length ?? 0),
  );
  const all = eligible.length > 0 && chosenRows.length === eligible.length;
  const count = (label: string, value: number) =>
    t(label).replace("{count}", String(value));

  async function chooseFolder() {
    setBusy(true);
    try {
      const chosen = await pickFolder({
        title: t("Choose a folder to scan for Git repositories"),
        directory: true,
        multiple: false,
      });
      if (typeof chosen !== "string") return;
      setRoot(chosen);
      setResult(null);
      setFailed(false);
      setSelected(new Set());
      setRetry(new Set());
      setSaved(new Set());
      setAddedCount(0);
      setShowResults(true);
      try {
        const scanned = await scanLocalRepositories(chosen);
        const keys = await resolveCheckoutPaths([
          ...scanned.repositories.map(({ path }) => path),
          ...(settings?.recentRepos ?? []).map(({ path }) => path),
        ]);
        setCheckoutKeys(keys);
        setResult(scanned);
      } catch (error) {
        setFailed(true);
        toastError(error);
      }
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  async function addRows(rows: ResultRow[]) {
    if (addLock.current || !settings || !rows.length || rows.length > capacity)
      return;
    addLock.current = true;
    setAdding(true);
    setRetry(new Set());
    const validated: { path: string; name: string; rowPath: string }[] = [];
    const failures = new Set<string>();
    try {
      // Bound parallel Git reads; an inaccessible checkout shouldn't block
      // other valid candidates from being written to settings.
      for (let at = 0; at < rows.length; at += 4) {
        const batch = rows.slice(at, at + 4);
        const examined = await Promise.all(
          batch.map(async ({ path }) => {
            try {
              const info = await validateRepo(path);
              if (
                checkoutPathSpelling(info.root) === checkoutPathSpelling(path)
              )
                return info;
              const keys = await resolveCheckoutPaths([info.root, path]);
              return keys.get(info.root) === keys.get(path) ? info : null;
            } catch {
              return null;
            }
          }),
        );
        for (const [index, info] of examined.entries()) {
          if (info)
            validated.push({
              path: info.root,
              name: info.name,
              rowPath: batch[index].path,
            });
          else failures.add(batch[index].path);
        }
      }
      if (validated.length) {
        try {
          const committed = await register(
            validated.map(({ path, name }) => ({ path, name })),
          );
          const keys = await resolveCheckoutPaths([
            ...committed.recentRepos.map(({ path }) => path),
            ...validated.map(({ path }) => path),
          ]);
          const registered = new Set(
            committed.recentRepos.map(({ path }) => keys.get(path)),
          );
          const added = new Set<string>();
          for (const { path, rowPath } of validated) {
            if (registered.has(keys.get(path))) added.add(keyFor(rowPath));
            else failures.add(rowPath);
          }
          setSaved((before) => new Set([...before, ...added]));
          setAddedCount((before) => before + added.size);
        } catch (error) {
          toastError(error);
          for (const { rowPath } of validated) failures.add(rowPath);
        }
      }
      setRetry(failures);
      // Keep only the failed submitted choices selected. Unsubmitted rows
      // remain discoverable and eligible, but aren't added on Retry.
      setSelected(failures);
    } finally {
      addLock.current = false;
      setAdding(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="repositories-action"
        disabled={!settings || busy || adding}
        onClick={() => void chooseFolder()}
      >
        <MagnifyingGlassIcon aria-hidden />
        {t("Auto Scan")}
      </Button>
      <Dialog
        open={showResults}
        onOpenChange={(open) => {
          if (!open && addLock.current) return;
          setShowResults(open);
        }}
      >
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[48rem]">
          <DialogHeader className="shrink-0 border-b px-5 py-4">
            <DialogTitle className="pr-8">{t("Auto Scan results")}</DialogTitle>
            <DialogDescription className="break-all pr-8">
              {root}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-3">
            {busy && <p role="status">{t("Scanning for Git repositories…")}</p>}
            {failed && <p role="alert">{t("Could not scan this folder.")}</p>}
            {result && (
              <>
                {result.limited && (
                  <p
                    role="status"
                    className="mb-2 text-sm text-muted-foreground"
                  >
                    {t(
                      "Scan stopped at its safety limit. Choose a smaller folder to see more results.",
                    )}
                  </p>
                )}
                {result.skipped > 0 && (
                  <p
                    role="status"
                    className="mb-2 text-sm text-muted-foreground"
                  >
                    {t("Some paths could not be read and were skipped.")}
                  </p>
                )}
                {visible.length ? (
                  <>
                    <div className="flex items-center gap-3 border-b pb-2 text-sm">
                      <Checkbox
                        className="rounded-sm aria-[checked=mixed]:border-primary aria-[checked=mixed]:bg-primary aria-[checked=mixed]:before:h-0.5 aria-[checked=mixed]:before:w-2 aria-[checked=mixed]:before:rounded aria-[checked=mixed]:before:bg-primary-foreground aria-[checked=mixed]:[&_svg]:hidden"
                        aria-label={t("Select all available repositories")}
                        checked={all}
                        indeterminate={!all && chosenRows.length > 0}
                        disabled={adding || !settings || !eligible.length}
                        onCheckedChange={(next) =>
                          setSelected(
                            next
                              ? new Set(eligible.map(({ path }) => path))
                              : new Set(),
                          )
                        }
                      />
                      <span>
                        {count("Available to add: {count}", eligible.length)}
                      </span>
                    </div>
                    <ul className="divide-y">
                      {visible.map(({ path, name, bare }) => (
                        <li key={path} className="flex items-center gap-3 py-2">
                          <Checkbox
                            className="rounded-sm"
                            aria-label={`${name} · ${relativePath(root, path)}`}
                            disabled={bare || adding || !settings}
                            checked={!bare && selected.has(path)}
                            onCheckedChange={(checked) =>
                              setSelected((before) => {
                                const next = new Set(before);
                                if (checked) next.add(path);
                                else next.delete(path);
                                return next;
                              })
                            }
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-all text-sm font-medium">
                              {name}
                            </p>
                            <p
                              className="break-all text-xs text-muted-foreground"
                              title={path}
                            >
                              {relativePath(root, path)}
                            </p>
                          </div>
                          {bare && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {t("Bare repository")}
                            </span>
                          )}
                          {!bare && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {t(
                                retry.has(path)
                                  ? "Could not add"
                                  : "Ready to add",
                              )}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>
                    {t(
                      result.repositories.length
                        ? "No new repositories to add."
                        : "No Git repositories found.",
                    )}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
            <div
              id={statusId}
              role="status"
              aria-live="polite"
              className="text-xs text-muted-foreground"
            >
              {adding
                ? t("Adding repositories…")
                : count("{count} selected", chosenRows.length)}
              {!adding && (
                <p>{t("Adds to Repositories without opening tabs.")}</p>
              )}
              {addedCount > 0 && (
                <p>{count("Repositories added: {count}.", addedCount)}</p>
              )}
              {retry.size > 0 && (
                <p>
                  {count("Could not add: {count}. You can retry.", retry.size)}
                </p>
              )}
              {eligible.length > capacity && (
                <p>
                  {count(
                    "Repository list has room for {count} more. Choose fewer to continue.",
                    capacity,
                  )}
                </p>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                disabled={adding}
                onClick={() => setShowResults(false)}
              >
                {t("Done")}
              </Button>
              <Button
                variant={chosenRows.length ? "outline" : "default"}
                aria-describedby={statusId}
                disabled={
                  adding ||
                  busy ||
                  !settings ||
                  !eligible.length ||
                  eligible.length > capacity
                }
                onClick={() => void addRows(eligible)}
              >
                {count("Add all ({count})", eligible.length)}
              </Button>
              <Button
                variant={chosenRows.length ? "default" : "outline"}
                aria-describedby={statusId}
                disabled={
                  adding ||
                  busy ||
                  !settings ||
                  !chosenRows.length ||
                  chosenRows.length > capacity
                }
                onClick={() => void addRows(chosenRows)}
              >
                {count("Add selected ({count})", chosenRows.length)}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
