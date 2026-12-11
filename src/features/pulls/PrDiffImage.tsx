import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import { useReportPaneSettled } from "@/features/diff/diff-pane-hold";
import { ImageComparisonPanes } from "@/features/diff/ImageDiff";
import { FULL_OID_RE } from "@/lib/git/oid";
import { prSnapshotComparisonOptions } from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";

function PreviewReadGate({ settled }: { settled: boolean }) {
  useReportPaneSettled(settled);
  return null;
}

export function PrDiffImage({
  repoPath,
  number,
  headSha,
  path,
  lens,
}: {
  repoPath: string;
  number: number;
  headSha: string;
  path: string;
  lens: RemoteLens;
}) {
  const t = useT();
  const read = useQuery(
    prSnapshotComparisonOptions(repoPath, number, headSha, path, lens),
  );
  const pair = read.data;
  const verified =
    pair !== undefined &&
    !read.isPlaceholderData &&
    pair.headSha.toLowerCase() === headSha.toLowerCase() &&
    FULL_OID_RE.test(pair.baseSha) &&
    (pair.newPath ?? pair.oldPath) === path &&
    (pair.oldPath === null) === (pair.before === null) &&
    (pair.newPath === null) === (pair.after === null);
  // A verified comparison reports settled when the image elements decode.
  if (verified) {
    return (
      <ImageComparisonPanes
        id={JSON.stringify([
          repoPath,
          lens,
          number,
          pair.baseSha,
          headSha,
          path,
        ])}
        filePath={pair.newPath ?? path}
        oldPath={pair.oldPath ?? path}
        oldRead={{ bytes: pair.before }}
        newRead={{ bytes: pair.after }}
        verified
      />
    );
  }
  if (read.isPending && !read.isPaused) {
    return (
      <>
        <PreviewReadGate settled={false} />
        <DiffPlaceholder message={t("Loading image preview…")} />
      </>
    );
  }
  return (
    <>
      <PreviewReadGate settled />
      <DiffPlaceholder
        message={t("Image preview unavailable")}
        action={
          !read.isPaused && (
            <Button
              size="xs"
              variant="outline"
              onClick={() => void read.refetch()}
            >
              {t("Retry")}
            </Button>
          )
        }
      />
    </>
  );
}
