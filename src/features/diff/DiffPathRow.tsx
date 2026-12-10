import { createContext, type ReactNode, type Ref, useContext } from "react";
import { createPortal } from "react-dom";
import { PathText } from "@/components/path-text";

// Boot-path file: the lazy wrappers' Suspense fallback renders from here, so it
// must not import DiffSurface, DiffViewer or diff-rows (DiffSurfaceLazy.tsx
// states the chunk rule), or the diff chunk joins the entry bundle.

/** The diff pane's root, shared by DiffContent's shell and the lazy fallback:
 *  the size line's and the truncated label's container variants name
 *  `diff-pane`, and a fallback on other geometry would shift at the swap.
 *  ph-no-capture: the pane shows user paths and code session replay must not
 *  see. */
export const DIFF_PANE_ROOT_CLASS =
  "ph-no-capture @container/diff-pane flex h-full flex-col";

/** The continuous Review header owns the active file's toolbar position. */
export const DiffPathControlsHost = createContext<HTMLElement | null>(null);

/**
 * The diff pane's path row: the file's path, optional `meta` beside it, then
 * the controls cluster holding `children`. DiffContent's shell and the lazy
 * fallback both render it, so the fallback-to-shell swap moves nothing.
 */
export function DiffPathRow({
  filePath,
  meta,
  controlsRef,
  children,
}: {
  filePath: string;
  meta?: ReactNode;
  controlsRef?: Ref<HTMLSpanElement>;
  children?: ReactNode;
}) {
  const host = useContext(DiffPathControlsHost);
  // A silent focus landing for swaps and for a picker that closes while hidden.
  const controls = (
    <span
      ref={controlsRef}
      tabIndex={-1}
      className="flex min-h-7 shrink-0 items-center gap-1.5 outline-none"
    >
      {children}
    </span>
  );
  return (
    <div
      data-diff-path-row
      className="flex items-center justify-between gap-2 border-b px-3 py-1.5"
    >
      <PathText
        path={filePath}
        className="flex-1 font-mono text-xs text-muted-foreground"
      />
      {host ? (
        createPortal(
          <>
            {meta}
            {controls}
          </>,
          host,
        )
      ) : (
        <>
          {meta}
          {controls}
        </>
      )}
    </div>
  );
}

/**
 * A lazy DiffSurface/DiffContent while the diff chunk loads: the shell's root
 * and path row over a blank busy body, so the pane's header is already in
 * place. Reports no settle gate, so a slot hosting it stays unsettled.
 */
export function DiffPaneFallback({ filePath }: { filePath: string }) {
  return (
    <div className={DIFF_PANE_ROOT_CLASS}>
      <DiffPathRow filePath={filePath} />
      {/* A sibling of the busy region, never inside it: aria-busy suppresses
          its descendants' live announcements. */}
      <span role="status" className="sr-only">
        Loading the diff…
      </span>
      <div aria-busy className="min-h-0 flex-1" />
    </div>
  );
}
