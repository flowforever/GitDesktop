import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
  useRef,
} from "react";
import { ResizeSeparator } from "@/components/resize-separator";
import { DiffTextSearch } from "@/features/diff/DiffTextSearch";
import { useDiffRowFocus } from "@/features/diff/row-focus";
import { useSplitTextSelection } from "@/features/diff/split-text-selection";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useContainerWidth } from "@/lib/use-container-width";
import "./diff-columns.css";

const DiffSearchScope = createContext(false);

/** A containing page owns the find action for the diff renderers it hosts. */
export function SuppressNestedDiffSearch({
  children,
}: {
  children: ReactNode;
}) {
  return <DiffSearchScope value>{children}</DiffSearchScope>;
}

/** Adjusts either library split layout without replacing its tables or widgets. */
export function DiffColumns({
  mode,
  children,
  searchable = false,
  focusIdentity,
}: {
  mode: "split" | "unified";
  children: ReactNode;
  searchable?: boolean;
  focusIdentity?: string;
}) {
  const [measureRef, width] = useContainerWidth<HTMLDivElement>();
  const contentRef = useRef<HTMLDivElement>(null);
  useDiffRowFocus(contentRef, mode, focusIdentity);
  useSplitTextSelection(contentRef, mode === "split");
  const parentSearch = useContext(DiffSearchScope);
  const id = useId();
  const preferred = useDiffLayoutStore((s) => s.oldPanePercent);
  const setPercent = useDiffLayoutStore((s) => s.setOldPanePercent);
  const measuredWidth = width !== null && width > 0 ? width : null;
  const min =
    measuredWidth === null
      ? 20
      : Math.min(50, Math.max(20, (240 / measuredWidth) * 100));
  const max = 100 - min;
  const percent = Math.min(max, Math.max(min, preferred));
  const rounded = Math.round(percent * 10) / 10;
  return (
    <div
      ref={measureRef}
      id={id}
      className="gd-diff-columns"
      style={
        {
          "--gd-diff-old-width": `${percent}%`,
          "--gd-diff-old-width-px":
            measuredWidth === null
              ? undefined
              : `${(measuredWidth * percent) / 100}px`,
          "--gd-diff-new-width-px":
            measuredWidth === null
              ? undefined
              : `${(measuredWidth * (100 - percent)) / 100}px`,
        } as CSSProperties
      }
    >
      {searchable && !parentSearch && (
        <DiffTextSearch contentRef={contentRef} />
      )}
      <div ref={contentRef} data-gd-diff-row-focus className="min-w-0">
        <DiffSearchScope value={searchable || parentSearch}>
          {children}
        </DiffSearchScope>
      </div>
      {mode === "split" && max > min && (
        <ResizeSeparator
          label="Resize old and new diff panes"
          controls={id}
          min={min}
          max={max}
          value={percent}
          valueText={`Old pane ${rounded}%, new pane ${Math.round((100 - percent) * 10) / 10}%`}
          onValueChange={setPercent}
          pixelsPerUnit={measuredWidth === null ? 1 : measuredWidth / 100}
          step={2}
          largeStep={10}
          style={{ left: "var(--gd-diff-old-width)", marginLeft: -4 }}
        />
      )}
    </div>
  );
}
