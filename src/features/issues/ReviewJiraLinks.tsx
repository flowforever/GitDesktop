import { openUrl } from "@tauri-apps/plugin-opener";
import { type ReactNode, useCallback, useContext, useState } from "react";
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
import { useJiraProjectCatalogs } from "@/lib/jira/project-catalog";
import { useJiraIssue } from "@/lib/jira/queries";
import {
  jiraPlainTextSegments,
  ReviewJiraLinks,
} from "@/lib/jira/review-links";
import { toastError } from "@/lib/toast";

export function ReviewJiraText({ text }: { text: string }) {
  const jira = useContext(ReviewJiraLinks);
  if (!jira) return text;
  let offset = 0;
  return jiraPlainTextSegments(text, jira.resolveSite).map((part) => {
    const at = offset;
    offset += part.text.length;
    if (!part.key) return part.text;
    const key = part.key;
    const site = jira.resolveSite(key);
    if (!site) return part.text;
    const url = jiraBrowserUrl(site, key);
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
  const resolve = useJiraProjectCatalogs();
  const resolveSite = useCallback(
    (key: string) => resolve(key)?.siteHost,
    [resolve],
  );
  const [selected, setSelected] = useState<{
    site: string;
    key: string;
    requestIdentity: string;
  } | null>(null);
  const link = selected ? resolve(selected.key) : null;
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
        value={{
          resolveSite,
          open: (key) => {
            const site = resolveSite(key);
            if (site) setSelected({ site, key, requestIdentity });
          },
        }}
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
