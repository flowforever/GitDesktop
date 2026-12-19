import { useQueryClient } from "@tanstack/react-query";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { Spinner } from "@/components/ui/spinner";
import { ReconnectDialog } from "@/features/accounts/ReconnectDialog";
import { ActivityStrip } from "@/features/activity/ActivityDock";
import { useTrayMergeRequests } from "@/features/agent-progress/use-tray-merge-requests";
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";
import { useMacAppMenu } from "@/features/app-menu/useMacAppMenu";
import { AutomationHistoryDialogHost } from "@/features/automations/AutomationHistoryDialog";
import { AutomationResultDialog } from "@/features/automations/AutomationResultDialog";
import { ExploreScreen } from "@/features/explore/ExploreScreen";
import { HelpScreen } from "@/features/help/HelpScreen";
import { MyWorkScreen, WorkQueuesFlyout } from "@/features/mywork/MyWorkScreen";
import { useClipboardMergeRequest } from "@/features/mywork/useClipboardMergeRequest";
import {
  closeDocumentTab,
  SETTINGS_WORK_TAB_ID,
  useCloseActiveWorkTabShortcut,
  useWorkTabNavigation,
  VerticalWorkTitleBar,
  WorkDocumentBar,
  type WorkQueueFlyoutHost,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { RepoNotificationsDialogHost } from "@/features/notifications/RepoNotificationsDialog";
import { useRepoWindows } from "@/features/repo-windows/useRepoWindows";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { TabPanel } from "@/features/repository/TabPanel";
import { usePickAndOpenRepo } from "@/features/repository/useOpenRepoByPath";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import { useReviewWindows } from "@/features/review-windows/useReviewWindows";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { CommandPalette } from "@/features/shortcuts/CommandPalette";
import { ShortcutsDialog } from "@/features/shortcuts/ShortcutsDialog";
import { PreviewUpdateNotice } from "@/features/updates/PreviewUpdateNotice";
import { WhatsNew } from "@/features/updates/WhatsNew";
import { CloneRepoDialog } from "@/features/welcome/CloneRepoDialog";
import { CreateRepoDialog } from "@/features/welcome/CreateRepoDialog";
import { GitMissingScreen } from "@/features/welcome/GitMissingScreen";
import { useRepoDrop } from "@/features/welcome/useRepoDrop";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import { syncAnalytics, track } from "@/lib/analytics";
import { appDisplayName } from "@/lib/app-display-name";
import { useBackgroundPrSync } from "@/lib/automations/useBackgroundPrSync";
import { refreshRepoOnFocus, useGitInstalled } from "@/lib/git/queries";
import { useGitLabWorkBackground } from "@/lib/git/queries/gitlab-work";
import {
  useEffectiveBindings,
  useHotkeyAction,
  useHotkeysListener,
} from "@/lib/hotkeys/hotkeys";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { useNavHistoryActions } from "@/lib/hotkeys/nav-history-actions";
import { useSideButtonNavigation } from "@/lib/hotkeys/side-buttons";
import { useT } from "@/lib/i18n/runtime";
import "@/lib/last-checkout/subscribe";
import { ConnectWorkRepoDialog } from "@/features/mywork/ConnectWorkRepoDialog";
import { RepositorySourcePanel } from "@/features/pulls/definition/RepositorySourcePanel";
import type { MrListStatus, WorkQueueId } from "@/lib/git/types/gitlab-work";
import { MCP_WRITABLE_STORES } from "@/lib/mcp-writable-stores";
import {
  notificationsDraftOutOfSync,
  useNotificationsDraft,
  useRepoNotificationsDialog,
} from "@/lib/notifications/matrix";
import { useQuitGuard } from "@/lib/parked-writes";
import {
  useApplyTheme,
  useSaveSettings,
  useSettings,
} from "@/lib/settings/queries";
import { type RepoTab, useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedRepositorySource,
  focusedWorkDocument,
  repositoryDocumentId,
  workItemFromDocument,
} from "@/lib/stores/work-documents";
import { COLD_INSTANCE_ID, COLD_START } from "@/lib/test-mode";
import { nextTheme, THEME_LABELS } from "@/lib/theme";
import { toastError } from "@/lib/toast";
import { useLatestRef } from "@/lib/use-latest-ref";

// Stable, so the hidden-tab effect hands the store the same array each time.
const AGENT_HIDDEN: readonly RepoTab[] = ["agent"];
const NOTHING_HIDDEN: readonly RepoTab[] = [];

function App() {
  const t = useT();
  const view = useUiStore((s) => s.view);
  const focusedDocument = useUiStore(focusedWorkDocument);
  const focusedRepository = useUiStore(focusedRepositoryDocument);
  const focusedTab = focusedDocument ?? focusedRepository;
  const sourceDocument = useUiStore(focusedRepositorySource);
  const sourceTabId = sourceDocument
    ? repositoryDocumentId(sourceDocument)
    : null;
  const closeableTab =
    sourceTabId ?? (view === "settings" ? SETTINGS_WORK_TAB_ID : focusedTab);
  const layout = useWorkTabLayout();
  const [queueHost, setQueueHost] = useState<HTMLDivElement | null>(null);
  const [queueFlyoutHost, setQueueFlyoutHost] =
    useState<WorkQueueFlyoutHost | null>(null);
  const [queueStatus, setQueueStatus] = useState<MrListStatus>("open");
  function switchWorkTabLayout() {
    layout.cycleLayout();
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>(".work-layout-toggle")
        ?.focus({ preventScroll: true });
    });
  }

  const workTitle = useUiStore((state) => {
    if (state.view !== "repo") return null;
    const mr = state.workDocuments.documents.find(
      (doc) => documentId(doc) === focusedDocument,
    );
    return mr ? `!${mr.number} ${mr.title}` : state.repoName;
  });
  const documentConnection = useUiStore((s) => s.workDocumentConnection);
  const openSettings = useUiStore((s) => s.openSettings);
  const openMcpBrowse = useUiStore((s) => s.openMcpBrowse);
  const openHelp = useUiStore((s) => s.openHelp);
  const openExplore = useUiStore((s) => s.openExplore);
  const openMyWork = useUiStore((s) => s.openMyWork);
  const toggleActivity = useUiStore((s) => s.toggleActivity);
  const repoPath = useUiStore((s) => s.repoPath);
  const openRepoNotifications = useRepoNotificationsDialog((s) => s.open);
  const publishedNotificationsDraft = useNotificationsDraft((s) => s.signature);
  const clearNotificationsDraft = useNotificationsDraft((s) => s.clear);
  const gitInstalled = useGitInstalled();
  const queryClient = useQueryClient();
  const settings = useSettings();
  const saveSettings = useSaveSettings();
  const applyTheme = useApplyTheme();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pickAndOpen = usePickAndOpenRepo();
  const [cloneOpen, setCloneOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Screens with their own modals (e.g. Explore's clone dialog) register there.
  const screenModalOpen = useModalGateOpen();
  const dialogOpen = cloneOpen || createOpen || screenModalOpen;
  const { detach, dragActive, moving } = useReviewWindows();
  const repoWindows = useRepoWindows();
  const titleBar = isTauri() && /Mac/.test(navigator.platform);
  useCloseActiveWorkTabShortcut(
    closeableTab,
    !dialogOpen &&
      moving !== closeableTab &&
      repoWindows.moving !== closeableTab,
  );
  useClipboardMergeRequest(
    gitInstalled.isSuccess &&
      settings.data?.openClipboardMergeRequests === true,
    dialogOpen || shortcutsOpen || paletteOpen || documentConnection !== null,
    settings.data?.recentRepos,
  );

  // SettingsScreen publishes its notifications draft while it is up, and the
  // verdict is screen-scoped: App owns the screen's lifetime, so leaving
  // Settings retires it here.
  useEffect(() => {
    if (view !== "settings") clearNotificationsDraft();
  }, [view, clearNotificationsDraft]);
  const notificationsDraftHeld = notificationsDraftOutOfSync(
    publishedNotificationsDraft,
    settings.data?.notifications,
  );

  // The dialogs live above the view switch, so navigation doesn't unmount them
  // (e.g. the clone dialog's "Open Settings → Accounts") — close them when the
  // screen changes, or the new screen mounts behind a still-open modal.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view` is an intentional close trigger, not read directly
  useEffect(() => {
    setCloneOpen(false);
    setCreateOpen(false);
  }, [view]);

  // Show a one-time passive notice on first launch, letting users opt out.
  const noticeShown = useRef(false);
  // The notice lingers ~10s; read the LATEST settings at click/dismiss time (not
  // the value frozen when it was shown) so a setting changed in the meantime
  // isn't clobbered when we persist `seenAnalyticsNotice`.
  const settingsRef = useLatestRef(settings.data);
  useEffect(() => {
    if (
      !settings.data ||
      noticeShown.current ||
      settings.data.seenAnalyticsNotice ||
      COLD_START
    )
      return;
    noticeShown.current = true;
    const persist = (extra?: { analyticsEnabled: false }) => {
      const latest = settingsRef.current;
      if (latest)
        void saveSettings
          .mutateAsync({
            ...latest,
            ...extra,
            seenAnalyticsNotice: true,
          })
          .catch(toastError);
    };
    toast(`${appDisplayName} sends anonymous usage data`, {
      description:
        "No code, paths, or secrets — and no session recordings unless you opt in. Manage in Settings → General.",
      duration: 10000,
      action: {
        label: "Turn off",
        onClick: () => persist({ analyticsEnabled: false }),
      },
      onDismiss: () => persist(),
      onAutoClose: () => persist(),
    });
  }, [settings.data, saveSettings]);

  // Reconcile analytics (events) + replay (opt-in) when either setting changes
  // at runtime. main.tsx already initialized with the persisted values, so skip
  // the first run to avoid a double-init, then reconcile on later changes.
  const analyticsSynced = useRef(false);
  useEffect(() => {
    if (!settings.data) return;
    const { analyticsEnabled, recordReplay } = settings.data;
    if (!analyticsSynced.current) {
      analyticsSynced.current = true;
      return;
    }
    syncAnalytics(analyticsEnabled, recordReplay).catch(() => {
      // Best-effort — analytics failures never surface to the user.
    });
  }, [settings.data]);

  // Track screen changes.
  useEffect(() => {
    track({ name: "screen_viewed", properties: { screen: view } });
  }, [view]);

  // The backend owns the window-close behavior, so mirror the preference to it.
  const closeToTray = settings.data?.closeToTray;
  useEffect(() => {
    if (closeToTray === undefined) return;
    invoke("set_close_to_tray", { enabled: closeToTray }).catch(
      () => undefined,
    );
  }, [closeToTray]);
  // The backend owns the quit decision too, which needs to know about parked
  // writes.
  useQuitGuard();

  // Drop a repo folder anywhere on the window to open it.
  useRepoDrop();

  // Keep pr-sync (auto re-review) automations firing for recent repos that
  // AREN'T the one currently open — the active repo's own poller covers it, but
  // this catches pushes to repos you've switched away from. Always mounted (any
  // view, welcome included); no-op unless a recent repo carries a pr-sync rule.
  useBackgroundPrSync();
  // Keep the home lists warm while an MR, repository or settings screen is open.
  // Activity-hidden panels disconnect effects, so the loader belongs here.
  useGitLabWorkBackground(
    gitInstalled.isSuccess,
    settings.data?.myWorkTeamLabels ?? [],
    settings.data?.myWorkWatchedMergeRequests ?? [],
  );

  useTrayMergeRequests(
    gitInstalled.isSuccess && settings.isSuccess,
    settings.data?.myWorkTeamLabels ?? [],
  );

  // The app-wide hotkey dispatcher plus the always-available actions.
  useHotkeysListener();
  const workTabBindings = useEffectiveBindings();
  useNavHistoryActions(dialogOpen);
  useSideButtonNavigation();
  // The same read as RepositoryView's gate on the Agent panel; empty while
  // settings load, when that panel renders too.
  const hideAi = settings.data?.hideAi;
  useTrayWorktreeNavigation(settings.isSuccess && !hideAi);
  useEffect(() => {
    useUiStore
      .getState()
      .setNavHiddenTabs(hideAi ? AGENT_HIDDEN : NOTHING_HIDDEN);
  }, [hideAi]);
  // The macOS menu bar routes into the same action dispatch; inert elsewhere.
  useMacAppMenu();
  // Settings… is exposed in the macOS menu bar, which stays clickable on the
  // git-missing screen — without the gate it would flip the view to a Settings
  // screen that never renders, surfacing only after Retry.
  useHotkeyAction(
    "open-settings",
    openSettings,
    gitInstalled.isSuccess && !dialogOpen,
  );
  // App owns the three repo actions outright: they must work on every screen
  // (Settings/Help/Explore mount neither the welcome list nor the repo
  // switcher), and duplicate registrations would shadow by mount order.
  // Disabled until git resolves — the dialogs render below the early returns,
  // so a click before then would stash a stale `open` that pops later. Any open
  // dialog suppresses all four: the native menu bar sits outside the webview's
  // modal overlay, so a menu click there would stack a second.
  useHotkeyAction(
    "add-local-repository",
    pickAndOpen,
    gitInstalled.isSuccess && !dialogOpen,
  );
  useHotkeyAction(
    "clone-repository",
    () => setCloneOpen(true),
    gitInstalled.isSuccess && !dialogOpen,
  );
  useHotkeyAction(
    "new-repository",
    () => setCreateOpen(true),
    gitInstalled.isSuccess && !dialogOpen,
  );
  // Palette-only deep link; hidden alongside the panel when AI features are off.
  useHotkeyAction(
    "open-mcp-servers-settings",
    () => openSettings("mcp-servers"),
    !settings.data?.hideAi,
  );
  useHotkeyAction("browse-mcp-registry", openMcpBrowse, !settings.data?.hideAi);
  useHotkeyAction(
    "open-notifications-settings",
    () => openSettings("notifications"),
    gitInstalled.isSuccess && !dialogOpen,
  );
  // The palette closes before it dispatches, so both the repo and the settings
  // draft are re-read at fire time rather than captured — the dialog's
  // mint-on-match baseline is the SAVED matrix, so it must not open over a
  // settings form still holding notification edits.
  useHotkeyAction(
    "open-repo-notification-settings",
    () => {
      const path = useUiStore.getState().repoPath;
      if (!path) return;
      if (
        notificationsDraftOutOfSync(
          useNotificationsDraft.getState().signature,
          settings.data?.notifications,
        )
      )
        return;
      openRepoNotifications(path);
    },
    Boolean(repoPath) && !notificationsDraftHeld && !dialogOpen,
  );
  useHotkeyAction("show-help", openHelp);
  useHotkeyAction("open-explore", openExplore);
  useHotkeyAction("open-my-work", openMyWork);
  const openWorkCategory = (category: WorkQueueId) => {
    useUiStore.getState().setWorkCategory(category);
    openMyWork();
  };
  useHotkeyAction(
    "show-repositories",
    () => useUiStore.getState().openRepositories(),
    !dialogOpen &&
      (view === "mywork" || view === "settings" || focusedDocument !== null),
  );
  useHotkeyAction("work-mine", () => openWorkCategory("mine"), !dialogOpen);
  useHotkeyAction("work-team", () => openWorkCategory("team"), !dialogOpen);
  useHotkeyAction(
    "work-mentioned",
    () => openWorkCategory("mentioned"),
    !dialogOpen,
  );
  useHotkeyAction("work-todos", () => openWorkCategory("todos"), !dialogOpen);
  useHotkeyAction("work-issues", () => openWorkCategory("issues"), !dialogOpen);
  useHotkeyAction(
    "open-repositories",
    () => useUiStore.getState().openRepositories(),
    !dialogOpen,
  );
  const workTabsVisible =
    view === "mywork" ||
    view === "welcome" ||
    view === "repo" ||
    view === "settings";
  useWorkTabNavigation(workTabsVisible && !dialogOpen, layout.vertical);
  useHotkeyAction(
    "work-close-document",
    () => {
      if (closeableTab) void closeDocumentTab(closeableTab);
    },
    closeableTab !== null && !dialogOpen,
  );
  useHotkeyAction("toggle-notifications", toggleActivity);
  useHotkeyAction("show-shortcuts", () => setShortcutsOpen(true));
  useHotkeyAction("command-palette", () => setPaletteOpen(true));
  useHotkeyAction("cycle-theme", () => {
    const current = settingsRef.current;
    if (!current) return;
    // Step System → light palettes → dark palettes. Shares useApplyTheme with the
    // Appearance picker so both paths apply optimistically + persist identically.
    const next = nextTheme(current.theme);
    applyTheme(current, next);
    toast.success(`Theme: ${THEME_LABELS[next]}`);
  });

  // The webview stays "visible" when the window loses focus, so TanStack's
  // own focus refetch never fires in Tauri; bridge the native focus event. The
  // helper refetches only active repo queries that are stale or errored.
  useEffect(() => {
    const unlisten = getCurrentWindow().onFocusChanged(
      ({ payload: focused }) => {
        if (focused) {
          void queryClient.invalidateQueries({
            queryKey: ["gitlab-work-accounts"],
          });
          refreshRepoOnFocus(queryClient);
          // The MCP server (with --allow-write) can mutate these store files on
          // disk while we're unfocused; reload each from disk BEFORE invalidating
          // so the refetch sees the external writes. Each store is independent.
          for (const { reload, queryKey } of MCP_WRITABLE_STORES) {
            reload()
              .then(() => queryClient.invalidateQueries({ queryKey }))
              .catch(() => {
                // Best-effort: a failed reload just leaves the last known state.
              });
          }
        }
      },
    );
    return () => {
      unlisten.then((f) => f());
    };
  }, [queryClient]);

  if (gitInstalled.isPending) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (gitInstalled.isError) {
    return <GitMissingScreen onRetry={() => gitInstalled.refetch()} />;
  }

  return (
    <PreviewUpdateNotice
      enabled={
        import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1" ||
        import.meta.env.VITE_GITDESKTOP_PREVIEW_UPDATES === "1"
      }
      forkStable={import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1"}
    >
      {/* The window chrome is outside the page's scrollable panels. Clip the
          page frame without making it a scroll container that focus can shift. */}
      <div className="fixed inset-0 flex min-w-0 flex-col overflow-clip">
        {layout.vertical && (
          <VerticalWorkTitleBar
            native={titleBar}
            collapsed={layout.railCollapsed}
            title={
              workTitle ??
              (view === "settings" ? t("Settings") : appDisplayName)
            }
            bindings={workTabBindings}
            onSwitchLayout={switchWorkTabLayout}
            dockDragActive={dragActive}
          />
        )}
        <div className={layout.vertical ? "flex min-h-0 flex-1" : "contents"}>
          {(workTabsVisible || titleBar || layout.vertical) && (
            <WorkDocumentBar
              bindings={workTabBindings}
              titleBar={titleBar && !layout.vertical}
              onDetachMr={
                dialogOpen || shortcutsOpen || paletteOpen ? undefined : detach
              }
              onDetachRepo={
                dialogOpen || shortcutsOpen || paletteOpen
                  ? undefined
                  : repoWindows.detach
              }
              dockDragActive={dragActive}
              onSwitchLayout={switchWorkTabLayout}
              vertical={layout.vertical}
              collapsed={layout.railCollapsed}
              railWidth={layout.railWidth}
              onResizeRail={layout.setRailWidth}
              onQueueFlyoutHost={setQueueFlyoutHost}
              showWorkQueues={layout.vertical && view === "mywork"}
              queuesCollapsed={layout.queuesCollapsed}
              onToggleQueues={layout.toggleQueues}
              onQueueHost={setQueueHost}
            />
          )}
          {/* Keep page-local paint layers below the sidebar flyouts. */}
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-clip${layout.vertical ? " isolate" : ""}`}
          >
            {sourceDocument?.sourceSnapshot && sourceTabId && (
              <RepositorySourcePanel
                key={`${sourceTabId}:${sourceDocument.sourceSnapshot.line}`}
                repoPath={sourceDocument.repoPath}
                snapshot={sourceDocument.sourceSnapshot}
                tabId={sourceTabId}
              />
            )}
            <TabPanel active={!sourceTabId}>
              {view === "welcome" && (
                <div
                  id="work-repositories-panel"
                  role="tabpanel"
                  aria-labelledby="work-tab-repositories"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <WelcomeScreen />
                </div>
              )}
              {/* Repository-scoped commands are still available in a Review tab.
                The independent Review panels own the visible UI. */}
              {view === "repo" && focusedDocument !== null && (
                <RepositoryView detailOnly actionsOnly />
              )}
              <ReviewDocumentPanels focused={focusedDocument} moving={moving} />
              {view === "repo" && focusedDocument === null && (
                <div
                  id={
                    focusedRepository
                      ? "work-repository-panel"
                      : "work-repositories-panel"
                  }
                  role="tabpanel"
                  aria-labelledby={
                    focusedTab
                      ? `work-tab-${encodeURIComponent(focusedTab)}`
                      : "work-tab-repositories"
                  }
                  className="flex min-h-0 flex-1 flex-col"
                  inert={
                    repoWindows.moving !== null &&
                    repoWindows.moving === focusedTab
                  }
                >
                  <RepositoryView key={focusedTab ?? "repository"} />
                </div>
              )}
              {view === "settings" && (
                <div
                  id="work-settings-panel"
                  role="tabpanel"
                  aria-labelledby="work-tab-settings"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <SettingsScreen />
                </div>
              )}
              {view === "help" && <HelpScreen />}
              {view === "explore" && <ExploreScreen />}
              <TabPanel active={view === "mywork"}>
                <div
                  id="work-home-panel"
                  role="tabpanel"
                  aria-labelledby="work-tab-home"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <MyWorkScreen
                    active={view === "mywork"}
                    verticalTabs={layout.vertical}
                    queueHost={queueHost}
                    mrStatus={queueStatus}
                    onMrStatusChange={setQueueStatus}
                    queuePicker={layout.railCollapsed || layout.queuesCollapsed}
                  />
                </div>
              </TabPanel>
            </TabPanel>
          </div>
        </div>
        {/* A thin activity strip for the headerless screens (the repo view uses
            its in-header dock instead); only present while a review runs. */}
        <ActivityStrip />
        {layout.vertical && layout.railCollapsed && queueFlyoutHost && (
          <WorkQueuesFlyout
            host={queueFlyoutHost}
            status={queueStatus}
            onSelect={openWorkCategory}
          />
        )}
      </div>
      <AutomationResultDialog />
      <AutomationHistoryDialogHost />
      <RepoNotificationsDialogHost />
      <CloneRepoDialog open={cloneOpen} onOpenChange={setCloneOpen} />
      <CreateRepoDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ConfirmDialogHost />
      {documentConnection && (
        <ConnectWorkRepoDialog
          item={workItemFromDocument(documentConnection.document)}
          onClose={() => useUiStore.getState().clearWorkDocumentConnection()}
          onConnected={async (repo, stillValid) => {
            if (!stillValid()) return;
            const doc = {
              ...documentConnection.document,
              repoPath: repo.path,
              repoName: repo.name,
            };
            useUiStore.getState().clearWorkDocumentConnection();
            useUiStore.getState().openPr({
              kind: "remote",
              ref: String(doc.number),
              repoPath: doc.repoPath,
              repoName: doc.repoName,
              section: doc.section ?? null,
              document: doc,
              closeDocumentId: documentConnection.closeDocumentId,
            });
          }}
        />
      )}
      <ReconnectDialog />
      <WhatsNew />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      {COLD_START && (
        <div className="pointer-events-none fixed right-2 bottom-2 z-50 flex items-center gap-1.5 border border-warning/40 bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning">
          <span className="size-1.5 rounded-full bg-warning" />
          Cold-start test mode
          {COLD_INSTANCE_ID ? ` · ${COLD_INSTANCE_ID}` : ""}
        </div>
      )}
    </PreviewUpdateNotice>
  );
}

export default App;
