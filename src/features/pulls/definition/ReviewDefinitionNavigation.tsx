import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { diffLang } from "@/features/diff/diff-lang";
import { HighlightedLine } from "@/features/diff/HighlightedLine";
import { isModClick } from "@/lib/hotkeys/binding";
import {
  type ReviewDefinitionPosition,
  readReviewDefinitionPosition,
} from "./review-definition-position";
import { DEFINITION_FILE_RE } from "./review-definition-types";
import {
  type DefinitionScope,
  type ReviewDefinitionPreview,
  useReviewDefinition,
} from "./use-review-definition";

function positionAtPoint(event: MouseEvent, host: HTMLElement) {
  const point = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (point)
    return readReviewDefinitionPosition(host, point.offsetNode, point.offset);
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range
    ? readReviewDefinitionPosition(
        host,
        range.startContainer,
        range.startOffset,
      )
    : null;
}

function DefinitionPreview({
  result,
  close,
}: {
  result: ReviewDefinitionPreview;
  close: () => void;
}) {
  const [index, setIndex] = useState(0);
  const target = result.targets[index] ?? result.targets[0];
  const lines = target.text.split(/\r?\n/);
  const [page, setPage] = useState(() => Math.floor((target.line - 1) / 350));
  const pageFrom = page * 350;
  const visible = lines.slice(pageFrom, pageFrom + 350);
  function changeTarget(next: number) {
    setIndex(next);
    setPage(Math.floor((result.targets[next].line - 1) / 350));
  }
  const selected = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const language = diffLang(target.path);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const position = selected.current;
    const host = scroll.current;
    if (
      position?.dataset.definitionLine === String(target.line) &&
      target.path &&
      host
    )
      host.scrollTop = position.offsetTop - host.clientHeight / 2;
  }, [target]);
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      aria-label="Definition"
      className="ph-no-capture absolute inset-0 z-20 flex min-h-0 flex-col bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <Button ref={back} variant="outline" size="xs" onClick={close}>
          <span aria-hidden>←</span> Back to review
        </Button>
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs"
          title={target.path}
        >
          {target.path}:{target.line}
        </span>
        <span className="text-xs text-muted-foreground">
          {result.side === "old" ? "Old side" : "New side"} ·{" "}
          {result.sha.slice(0, 8)}
        </span>
      </div>
      {result.targets.length > 1 && (
        <label className="flex shrink-0 items-center gap-2 border-b px-3 py-2 text-xs">
          Definitions
          <select
            className="min-w-0 flex-1 rounded-md border bg-background p-1"
            value={index}
            onChange={(event) => changeTarget(Number(event.target.value))}
          >
            {result.targets.map((item, i) => (
              <option
                key={`${item.path}:${item.line}:${item.column}`}
                value={i}
              >
                {item.name} · {item.path}:{item.line}
              </option>
            ))}
          </select>
        </label>
      )}
      <div
        ref={scroll}
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-auto py-1 font-mono text-xs leading-relaxed"
      >
        {pageFrom > 0 && (
          <Button variant="ghost" size="xs" onClick={() => setPage(page - 1)}>
            Previous lines
          </Button>
        )}
        {visible.map((line, offset) => {
          const i = offset + pageFrom;
          return (
            <div
              key={i}
              ref={i + 1 === target.line ? selected : undefined}
              data-definition-line={
                i + 1 === target.line ? target.line : undefined
              }
              className={
                i + 1 === target.line
                  ? "flex min-w-max bg-primary/10"
                  : "flex min-w-max"
              }
              aria-current={i + 1 === target.line ? "location" : undefined}
            >
              <span className="w-12 shrink-0 select-none px-2 text-right text-muted-foreground">
                {i + 1}
              </span>
              <HighlightedLine
                content={line}
                language={
                  language === "tsx"
                    ? "typescript"
                    : language === "jsx"
                      ? "javascript"
                      : language
                }
                className="whitespace-pre"
              />
            </div>
          );
        })}
        {pageFrom + visible.length < lines.length && (
          <Button variant="ghost" size="xs" onClick={() => setPage(page + 1)}>
            Next lines
          </Button>
        )}
      </div>
    </section>
  );
}

type Menu = { x: number; y: number; position: ReviewDefinitionPosition };
export function ReviewDefinitionNavigation({
  contentRef,
  scope,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  scope: DefinitionScope;
}) {
  const navigation = useReviewDefinition(scope);
  const [menu, setMenu] = useState<Menu | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const capture = useEffectEvent((event: MouseEvent, contextMenu: boolean) => {
    const host = contentRef.current;
    if (!host || !scope.enabled || navigation.preview || event.defaultPrevented)
      return;
    if (!contextMenu && !isModClick(event)) return;
    if (
      !(event.target instanceof Element) ||
      event.target.closest("a,button,[inert]")
    )
      return;
    const position = positionAtPoint(event, host);
    if (!position || !DEFINITION_FILE_RE.test(position.path)) return;
    event.preventDefault();
    event.stopPropagation();
    origin.current = event.target.closest<HTMLElement>("[data-diff-file-path]");
    if (contextMenu)
      setMenu({
        x: Math.max(0, Math.min(event.clientX, window.innerWidth - 176)),
        y: Math.max(0, Math.min(event.clientY, window.innerHeight - 38)),
        position,
      });
    else void navigation.open(position);
  });
  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const click = (event: MouseEvent) => capture(event, false);
    const context = (event: MouseEvent) => capture(event, true);
    host.addEventListener("click", click, true);
    host.addEventListener("contextmenu", context, true);
    return () => {
      host.removeEventListener("click", click, true);
      host.removeEventListener("contextmenu", context, true);
    };
  }, [contentRef]);
  useEffect(() => {
    if (!menu) return;
    menuButton.current?.focus({ preventScroll: true });
    function clickOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !menuButton.current?.contains(event.target)
      )
        setMenu(null);
    }
    document.addEventListener("pointerdown", clickOutside, true);
    return () =>
      document.removeEventListener("pointerdown", clickOutside, true);
  }, [menu]);
  const previewOpen = navigation.preview !== null;
  useLayoutEffect(() => {
    const host = contentRef.current;
    if (!host || !previewOpen) return;
    const before = host.inert;
    host.inert = true;
    return () => {
      host.inert = before;
    };
  }, [contentRef, previewOpen]);
  function restoreFocus() {
    const element = origin.current;
    // Wait for the preview cleanup to release the inert code pane.
    requestAnimationFrame(() => {
      if (!element?.isConnected) return;
      if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
      element.focus({ preventScroll: true });
    });
  }
  const activeMenu =
    menu?.position.shownPath === scope.path &&
    menu.position.paintedHead === scope.headSha &&
    scope.enabled
      ? menu
      : null;
  return (
    <>
      {activeMenu &&
        createPortal(
          <div
            className="fixed z-50 rounded-md border bg-popover p-1 shadow-md"
            style={{ left: activeMenu.x, top: activeMenu.y }}
          >
            <Button
              ref={menuButton}
              variant="ghost"
              size="sm"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenu(null);
                  restoreFocus();
                }
              }}
              onClick={() => {
                setMenu(null);
                void navigation.open(activeMenu.position);
              }}
            >
              Go to definition
            </Button>
          </div>,
          document.body,
        )}
      {navigation.working && (
        <div
          role="status"
          className="pointer-events-none absolute right-3 bottom-3 z-10 rounded-md border bg-background px-2 py-1 text-xs shadow-sm"
        >
          Finding definition…
        </div>
      )}
      {navigation.preview && (
        <DefinitionPreview
          key={JSON.stringify(
            navigation.preview.targets.map(({ path, line }) => [path, line]),
          )}
          result={navigation.preview}
          close={() => {
            navigation.close();
            restoreFocus();
          }}
        />
      )}
    </>
  );
}
