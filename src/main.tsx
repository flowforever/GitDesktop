import { JiraProjectCatalogRefresh } from "@/lib/jira/project-catalog";
// Position is load-bearing: the transport must be installed before any other
// module's evaluation can reach an invoke() — this import stays FIRST.
import "@/lib/transport/install-desktop";
import { QueryClientProvider } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorDialog } from "@/features/errors/ErrorDialog";
import { WorkspaceMrLinks } from "@/features/pulls/WorkspaceMrLinks";
import { REPO_WINDOW_PREFIX } from "@/features/repo-windows/bridge";
import { DetachedRepoWindow } from "@/features/repo-windows/DetachedRepoWindow";
import { REVIEW_WINDOW_PREFIX } from "@/features/review-windows/bridge";
import { DetachedReviewWindow } from "@/features/review-windows/DetachedReviewWindow";
import { initAnalytics } from "@/lib/analytics";
import { applyLanguage, initLanguage } from "@/lib/i18n/runtime";
import { calmTransition } from "@/lib/motion";
import { queryClient } from "@/lib/query-client";
import { loadSettings } from "@/lib/settings/api";
import { commitTheme, initTheme } from "@/lib/theme";
import { subscribeToastClearance, toastClearance } from "@/lib/toast-clearance";
import { useIsDark } from "@/lib/use-is-dark";
import { initZoom } from "@/lib/zoom/zoom";
import App from "./App.tsx";
import "./App.css";
// Position is load-bearing: the vendored diff-view CSS must be imported plain
// (UNLAYERED) and LAST, so its rules win utility-name ties on the library's own
// markup — e.g. the add-widget "+" button reveals via `group-hover:visible`,
// which our `.invisible` utility would otherwise beat if this sheet were demoted
// into a cascade layer. Its two harmful `color: initial` slot-resets are stripped
// at build time instead (see vite.config.ts), so no layering is needed.
import "@git-diff-view/react/styles/diff-view.css";

// Apply the saved appearance before first paint,
// reading a localStorage mirror synchronously so a saved override doesn't flash
// through the OS default; the authoritative store value reconciles below.
const native = isTauri();
const detachedReview =
  native && getCurrentWindow().label.startsWith(REVIEW_WINDOW_PREFIX);
const detachedRepo =
  native && getCurrentWindow().label.startsWith(REPO_WINDOW_PREFIX);
const macTitlebar = native && /Mac/.test(navigator.platform);
if (macTitlebar) document.documentElement.dataset.reviewMac = "";
initTheme();
initLanguage();
// Same idiom for the GUI zoom: its mirror applies now, and it reconciles
// against the settings store itself.
initZoom();

// Boot analytics after settings load — never blocks the render. Session replay
// stays off unless the user opted in (recordReplay).
loadSettings()
  .then((s) => {
    // Reconcile the flash-mirror against the authoritative persisted value.
    commitTheme(s);
    applyLanguage(s.uiLanguage);
    if (!detachedReview && !detachedRepo)
      initAnalytics(s.analyticsEnabled, s.recordReplay);
  })
  .catch(() => {
    // Analytics is best-effort — never surface its failures.
  });

// Beyond position and closeButton, only theme and the offset props ride along:
// the wrapper spreads caller props last, so toastOptions would drop its cn-toast
// class, className its toaster group class, and style its CSS variables.
// theme carries the app's resolved theme, since next-themes has no provider
// here and the wrapper alone would follow the OS scheme. Unlifted, sonner
// keeps its own default offset.
function AppToaster() {
  const isDark = useIsDark();
  const lift = useSyncExternalStore(subscribeToastClearance, toastClearance);
  const offset = lift > 0 ? { bottom: lift } : undefined;
  return (
    <Toaster
      position="bottom-right"
      closeButton
      theme={isDark ? "dark" : "light"}
      offset={offset}
      mobileOffset={offset}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <WorkspaceMrLinks />
      {!detachedReview && !detachedRepo && <JiraProjectCatalogRefresh />}
      <TooltipProvider>
        <ErrorBoundary>
          {/* One calm motion baseline: reducedMotion="user" disables transform/
              layout motion for users who ask (opacity still fades); LazyMotion +
              `m` keeps the bundle small (use m.*, never motion.*). */}
          <LazyMotion features={domAnimation} strict>
            <MotionConfig reducedMotion="user" transition={calmTransition}>
              {detachedReview ? (
                <DetachedReviewWindow />
              ) : detachedRepo ? (
                <DetachedRepoWindow />
              ) : (
                <App />
              )}
            </MotionConfig>
          </LazyMotion>
        </ErrorBoundary>
        <AppToaster />
        <ErrorDialog />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
