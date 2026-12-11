import { CaretRightIcon } from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useId, useState } from "react";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import {
  loadReleaseHistory,
  RELEASES_PAGE,
  type ReleaseNote,
} from "./release-history";

type Result =
  | { state: "pending" }
  | { state: "failed" }
  | { state: "ready"; notes: ReleaseNote[]; recentOnly: boolean };

export function UpdateReleaseHistory({
  installed,
  candidate,
}: {
  installed: string;
  candidate: string;
}) {
  const t = useT();
  const panel = useId();
  const [attempt, setAttempt] = useState<number | null>(null);
  const open = attempt !== null;
  const [result, setResult] = useState<Result>({ state: "pending" });
  const loaded = result.state === "ready";

  useEffect(() => {
    if (attempt === null || loaded) return;
    const lifetime = new AbortController();
    const deadline = setTimeout(() => lifetime.abort(), 15_000);
    let current = true;
    void loadReleaseHistory(installed, candidate, lifetime.signal)
      .then((history) => {
        if (current) setResult({ state: "ready", ...history });
      })
      .catch(() => {
        if (current) setResult({ state: "failed" });
      })
      .finally(() => clearTimeout(deadline));
    return () => {
      current = false;
      clearTimeout(deadline);
      lifetime.abort();
    };
  }, [attempt, candidate, installed, loaded]);

  useEffect(() => {
    if (result.state === "ready") recordDiagnostic("release_notes_loaded");
    if (result.state === "failed") recordDiagnostic("release_notes_failed");
  }, [result.state]);

  return (
    <div className="min-h-0 min-w-0">
      <button
        type="button"
        aria-controls={panel}
        aria-expanded={open}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => {
          if (!open && !loaded) setResult({ state: "pending" });
          setAttempt(open ? null : 0);
        }}
      >
        <CaretRightIcon
          aria-hidden
          size={12}
          className={open ? "rotate-90" : undefined}
        />
        {t("View release notes")}
        {result.state === "ready" && result.notes.length > 0 && (
          <span className="text-xs tabular-nums">({result.notes.length})</span>
        )}
      </button>
      <section id={panel} hidden={!open} aria-label={t("View release notes")}>
        {result.state === "pending" && (
          <p className="py-2 text-xs text-muted-foreground" role="status">
            {t("Loading release notes…")}
          </p>
        )}
        {result.state === "failed" && (
          <div className="flex flex-wrap items-center gap-2 py-2 text-xs">
            <p role="status">{t("Could not load release notes.")}</p>
            <button
              type="button"
              className="rounded-sm underline focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => {
                setResult({ state: "pending" });
                setAttempt((value) => (value ?? 0) + 1);
              }}
            >
              {t("Retry loading release notes")}
            </button>
          </div>
        )}
        {(result.state === "failed" ||
          (result.state === "ready" && result.recentOnly)) && (
          <div className="flex flex-wrap items-center gap-2 py-1 text-xs">
            {result.state === "ready" && (
              <span className="text-muted-foreground">
                {t("Showing recent releases only.")}
              </span>
            )}
            <button
              type="button"
              className="rounded-sm underline focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => void openUrl(RELEASES_PAGE)}
            >
              {t("Open GitHub Releases")}
            </button>
          </div>
        )}
        {result.state === "ready" &&
          (result.notes.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">
              {t("No release notes found for these versions.")}
            </p>
          ) : (
            <div
              role="region"
              aria-label={t("Release notes by version")}
              tabIndex={0}
              className="max-h-[min(15rem,35vh)] divide-y overflow-y-auto overscroll-contain rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
            >
              {result.notes.map(({ version, body }) => (
                <article key={version} className="space-y-1 py-2">
                  <h3 className="text-sm font-semibold">v{version}</h3>
                  {/* Treat remote content as text: no links, images, HTML or scripts. */}
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                    {body
                      ? body
                          .replace(/^#{1,6}[ \t]+/gm, "")
                          .replace(/^[-*][ \t]+/gm, "• ")
                          .trim()
                      : t("No notes were published for this version.")}
                  </p>
                </article>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}
