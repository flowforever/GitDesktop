import { Badge } from "@/components/ui/badge";
import type { WorkMergeRequestStatus } from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";

const PIPELINE_LABELS = {
  success: "Passed",
  failed: "Failed",
  running: "Running",
  pending: "Pending",
  created: "Pending",
  preparing: "Pending",
  scheduled: "Scheduled",
  waiting_for_resource: "Waiting",
  manual: "Manual",
  skipped: "Skipped",
  canceled: "Canceled",
} as const;

export function WorkMrStatus({
  kind,
  status,
}: {
  kind: "pipeline" | "approval";
  status?: WorkMergeRequestStatus;
}) {
  const t = useT();
  const pipeline = status?.pipelineStatus;
  const pipelineText = pipeline
    ? PIPELINE_LABELS[pipeline as keyof typeof PIPELINE_LABELS]
    : undefined;
  const name = kind === "pipeline" ? t("Pipeline") : t("Approval");
  const label =
    kind === "pipeline"
      ? pipelineText && t(pipelineText)
      : status?.approved === true
        ? t("Approved")
        : status?.approved === false
          ? t("Not approved")
          : undefined;
  const color =
    kind === "pipeline"
      ? pipeline === "success"
        ? "text-success"
        : pipeline === "failed"
          ? "text-destructive"
          : "text-muted-foreground"
      : status?.approved === true
        ? "text-success"
        : "text-muted-foreground";
  const accessible = `${name}: ${label ?? t("Not available")}`;
  return (
    <Badge
      variant="outline"
      title={accessible}
      className={`h-5 min-w-0 max-w-full rounded-[4px] px-1.5 font-medium ${color}`}
    >
      <span className="sr-only">{name}: </span>
      {label ? (
        <span className="truncate">{label}</span>
      ) : (
        <>
          <span aria-hidden>—</span>
          <span className="sr-only">{t("Not available")}</span>
        </>
      )}
    </Badge>
  );
}
