const MIN_PREFERRED_WIDTH = 288;
const MAX_SIDEBAR_WIDTH = 560;
const MIN_DETAIL_WIDTH = 320;

/** Clamp the displayed width, not the saved preference: when a window grows
 * again, the sidebar can recover its previous width. */
export function repositorySidebarWidth(
  containerWidth: number | null,
  preference: number | null,
): { min: number; max: number; width: number } {
  const available = Math.floor(containerWidth ?? 1200);
  const max = Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(0, available - MIN_DETAIL_WIDTH),
  );
  const min = Math.min(MIN_PREFERRED_WIDTH, max);
  const defaultWidth = Math.min(
    384,
    Math.round((containerWidth ?? 1000) * 0.32),
  );
  return {
    min,
    max,
    width: Math.min(max, Math.max(min, Math.round(preference ?? defaultWidth))),
  };
}
