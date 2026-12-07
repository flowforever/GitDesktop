import { useState } from "react";

const KEY = "giteverything.work-tab-layout";

export const MIN_WORK_RAIL_WIDTH = 208;
export const MAX_WORK_RAIL_WIDTH = 400;
export const DEFAULT_WORK_RAIL_WIDTH = 256;

export function clampWorkRailWidth(value: number) {
  return Math.min(
    MAX_WORK_RAIL_WIDTH,
    Math.max(MIN_WORK_RAIL_WIDTH, Math.round(value)),
  );
}

interface WorkTabLayout {
  vertical: boolean;
  railCollapsed: boolean;
  railWidth: number;
  queuesCollapsed: boolean;
}

function readLayout(): WorkTabLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      vertical: saved?.vertical === true,
      railCollapsed: saved?.vertical === true && saved?.railCollapsed === true,
      railWidth:
        typeof saved?.railWidth === "number" && Number.isFinite(saved.railWidth)
          ? clampWorkRailWidth(saved.railWidth)
          : DEFAULT_WORK_RAIL_WIDTH,
      queuesCollapsed: saved?.queuesCollapsed === true,
    };
  } catch {
    return {
      vertical: false,
      railCollapsed: false,
      railWidth: DEFAULT_WORK_RAIL_WIDTH,
      queuesCollapsed: false,
    };
  }
}

export function useWorkTabLayout() {
  const [layout, setLayout] = useState(readLayout);
  function save(next: WorkTabLayout) {
    setLayout(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // The layout still works for this window if storage is unavailable.
    }
  }
  return {
    ...layout,
    cycleLayout: () =>
      save({
        ...layout,
        vertical: !layout.vertical || !layout.railCollapsed,
        railCollapsed: layout.vertical && !layout.railCollapsed,
      }),
    toggleQueues: () =>
      save({ ...layout, queuesCollapsed: !layout.queuesCollapsed }),
    setRailWidth: (railWidth: number) =>
      save({ ...layout, railWidth: clampWorkRailWidth(railWidth) }),
  };
}
