import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOpenRepoByPath } from "@/features/repository/useOpenRepoByPath";
import { type LocalRepoScan, scanLocalRepositories } from "@/lib/git/api";
import { useT } from "@/lib/i18n/runtime";
import { toastError } from "@/lib/toast";

export function RepositoryAutoScan() {
  const t = useT();
  const openRepo = useOpenRepoByPath();
  const [busy, setBusy] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [root, setRoot] = useState("");
  const [result, setResult] = useState<LocalRepoScan | null>(null);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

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
      setShowResults(true);
      try {
        setResult(await scanLocalRepositories(chosen));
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

  async function openFoundRepository(path: string) {
    setOpening(path);
    try {
      if (await openRepo(path, "picker")) setShowResults(false);
    } finally {
      setOpening(null);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="repositories-action"
        disabled={busy}
        onClick={() => void chooseFolder()}
      >
        <MagnifyingGlassIcon aria-hidden />
        {t("Auto Scan")}
      </Button>
      <Dialog open={showResults} onOpenChange={setShowResults}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[42rem]">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
            <DialogTitle className="pr-8">{t("Auto Scan results")}</DialogTitle>
            <DialogDescription className="break-all">{root}</DialogDescription>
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
                {result.repositories.length ? (
                  <>
                    <p
                      role="status"
                      className="mb-2 text-xs text-muted-foreground"
                    >
                      {t("Git repositories found: {count}").replace(
                        "{count}",
                        String(result.repositories.length),
                      )}
                    </p>
                    <ul className="divide-y">
                      {result.repositories.map(({ path, name, bare }) => (
                        <li
                          key={path}
                          className="flex items-center justify-between gap-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="break-all text-sm font-medium">
                              {name}
                            </p>
                            <p className="break-all text-xs text-muted-foreground">
                              {path}
                            </p>
                          </div>
                          {bare ? (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {t("Bare repository")}
                            </span>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              className="shrink-0"
                              disabled={opening !== null}
                              aria-label={t("Open {name}").replace(
                                "{name}",
                                name,
                              )}
                              onClick={() => void openFoundRepository(path)}
                            >
                              {t("Open")}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>{t("No Git repositories found.")}</p>
                )}
              </>
            )}
          </div>
          <div className="flex shrink-0 justify-end border-t px-5 py-3">
            <Button variant="outline" onClick={() => setShowResults(false)}>
              {t("Done")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
