import { PreviewCard } from "@base-ui/react/preview-card";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Markdown } from "@/components/markdown/markdown";
import { usePanelPortalContainer } from "@/components/panel-portal";
import { JiraRenderedDescription } from "@/features/issues/JiraRenderedDescription";
import { presentError } from "@/lib/error-summary";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { jiraBrowserUrl } from "@/lib/jira/connection";
import {
  jiraCredentialScope,
  useJiraCredentialScope,
} from "@/lib/jira/credential-scope";
import { useJiraProjectCatalogs } from "@/lib/jira/project-catalog";
import { useJiraIssue } from "@/lib/jira/queries";
import {
  jiraPlainTextSegments,
  ReviewJiraLinks,
} from "@/lib/jira/review-links";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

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
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch")
            jira.preview(key, event.currentTarget, "pointer");
        }}
        onPointerLeave={(event) => jira.leave(event.currentTarget, "pointer")}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible"))
            jira.preview(key, event.currentTarget, "focus");
        }}
        onBlur={(event) => jira.leave(event.currentTarget, "focus")}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          jira.openInBrowser(url);
        }}
        onAuxClick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          event.stopPropagation();
          jira.openInBrowser(url);
        }}
      >
        {part.text}
        <ArrowUpRightIcon
          aria-hidden="true"
          className="ml-0.5 inline size-3 align-baseline"
        />
      </a>
    );
  });
}

type Selection = {
  site: string;
  key: string;
  parentTrail: string[];
  credentialRevision: string;
  requestIdentity: string;
  anchor: HTMLAnchorElement;
};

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
  const container = usePanelPortalContainer();
  const titleId = useId();
  const resolveSite = useCallback(
    (key: string) => resolve(key)?.siteHost,
    [resolve],
  );
  const [selected, setSelected] = useState<Selection | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const popup = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  function resize(width: number, height: number) {
    setSize({
      width: Math.min(Math.max(260, width), window.innerWidth - 24),
      height: Math.min(Math.max(185, height), window.innerHeight - 24),
    });
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointer = useRef<HTMLAnchorElement | null>(null);
  const focus = useRef<HTMLAnchorElement | null>(null);
  const active = useRef<HTMLAnchorElement | null>(null);
  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const close = useCallback(() => {
    clearTimer();
    drag.current = null;
    active.current = null;
    pointer.current = null;
    focus.current = null;
    setSelected(null);
  }, [clearTimer]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !active.current) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      clearTimer();
    };
  }, [clearTimer, close]);

  const link = selected ? resolve(selected.key) : null;
  const scope = useJiraCredentialScope(link?.siteHost ?? "");
  const key =
    selected &&
    scope.phase === "active" &&
    selected.credentialRevision === scope.revision &&
    selected.anchor.isConnected &&
    selected.site === link?.siteHost &&
    selected.requestIdentity === requestIdentity
      ? (selected.parentTrail.at(-1) ?? selected.key)
      : null;
  const issue = useJiraIssue(repoPath, link, key);
  // Repo Issues intentionally keeps previous data during navigation. Never
  // show it under a different hover anchor, even on the same Jira instance.
  const data = issue.isPlaceholderData ? undefined : issue.data;
  const pending = issue.isPending || issue.isPlaceholderData;
  const parentKey = data?.parent?.key;
  const canOpenParent =
    selected &&
    parentKey &&
    parentKey !== selected.key &&
    !selected.parentTrail.includes(parentKey);

  function navigateParent(parentTrail: string[]) {
    if (!selected) return;
    clearTimer();
    title.current?.focus({ preventScroll: true });
    setSelected((current) =>
      current === selected ? { ...current, parentTrail } : current,
    );
  }

  function scheduleClose(anchor: HTMLAnchorElement) {
    if (
      active.current !== anchor ||
      focus.current === anchor ||
      pointer.current === anchor
    )
      return;
    clearTimer();
    timer.current = setTimeout(close, 240);
  }
  function openInBrowser(url: string) {
    close();
    void openUrl(url).catch(toastError);
  }

  return (
    <>
      <ReviewJiraLinks.Provider
        value={{
          resolveSite,
          preview: (key, anchor, mode) => {
            const site = resolveSite(key);
            if (!site) return;
            if (mode === "pointer") pointer.current = anchor;
            else focus.current = anchor;
            clearTimer();
            const credential = jiraCredentialScope(site);
            if (credential.phase !== "active") return;
            if (
              active.current === anchor &&
              selected?.anchor === anchor &&
              selected.credentialRevision === credential.revision
            )
              return;
            active.current = anchor;
            const show = () => {
              timer.current = null;
              if (
                anchor.isConnected &&
                jiraCredentialScope(site).revision === credential.revision
              )
                setSelected({
                  site,
                  key,
                  parentTrail: [],
                  credentialRevision: credential.revision,
                  requestIdentity,
                  anchor,
                });
            };
            if (mode === "focus") show();
            else {
              setSelected(null);
              timer.current = setTimeout(show, 240);
            }
          },
          leave: (anchor, mode) => {
            const claim = mode === "pointer" ? pointer : focus;
            if (claim.current === anchor) claim.current = null;
            if (
              active.current !== anchor ||
              pointer.current === anchor ||
              focus.current === anchor
            )
              return;
            if (selected?.anchor !== anchor) close();
            else scheduleClose(anchor);
          },
          openInBrowser,
        }}
      >
        {children}
      </ReviewJiraLinks.Provider>
      {link && key && selected && (
        <PreviewCard.Root
          open
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <PreviewCard.Portal container={container}>
            <PreviewCard.Positioner
              anchor={selected.anchor}
              side="right"
              sideOffset={8}
              align="start"
              collisionPadding={12}
              positionMethod="fixed"
              className="z-50 data-[anchor-hidden]:invisible"
            >
              <PreviewCard.Popup
                ref={popup}
                style={size ?? undefined}
                aria-labelledby={titleId}
                className="flex h-[min(75dvh,30rem)] max-h-[min(calc(100dvh-1.5rem),var(--available-height))] w-[40rem] max-w-[min(calc(100dvw-1.5rem),var(--available-width))] flex-col rounded-xl border bg-popover text-popover-foreground shadow-lg"
                onPointerEnter={() => {
                  pointer.current = selected.anchor;
                  clearTimer();
                }}
                onPointerLeave={(event) => {
                  if (drag.current || event.relatedTarget === selected.anchor)
                    return;
                  if (pointer.current === selected.anchor)
                    pointer.current = null;
                  scheduleClose(selected.anchor);
                }}
              >
                <PreviewCard.Arrow className="size-2.5 rotate-45 border-l border-b bg-popover data-[side=top]:-bottom-1.5 data-[side=top]:rotate-[315deg] data-[side=bottom]:-top-1.5 data-[side=bottom]:rotate-[135deg] data-[side=left]:-right-1.5 data-[side=left]:rotate-[225deg] data-[side=right]:-left-1.5" />
                <header className="shrink-0 px-4 pt-4 pb-3">
                  {selected.parentTrail.length > 0 && (
                    <button
                      type="button"
                      className="mb-2 rounded px-1 text-xs font-medium text-primary hover:underline"
                      onClick={() =>
                        navigateParent(selected.parentTrail.slice(0, -1))
                      }
                    >
                      {t("Back to previous Jira ticket")}
                    </button>
                  )}
                  <div className="flex min-w-0 items-start justify-between gap-2 text-xs">
                    <span className="font-semibold text-muted-foreground">
                      {key}
                    </span>
                    {data?.statusName && (
                      <span
                        className={cn(
                          "inline-flex max-w-[65%] items-center gap-1.5 break-words rounded-full px-2 py-1 font-medium",
                          data.statusCategory === "done"
                            ? "bg-success/10 text-success"
                            : data.statusCategory === "indeterminate"
                              ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        <span
                          className="size-1.5 shrink-0 rounded-full bg-current"
                          aria-hidden="true"
                        />
                        {data.statusName}
                      </span>
                    )}
                  </div>
                  <h3
                    id={titleId}
                    ref={title}
                    tabIndex={-1}
                    className="mt-2 line-clamp-3 break-words text-base leading-snug font-semibold"
                  >
                    {data?.summary || t("Jira issue")}
                  </h3>
                  {(data?.assignee?.label || data?.priorityName) && (
                    <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
                      {data.assignee?.label && (
                        <div className="flex min-w-0 items-center gap-1.5">
                          <dt className="text-muted-foreground">
                            {t("Assignee")}
                          </dt>
                          <dd className="flex min-w-0 items-center gap-1.5 font-medium">
                            <span
                              aria-hidden="true"
                              className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[10px]"
                            >
                              {Array.from(
                                data.assignee.label,
                              )[0]?.toUpperCase()}
                            </span>
                            <span className="break-all">
                              {data.assignee.label}
                            </span>
                          </dd>
                        </div>
                      )}
                      {data.priorityName && (
                        <div className="flex items-center gap-1.5">
                          <dt className="text-muted-foreground">
                            {t("Priority")}
                          </dt>
                          <dd className="font-medium">{data.priorityName}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                  {canOpenParent && (
                    <button
                      type="button"
                      className="mt-2 rounded px-1 text-left text-xs font-medium text-primary hover:underline"
                      onClick={() =>
                        navigateParent([...selected.parentTrail, parentKey])
                      }
                    >
                      {t("Parent ticket")}: {parentKey}
                    </button>
                  )}
                </header>
                <div
                  key={key}
                  className="mx-4 min-h-0 flex-1 overflow-auto overscroll-contain border-t py-3 text-xs"
                >
                  {pending && (
                    <p role="status" className="text-muted-foreground">
                      {t("Loading Jira issue…")}
                    </p>
                  )}
                  {!pending && issue.isError && (
                    <p role="alert">{presentError(issue.error).summary}</p>
                  )}
                  {data && (
                    <>
                      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
                        {t("Description")}
                      </h4>
                      {data.descriptionHtml ? (
                        <JiraRenderedDescription
                          html={data.descriptionHtml}
                          issueUrl={jiraBrowserUrl(link.siteHost, key)}
                        />
                      ) : data.descriptionMd.trim() ? (
                        <Markdown>{data.descriptionMd}</Markdown>
                      ) : (
                        <p className="text-muted-foreground">
                          {t("No description provided.")}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <footer className="flex shrink-0 justify-end border-t pr-9 pl-4 py-2.5">
                  <a
                    className="inline-flex items-center gap-1 rounded px-1 text-xs font-semibold text-primary hover:underline"
                    href={jiraBrowserUrl(link.siteHost, key)}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      openInBrowser(jiraBrowserUrl(link.siteHost, key));
                    }}
                  >
                    {t("Open in Jira")}{" "}
                    <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                  </a>
                  <button
                    type="button"
                    aria-label={t("Resize Jira preview")}
                    className="absolute right-1 bottom-1 grid size-6 cursor-nwse-resize touch-none place-items-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                    onPointerDown={(event) => {
                      const rect = popup.current?.getBoundingClientRect();
                      if (!rect || event.button !== 0) return;
                      clearTimer();
                      drag.current = {
                        x: event.clientX,
                        y: event.clientY,
                        width: rect.width,
                        height: rect.height,
                      };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (!drag.current) return;
                      const start = drag.current;
                      resize(
                        start.width + event.clientX - start.x,
                        start.height + event.clientY - start.y,
                      );
                    }}
                    onLostPointerCapture={() => {
                      drag.current = null;
                    }}
                    onKeyDown={(event) => {
                      if (hasChordModifier(event)) return;
                      const rect = popup.current?.getBoundingClientRect();
                      if (
                        !rect ||
                        ![
                          "ArrowUp",
                          "ArrowDown",
                          "ArrowLeft",
                          "ArrowRight",
                        ].includes(event.key)
                      )
                        return;
                      event.preventDefault();
                      event.stopPropagation();
                      const x =
                        event.key === "ArrowRight"
                          ? 24
                          : event.key === "ArrowLeft"
                            ? -24
                            : 0;
                      const y =
                        event.key === "ArrowDown"
                          ? 24
                          : event.key === "ArrowUp"
                            ? -24
                            : 0;
                      resize(rect.width + x, rect.height + y);
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      className="size-4"
                      fill="none"
                      stroke="currentColor"
                    >
                      <path d="M6 13l7-7M10 13l3-3" />
                    </svg>
                  </button>
                </footer>
              </PreviewCard.Popup>
            </PreviewCard.Positioner>
          </PreviewCard.Portal>
        </PreviewCard.Root>
      )}
    </>
  );
}
