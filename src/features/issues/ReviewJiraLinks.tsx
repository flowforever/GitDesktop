import { openUrl } from "@tauri-apps/plugin-opener";
import { type ReactNode, useContext, useState } from "react";
import { Markdown } from "@/components/markdown/markdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { presentError } from "@/lib/error-summary";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { jiraBrowserUrl } from "@/lib/jira/connection";
import { useJiraIssue, useJiraLink } from "@/lib/jira/queries";
import {
  jiraPlainTextSegments,
  ReviewJiraLinks,
} from "@/lib/jira/review-links";
import { toastError } from "@/lib/toast";

export function ReviewJiraText({ text }: { text: string }) {
  const jira = useContext(ReviewJiraLinks);
  if (!jira) return text;
  let offset = 0;
  return jiraPlainTextSegments(text, jira.project).map((part) => {
    const at = offset;
    offset += part.text.length;
    if (!part.key) return part.text;
    const key = part.key;
    const url = jiraBrowserUrl(jira.site, key);
    return (
      <a
        className="pointer-events-auto text-primary hover:underline"
        key={at}
        href={url}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (hasChordModifier(event)) void openUrl(url).catch(toastError);
          else jira.open(key);
        }}
        onAuxClick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          event.stopPropagation();
          void openUrl(url).catch(toastError);
        }}
      >
        {part.text}
      </a>
    );
  });
}

export function ReviewJiraProvider({
  repoPath,
  requestIdentity,
  children,
}: {
  repoPath: string;
  requestIdentity: string;
  children: ReactNode;
}) {
  const t = useT();
  const link = useJiraLink(repoPath).data;
  const [selected, setSelected] = useState<{
    site: string;
    key: string;
    requestIdentity: string;
  } | null>(null);
  const key =
    selected &&
    selected.site === link?.siteHost &&
    selected.requestIdentity === requestIdentity
      ? selected.key
      : null;
  const issue = useJiraIssue(repoPath, link, key);
  return (
    <>
      <ReviewJiraLinks.Provider
        value={
          link
            ? {
                site: link.siteHost,
                project: link.projectKey,
                open: (key) =>
                  setSelected({ site: link.siteHost, key, requestIdentity }),
              }
            : null
        }
      >
        {children}
      </ReviewJiraLinks.Provider>
      {link && key && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <DialogContent className="flex max-h-[85vh] flex-col">
            <DialogHeader>
              <DialogTitle className="pr-8">
                {key}
                {issue.data ? ` · ${issue.data.summary}` : ""}
              </DialogTitle>
              <DialogDescription>
                {issue.data?.statusName || t("Jira issue")}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-auto">
              {issue.isPending && (
                <p role="status">{t("Loading Jira issue…")}</p>
              )}
              {issue.isError && (
                <p role="alert">{presentError(issue.error).summary}</p>
              )}
              {issue.data?.descriptionMd && (
                <Markdown>{issue.data.descriptionMd}</Markdown>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  void openUrl(jiraBrowserUrl(link.siteHost, key)).catch(
                    toastError,
                  )
                }
              >
                {t("Open in Jira")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
