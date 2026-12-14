import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  type Ref,
  type RefObject,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { useDiffPaneHold } from "./diff-pane-hold";
import {
  type DiffFindScope,
  type DiffTextMatch,
  findDiffText,
  highlightDiffMatches,
  revealDiffMatch,
} from "./text-search";
import "./text-search.css";

export interface DiffFindSeed {
  query: string;
  matchCase: boolean;
}

export interface DiffFindHandle {
  show: (seed?: DiffFindSeed) => void;
}

/** One find bar for the staging renderer and every read-only diff layout. */
export function DiffTextSearch({
  contentRef,
  scope = "diff",
  ref,
  onGlobalSearch,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  scope?: DiffFindScope;
  ref?: Ref<DiffFindHandle>;
  onGlobalSearch?: (seed: DiffFindSeed) => boolean;
}) {
  const t = useT();
  const searchLabel =
    scope === "review"
      ? t("Find in review section")
      : scope === "source"
        ? t("Find in file")
        : "Find in diff";
  const closeLabel =
    scope === "review"
      ? t("Close review search")
      : scope === "source"
        ? t("Close file search")
        : "Close diff search";
  const { interactive } = useDiffPaneHold();
  const panelActive = usePanelActive();
  const enabled = interactive && panelActive;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [matchCase, setMatchCase] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [found, setFound] = useState<{
    query: string;
    matches: DiffTextMatch[];
    capped: boolean;
  }>({ query: "", matches: [], capped: false });
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const owner = useId();
  const bindings = useEffectiveBindings();
  const settings = useSettings();
  const shortcut = Object.hasOwn(settings.data?.hotkeys ?? {}, "find-in-diff")
    ? bindings.get("find-in-diff")
    : bindings.get("focus-filter");
  const hint = shortcut ? formatBinding(shortcut) : undefined;
  if (!enabled && open) setOpen(false);

  function show(seed?: DiffFindSeed) {
    if (
      !enabled ||
      !contentRef.current?.isConnected ||
      contentRef.current.closest('[inert],[hidden],[aria-hidden="true"]')
    )
      return;
    if (!open)
      previousFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    if (seed) {
      setQuery(seed.query);
      setMatchCase(seed.matchCase);
      setCursor(0);
    }
    setOpen(true);
    inputRef.current?.focus();
    inputRef.current?.select();
  }
  function close() {
    setOpen(false);
    setFound({ query: "", matches: [], capped: false });
    if (previousFocus.current?.isConnected)
      previousFocus.current.focus({ preventScroll: true });
  }
  useImperativeHandle(ref, () => ({ show }));
  useHotkeyAction("find-in-diff", () => show(), enabled);
  useSeedOnOpen(open && enabled, () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  });
  useEffect(() => {
    const host = contentRef.current;
    if (!host || !open || !enabled) return;
    const read = () =>
      setFound({
        query: deferredQuery,
        ...findDiffText(host, deferredQuery, matchCase, scope),
      });
    read();
    const observer = new MutationObserver((mutations) => {
      // Scrolling or decorating a virtual source changes its DOM, not its text.
      if (
        mutations.some(
          ({ target, attributeName }) =>
            attributeName === "data-find-source-editor" ||
            !(
              target instanceof Element ? target : target.parentElement
            )?.closest("[data-find-source-editor]"),
        )
      )
        read();
    });
    observer.observe(host, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "aria-hidden",
        "data-find-source-editor",
        "data-flow-current",
      ],
    });
    return () => observer.disconnect();
  }, [contentRef, open, enabled, deferredQuery, matchCase, scope]);
  const matches = found.query === deferredQuery ? found.matches : [];
  const active = Math.min(cursor, Math.max(0, matches.length - 1));
  const highlighting =
    open && enabled && query !== "" && query === deferredQuery;
  useEffect(() => {
    if (!highlighting) return;
    const clear = highlightDiffMatches(owner, matches, active);
    const clearReveal = revealDiffMatch(matches[active]);
    return () => {
      clearReveal?.();
      clear();
    };
  }, [highlighting, owner, matches, active]);
  function step(direction: number) {
    if (matches.length)
      setCursor((active + direction + matches.length) % matches.length);
  }
  if (!open || !enabled) return null;
  const searching = query !== deferredQuery || found.query !== query;
  return (
    <div className="pointer-events-none sticky top-0 z-30 flex h-0 items-start justify-end">
      <div
        role="search"
        aria-label={scope === "diff" ? "Diff text search" : searchLabel}
        className="ph-no-capture pointer-events-auto mr-2 mt-1 flex w-full max-w-[min(100%,30rem)] min-w-0 items-center gap-1 border bg-popover p-1 text-popover-foreground shadow-md"
        data-mr-scoped-find={onGlobalSearch ? "" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <MagnifyingGlassIcon
          aria-hidden
          className="ml-1 size-3.5 shrink-0 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          className="h-7 flex-1 border-0 px-1"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              step(event.shiftKey ? -1 : 1);
            }
          }}
        />
        <span
          role="status"
          className="shrink-0 text-[11px] text-muted-foreground"
          aria-live="polite"
        >
          {query === ""
            ? ""
            : searching
              ? "Searching…"
              : matches.length
                ? `${active + 1} of ${matches.length}${found.capped ? "+" : ""}`
                : "No matches"}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Match case"
          aria-pressed={matchCase}
          title="Match case"
          onClick={() => {
            setMatchCase((value) => !value);
            setCursor(0);
          }}
        >
          Aa
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          disabled={matches.length === 0 || searching}
          onClick={() => step(-1)}
        >
          <ArrowUpIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Next match"
          title="Next match (Enter)"
          disabled={matches.length === 0 || searching}
          onClick={() => step(1)}
        >
          <ArrowDownIcon aria-hidden />
        </Button>
        {onGlobalSearch && (
          <Button
            variant="link"
            size="xs"
            aria-haspopup="dialog"
            className="shrink-0"
            onClick={() => {
              if (!onGlobalSearch({ query, matchCase })) return;
              setOpen(false);
              setFound({ query: "", matches: [], capped: false });
            }}
          >
            {t("Search entire MR")}
            <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={closeLabel}
          title={
            hint ? `${closeLabel} (Esc) · Find: ${hint}` : `${closeLabel} (Esc)`
          }
          onClick={close}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
    </div>
  );
}
