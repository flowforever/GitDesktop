import { CheckIcon, RobotIcon } from "@phosphor-icons/react";
import { PathText } from "@/components/path-text";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import {
  type AgentFileEvent,
  type FileActivityMark,
  providerName,
  recentAgentFiles,
} from "./activity";

export function ActiveEditDot() {
  return (
    <span
      aria-hidden="true"
      data-agent-edit-pulse
      className="relative inline-flex size-2 shrink-0 text-primary"
    >
      <span className="absolute inset-0 rounded-full bg-current opacity-60 motion-safe:animate-[ping_1.8s_ease-out_infinite]" />
      <span className="relative size-2 rounded-full bg-current" />
    </span>
  );
}

export function AgentFileMark({ mark }: { mark?: FileActivityMark }) {
  const t = useT();
  if (!mark) return null;
  const label =
    mark === "editing"
      ? t("Editing")
      : mark === "reported"
        ? t("Agent reported · Git change")
        : t("Source unconfirmed");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded border px-1.5 text-[10px] font-medium",
        mark === "editing" ? "text-primary" : "text-muted-foreground",
      )}
      title={label}
    >
      {mark === "editing" && <ActiveEditDot />}
      {label}
    </span>
  );
}

export function AgentActivityStrip({
  events,
  changed,
  following = false,
  highlight,
  onFollowChange,
  onOpenDiff,
}: {
  events: AgentFileEvent[];
  changed: ReadonlySet<string>;
  following?: boolean;
  highlight?: { path: string; timestamp: number };
  onFollowChange?: (value: boolean) => void;
  onOpenDiff?: (path: string) => void;
}) {
  const t = useT();
  if (!events.length) return null;
  const providers = Array.from(
    new Set(events.map((e) => providerName(e.provider))),
  );
  const sessions = new Set(events.map((e) => `${e.provider}:${e.sessionId}`))
    .size;
  const recent = recentAgentFiles(events, changed);
  const active = events.some((event) => event.status === "pending");
  return (
    <details
      className={cn(
        "shrink-0 border-b text-xs",
        active ? "border-primary/25 bg-primary/5" : "bg-muted/25",
      )}
    >
      <summary
        data-agent-follow-control
        className="cursor-pointer list-none px-3 py-2 focus-visible:outline-ring"
      >
        <span className="flex flex-wrap items-center gap-2">
          <RobotIcon
            className={cn("size-4", active && "text-primary")}
            aria-hidden
          />
          <span className="font-medium">{providers.join(" + ")}</span>
          {active && <ActiveEditDot />}
          <span className="text-muted-foreground">
            {t(active ? "Editing in this worktree" : "Recent agent activity")}
            {" · "}
            {sessions} {t(sessions === 1 ? "session" : "sessions")}
          </span>
          {highlight && (
            <span
              key={highlight.timestamp}
              data-agent-follow-highlight
              className="flex min-w-0 items-center gap-1 rounded bg-primary/10 px-1.5 text-primary ring-1 ring-primary/25 ring-inset motion-safe:animate-[pulse_650ms_ease-out_2]"
            >
              <CheckIcon aria-hidden className="size-3 shrink-0" />
              <span className="shrink-0">{t("Just followed")}:</span>
              <PathText path={highlight.path} />
            </span>
          )}
        </span>
      </summary>
      <span role="status" className="sr-only">
        {highlight ? `${t("Just followed")}: ${highlight.path}` : ""}
      </span>
      <div className="max-h-44 space-y-1 overflow-y-auto border-t bg-card px-3 pt-1.5 pb-2 text-muted-foreground">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium text-foreground">{t("Recent activity")}</p>
          {onFollowChange && (
            <Button
              type="button"
              size="xs"
              variant={following ? "secondary" : "ghost"}
              role="switch"
              aria-checked={following}
              data-agent-follow-control
              onClick={() => onFollowChange(!following)}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  following ? "bg-primary" : "bg-muted-foreground",
                )}
              />
              {t("Follow latest")}
            </Button>
          )}
        </div>
        {recent.length ? (
          recent.map(({ path, mark, hasDiff }) => (
            <div
              className="flex min-w-0 items-center justify-between gap-1.5 text-[11px]"
              key={path}
            >
              {hasDiff && mark !== "awaiting" && onOpenDiff ? (
                <button
                  type="button"
                  onClick={() => onOpenDiff(path)}
                  className="min-w-0 rounded text-left underline decoration-muted-foreground/55 underline-offset-2 hover:text-foreground focus-visible:outline-ring"
                >
                  <PathText path={path} />
                </button>
              ) : (
                <PathText path={path} className="min-w-0 font-mono" />
              )}
              {mark === "awaiting" || (mark === "editing" && !hasDiff) ? (
                <span className="inline-flex shrink-0 items-center gap-1.5">
                  {mark === "editing" && <ActiveEditDot />}
                  {t("Waiting for a Git change")}
                </span>
              ) : mark === "reported" ? (
                <span className="shrink-0">{t("Git change")}</span>
              ) : (
                <AgentFileMark mark={mark} />
              )}
            </div>
          ))
        ) : (
          <p>{t("File markers appear when a local change can be matched.")}</p>
        )}
      </div>
    </details>
  );
}
