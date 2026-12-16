import { type ReactNode, useMemo, useState } from "react";
import { InfoNote } from "@/components/info-note";
import { Markdown } from "@/components/markdown/markdown";
import { repoDocBaseDir } from "@/components/markdown/markdown-images";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import {
  cleanMarkdownForPreview,
  isMdxPath,
  PREVIEW_MAX_CHARS,
} from "./markdown-preview";

/** The file viewers supply already-read text, so switching views cannot change
 *  the selected worktree or MR revision, or fetch a different copy of the file. */
export function MarkdownSourcePreview({
  path,
  text,
  repoPath,
  rev,
  refreshKey,
  fill = false,
  children,
}: {
  path: string;
  text: string;
  repoPath: string;
  rev: string | null;
  refreshKey: number;
  fill?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [preview, setPreview] = useState(false);
  const overLimit = text.length > PREVIEW_MAX_CHARS;
  const cleaned = useMemo(
    () => (preview && !overLimit ? cleanMarkdownForPreview(text, path) : null),
    [overLimit, path, preview, text],
  );
  return (
    <div className={cn("min-w-0", fill && "flex h-full min-h-0 flex-col")}>
      <div className="flex shrink-0 justify-end border-b px-3 py-1">
        <ButtonGroup aria-label={t("Markdown view")}>
          <Button
            size="xs"
            variant={preview ? "ghost" : "secondary"}
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            {t("Source")}
          </Button>
          <Button
            size="xs"
            variant={preview ? "secondary" : "ghost"}
            aria-pressed={preview}
            onClick={() => setPreview(true)}
          >
            {t("Preview")}
          </Button>
        </ButtonGroup>
      </div>
      <div
        className={cn(
          "min-w-0",
          fill && "min-h-0 flex-1",
          fill && preview && "overflow-auto",
        )}
      >
        {!preview ? (
          children
        ) : !cleaned?.trim() ? (
          <p role="status" className="p-4 text-xs text-muted-foreground">
            {t(
              overLimit
                ? "This file is too large to preview."
                : "Nothing to preview",
            )}
          </p>
        ) : (
          <div className="mx-auto w-full max-w-2xl p-6">
            {isMdxPath(path) && (
              <InfoNote>
                {t(
                  "Approximate preview: MDX components and expressions render as plain text.",
                )}
              </InfoNote>
            )}
            <div data-find-source="rendered">
              <Markdown
                flowcharts={{
                  diagramLabel: t("Mermaid flowchart"),
                  sourceNotice: t(
                    "This diagram could not be rendered. Showing source.",
                  ),
                }}
                repoImages={{
                  repoPath,
                  rev,
                  baseDir: repoDocBaseDir(path),
                  refreshKey,
                }}
              >
                {cleaned}
              </Markdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
