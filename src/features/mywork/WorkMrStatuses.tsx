import {
  CalendarBlankIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  ClockIcon,
  HandPalmIcon,
  MinusCircleIcon,
  ProhibitIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import type { WorkMergeRequestStatus } from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

const pending = ["Pending", ClockIcon, "text-warning", true] as const;
const PIPELINE = {
  success: ["Passed", CheckCircleIcon, "text-success", false],
  failed: ["Failed", XCircleIcon, "text-destructive", true],
  running: ["Running", CircleNotchIcon, "text-info", true],
  pending,
  created: pending,
  preparing: pending,
  scheduled: ["Scheduled", CalendarBlankIcon, "text-muted-foreground", false],
  waiting_for_resource: ["Waiting", ClockIcon, "text-warning", true],
  manual: ["Manual", HandPalmIcon, "text-warning", true],
  skipped: ["Skipped", MinusCircleIcon, "text-muted-foreground", false],
  canceled: ["Canceled", ProhibitIcon, "text-muted-foreground", false],
} as const;

export function WorkMrStatus({
  kind,
  status,
  showName = false,
}: {
  kind: "pipeline" | "approval";
  status?: WorkMergeRequestStatus;
  showName?: boolean;
}) {
  const t = useT();
  const pipeline = status?.pipelineStatus;
  const name = kind === "pipeline" ? t("Pipeline") : t("Approval requirements");
  const presentation =
    kind === "pipeline"
      ? pipeline && Object.hasOwn(PIPELINE, pipeline)
        ? PIPELINE[pipeline as keyof typeof PIPELINE]
        : undefined
      : status?.approved === true
        ? (["Met", ShieldCheckIcon, "text-success", false] as const)
        : status?.approved === false
          ? (["Not met", ShieldWarningIcon, "text-warning", true] as const)
          : undefined;
  const [key, Icon, tone, emphasize] = presentation ?? [];
  const label = key ? t(key) : t("Not available");

  // These are read-only metadata inside a listbox option. Keep the visible
  // text (or its screen-reader equivalent) in the option's accessible name
  // without adding tab stops to the keyboard-navigated list.
  return (
    <span
      title={`${name}: ${label}`}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle text-xs",
        emphasize ? tone : "text-muted-foreground",
      )}
    >
      <span className={showName ? undefined : "sr-only"}>{name}: </span>
      {Icon ? (
        <>
          <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
          <span className="truncate">{label}</span>
        </>
      ) : (
        <>
          <span aria-hidden>—</span>
          <span className="sr-only">{label}</span>
        </>
      )}
    </span>
  );
}

export function WorkMyReview({
  review,
}: {
  review?: WorkMergeRequestStatus["myReview"];
}) {
  const t = useT();
  if (review !== "approved" && review !== "lgtm") return null;
  const label = t("Reviewed by me");
  return (
    <span
      title={t("You approved or commented LGTM")}
      className="inline-flex shrink-0 items-center gap-1 rounded bg-success/10 px-1.5 font-medium text-success"
    >
      <CheckCircleIcon aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}
