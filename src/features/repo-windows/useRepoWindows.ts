import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePlanStore } from "@/features/plan/store";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { useResearchStore } from "@/features/research/store";
import { useSessionsStore } from "@/features/sessions/store";
import { validateRepo } from "@/lib/git/api/repo";
import { hasParkedWrites } from "@/lib/parked-writes";
import { queryClient } from "@/lib/query-client";
import { isRepoTab, useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import { finishRepoWindow, prepareDetachedRepo } from "./bridge";
import {
  forgetRepoWindow,
  interceptRepoWindowOpen,
  isKnownRepoWindow,
  type RepoWindowNavigation,
  rememberRepoWindow,
  repoWindowMatches,
} from "./ownership";
import {
  captureRepoWindow,
  landRepoWindow,
  type RepoWindowSnapshot,
} from "./snapshot";

export function repoWindowWritesInProgress(id: string) {
  const same = (repoPath: string) => repositoryDocumentId({ repoPath }) === id;
  const sessions = useSessionsStore.getState();
  const chat = useMrChatStore.getState();
  return (
    queryClient.isMutating() > 0 ||
    hasParkedWrites() ||
    sessions.creating ||
    sessions.sessions.some(
      (entry) =>
        (same(entry.repoPath) || same(entry.worktreePath)) &&
        (entry.running || entry.id === sessions.busyId),
    ) ||
    chat.sessions.some(
      (entry) =>
        same(entry.repoPath) &&
        (entry.running || entry.cancelling || chat.queued[entry.id]),
    ) ||
    usePlanStore
      .getState()
      .runs.some((run) => same(run.repoPath) && run.generating) ||
    useResearchStore
      .getState()
      .runs.some(
        (run) => same(run.repoPath) && (run.generating || run.distilling),
      )
  );
}

export async function validateRepoSnapshot(snapshot: RepoWindowSnapshot) {
  const info = await validateRepo(snapshot.document.repoPath);
  if (
    repositoryDocumentId({ repoPath: info.root }) !==
    repositoryDocumentId(snapshot.document)
  ) {
    throw new Error("The original checkout is no longer available.");
  }
  return info;
}

function commitTransition(
  run: (live: () => boolean, done: () => void) => void,
) {
  return new Promise<boolean>((resolve, reject) => {
    let live = true;
    const done = (applied: boolean) => {
      live = false;
      clearTimeout(timer);
      resolve(applied);
    };
    const timer = setTimeout(() => done(false), 1500);
    try {
      run(
        () => live,
        () => done(true),
      );
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

export function useRepoWindows() {
  const [ready, setReady] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    let initialized = false;
    const destroyedBeforeManifest = new Set<string>();
    const queuedReturns = new Set<string>();
    const destroyed = listen<string>("repo-window-destroyed", ({ payload }) => {
      if (!initialized) destroyedBeforeManifest.add(payload);
      queuedReturns.delete(payload);
      forgetRepoWindow(payload);
    });
    const returns = new Set<string>();
    const returnRepo = async (label: string) => {
      if (!live || returns.has(label)) return;
      returns.add(label);
      let landed = false;
      try {
        const snapshot = await invoke<RepoWindowSnapshot>(
          "repo_window_read_return",
          { label },
        );
        const id = repositoryDocumentId(snapshot.document);
        if (!repoWindowMatches(id, label))
          throw new Error("The repository window no longer owns this tab.");
        const info = await validateRepoSnapshot(snapshot);
        landed = await commitTransition((valid, onApplied) =>
          landRepoWindow(snapshot, info, {
            stillValid: () => live && valid() && repoWindowMatches(id, label),
            onApplied,
          }),
        );
        if (!landed)
          throw new Error("The repository stayed in its own window.");
        // The main view owns the checkout now. Cleanup failure must not
        // route another open back to the hidden, inert previous owner.
        forgetRepoWindow(label);
        await finishRepoWindow(label, true).catch(() =>
          finishRepoWindow(label, true),
        );
      } catch (error) {
        if (!landed)
          await finishRepoWindow(label, false).catch(() => undefined);
        toastError(error);
      } finally {
        returns.delete(label);
      }
    };
    const returning = listen<string>("repo-window-returned", ({ payload }) => {
      if (initialized) void returnRepo(payload);
      else queuedReturns.add(payload);
    });
    const navigating = listen<{
      source: string;
      request: RepoWindowNavigation;
    }>(
      "repo-window-main-navigation",
      async ({ payload: { source, request } }) => {
        if (!live || !isKnownRepoWindow(source)) return;
        try {
          const ui = useUiStore.getState();
          if (request.kind === "settings") ui.openSettings(request.target);
          if (request.kind === "help") ui.openHelp();
          if (request.kind === "repositories") ui.openRepositories();
          if (request.kind === "checkout" || request.kind === "review") {
            const epoch = useUiStore.getState().interactionEpoch;
            const info = await validateRepo(request.path);
            if (
              !live ||
              !isKnownRepoWindow(source) ||
              useUiStore.getState().interactionEpoch !== epoch ||
              repositoryDocumentId({ repoPath: info.root }) !==
                repositoryDocumentId({ repoPath: request.path })
            )
              return;
            if (request.kind === "checkout") {
              ui.openRepo(info, {
                tab: isRepoTab(request.tab) ? request.tab : undefined,
              });
            } else if (
              Number.isSafeInteger(request.number) &&
              request.number > 0
            ) {
              await ui.openRepoReview({
                kind: "remote",
                repoPath: info.root,
                repoName: info.name,
                ref: String(request.number),
                section: request.section,
                expectGitLab: true,
              });
            }
          }
        } catch (error) {
          toastError(error);
        }
      },
    );
    void Promise.all([destroyed, returning, navigating])
      .then(async () => {
        const entries = await invoke<
          Array<{ id: string; label: string; returning: boolean }>
        >("repo_window_manifest");
        if (!live) return;
        for (const entry of entries) {
          if (destroyedBeforeManifest.has(entry.label)) continue;
          rememberRepoWindow(entry.id, entry.label);
          if (entry.returning) queuedReturns.add(entry.label);
        }
        initialized = true;
        for (const label of queuedReturns) void returnRepo(label);
        queuedReturns.clear();
        setReady(true);
      })
      .catch(toastError);
    return () => {
      live = false;
      void destroyed.then((off) => off()).catch(() => undefined);
      void returning.then((off) => off()).catch(() => undefined);
      void navigating.then((off) => off()).catch(() => undefined);
    };
  }, []);

  async function detach(id: string) {
    if (!ready || busy.current || interceptRepoWindowOpen(id)) return;
    const snapshot = captureRepoWindow(id);
    if (!snapshot) return;
    busy.current = true;
    flushSync(() => setMoving(id));
    let removed = false;
    let label: string | undefined;
    let info: Awaited<ReturnType<typeof validateRepoSnapshot>> | undefined;
    try {
      if (repoWindowWritesInProgress(id))
        throw new Error(
          "Finish the pending repository action before moving the tab.",
        );
      info = await validateRepoSnapshot(snapshot);
      label = await prepareDetachedRepo(snapshot);
      // Recheck after the WebView boots: a change during preparation should
      // leave the source intact instead of moving an outdated draft.
      const same = () =>
        !repoWindowWritesInProgress(id) &&
        JSON.stringify(captureRepoWindow(id)) === JSON.stringify(snapshot);
      if (!same())
        throw new Error(
          "The repository changed while opening the window; try again.",
        );
      rememberRepoWindow(id, label);
      removed = await commitTransition((valid, onApplied) =>
        useUiStore.getState().openMyWork({
          kind: "repository",
          id,
          stillValid: () => valid() && same(),
          onApplied,
        }),
      );
      if (!removed)
        throw new Error("The repository tab stayed in the main window.");
      await invoke("repo_window_activate", { label });
    } catch (error) {
      if (label) {
        forgetRepoWindow(label);
        await finishRepoWindow(label, false).catch(() => undefined);
      }
      if (removed && info) landRepoWindow(snapshot, info);
      toastError(error);
    } finally {
      busy.current = false;
      setMoving(null);
    }
  }

  return { detach: ready ? detach : undefined, moving };
}
