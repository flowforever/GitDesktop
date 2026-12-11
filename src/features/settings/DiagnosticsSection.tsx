import { invoke, isTauri } from "@tauri-apps/api/core";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { writeClipboard } from "@/lib/clipboard";
import { useT } from "@/lib/i18n/runtime";

type Range = "twoHours" | "oneDay" | "custom";
const HOUR_MS = 60 * 60 * 1_000;
const RETENTION_MS = 30 * 24 * HOUR_MS;
const OPTIONS = [
  ["twoHours", "Last 2 hours"],
  ["oneDay", "Last 24 hours"],
  ["custom", "Custom range"],
] as const;

function localInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function DiagnosticsSection() {
  if (!isTauri()) return null;
  return <LocalDiagnostics />;
}

function LocalDiagnostics() {
  const t = useT();
  const id = useId();
  const [range, setRange] = useState<Range>("twoHours");
  const [start, setStart] = useState(() =>
    localInputValue(new Date(Date.now() - 2 * HOUR_MS)),
  );
  const [end, setEnd] = useState(() => localInputValue(new Date()));
  const [report, setReport] = useState("");
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("");

  const resetReport = () => {
    setReport("");
    setStatus("");
  };

  async function generate() {
    const now = Date.now();
    const startMs =
      range === "custom"
        ? new Date(start).getTime()
        : now - (range === "twoHours" ? 2 : 24) * HOUR_MS;
    const endMs = range === "custom" ? new Date(end).getTime() : now;
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs >= endMs ||
      endMs > now ||
      endMs <= now - RETENTION_MS
    ) {
      resetReport();
      setStatus(t("Choose a valid range that overlaps the last 30 days."));
      return;
    }
    resetReport();
    setWorking(true);
    try {
      setReport(
        await invoke<string>("create_diagnostic_report", { startMs, endMs }),
      );
    } catch {
      setStatus(t("Could not generate the local report."));
    } finally {
      setWorking(false);
    }
  }

  async function share(action: "copy" | "save") {
    setWorking(true);
    setStatus("");
    try {
      if (action === "copy") {
        await writeClipboard(report);
        setStatus(t("Report copied."));
      } else if (await invoke<boolean>("save_diagnostic_report", { report })) {
        setStatus(t("Report saved."));
      }
    } catch {
      setStatus(t("Could not copy or save the report."));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section
      aria-labelledby={id}
      className="ph-no-capture space-y-3 border-t pt-4"
    >
      <h3 id={id} className="text-sm font-medium">
        {t("Diagnostic logs")}
      </h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t(
          "Keeps up to 30 days of app events on this device. Review the report before attaching it to a public issue. Nothing is uploaded automatically.",
        )}
      </p>
      <fieldset
        disabled={working}
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <legend className="sr-only">{t("Report time range")}</legend>
        {OPTIONS.map(([value, label]) => (
          <label
            key={value}
            className="inline-flex items-center gap-1.5 text-xs"
          >
            <input
              type="radio"
              name={`${id}-range`}
              checked={range === value}
              onChange={() => {
                setRange(value);
                resetReport();
              }}
              className="accent-primary"
            />
            {t(label)}
          </label>
        ))}
      </fieldset>
      {range === "custom" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs">
            {t("From (local time)")}
            <Input
              type="datetime-local"
              value={start}
              disabled={working}
              onChange={(event) => {
                setStart(event.target.value);
                resetReport();
              }}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {t("To (local time)")}
            <Input
              type="datetime-local"
              value={end}
              disabled={working}
              onChange={(event) => {
                setEnd(event.target.value);
                resetReport();
              }}
            />
          </label>
        </div>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={working}
        onClick={() => void generate()}
      >
        {t("Generate log report")}
      </Button>
      {report && (
        <div className="space-y-2">
          <textarea
            readOnly
            aria-label={t("Diagnostic report preview")}
            value={report}
            className="min-h-32 w-full rounded-md border bg-muted/40 p-2 font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={working}
              onClick={() => void share("copy")}
            >
              {t("Copy report")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={working}
              onClick={() => void share("save")}
            >
              {t("Save as .txt")}
            </Button>
          </div>
        </div>
      )}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">
        {status}
      </p>
    </section>
  );
}
