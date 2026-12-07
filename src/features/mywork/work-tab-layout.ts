import { useState } from "react";

const KEY = "giteverything.work-tab-layout";

interface WorkTabLayout {
  vertical: boolean;
  railCollapsed: boolean;
  queuesCollapsed: boolean;
}

function readLayout(): WorkTabLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      vertical: saved?.vertical === true,
      railCollapsed: saved?.railCollapsed === true,
      queuesCollapsed: saved?.queuesCollapsed === true,
    };
  } catch {
    return { vertical: false, railCollapsed: false, queuesCollapsed: false };
  }
}

export function useWorkTabLayout() {
  const [layout, setLayout] = useState(readLayout);
  function toggle(key: keyof WorkTabLayout) {
    const next = { ...layout, [key]: !layout[key] };
    setLayout(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // The layout still works for this window if storage is unavailable.
    }
  }
  return { ...layout, toggle };
}
