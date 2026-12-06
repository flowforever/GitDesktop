import { useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import {
  gitlabClipboardMergeRequestUrl,
  gitlabResolveMergeRequest,
} from "@/lib/git/api/gitlab-work";
import { applyRepoLens } from "@/lib/repo-lens/queries";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, focusedWorkDocument } from "@/lib/stores/work-documents";
import { useLatestRef } from "@/lib/use-latest-ref";
import { clipboardMrActivation } from "./clipboard-mr-activation";
import { matchLocalRepos } from "./mywork-utils";
import {
  proveWorkRepoCheckout,
  reviewRepoCandidates,
} from "./work-repo-checkout";

export function useClipboardMergeRequest(
  enabled: boolean,
  blocked: boolean,
  recents: RecentRepo[] | undefined,
) {
  const context = useLatestRef({ blocked, recents });
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const window = getCurrentWindow();
    const checks = clipboardMrActivation({
      read: gitlabClipboardMergeRequestUrl,
      guard: () => {
        const epoch = useUiStore.getState().interactionEpoch;
        return () =>
          !context.current.blocked &&
          useUiStore.getState().interactionEpoch === epoch;
      },
      open: async (url, stillCurrent, stillFocused) => {
        const { item } = await gitlabResolveMergeRequest(url);
        if (
          !stillCurrent() ||
          item.provider !== "gitlab" ||
          !item.isPullRequest
        )
          return;
        const id = documentId({
          host: item.host,
          repoFullName: item.repoFullName,
          number: item.number,
        });
        const state = useUiStore.getState();
        if (
          state.workDocuments.documents.some((doc) => documentId(doc) === id)
        ) {
          if (focusedWorkDocument(state) !== id)
            await state.activateWorkDocument(id);
          return;
        }

        const recents = context.current.recents ?? [];
        const candidates = reviewRepoCandidates(
          item,
          recents,
          matchLocalRepos(item, recents),
        );
        const target = {
          host: item.host,
          repoFullName: item.repoFullName,
          number: item.number,
          title: item.title,
          url: item.url,
        };
        for (const candidate of candidates) {
          if (!stillCurrent()) return;
          const checkout = await proveWorkRepoCheckout(
            item,
            candidate.path,
            stillCurrent,
          );
          if (!checkout || !stillCurrent()) continue;
          useUiStore.getState().openPr({
            kind: "remote",
            document: {
              ...target,
              repoPath: checkout.root,
              repoName: checkout.name,
            },
            repoPath: checkout.root,
            repoName: checkout.name,
            ref: String(item.number),
            section: null,
            beforeSelect: () =>
              applyRepoLens(queryClient, checkout.root, "origin", {
                clearSelections: true,
                persist: false,
              }),
            stillValid: (epoch) =>
              stillFocused() &&
              !context.current.blocked &&
              useUiStore.getState().interactionEpoch === epoch,
          });
          return;
        }
        // Bring up the existing explicit connection dialog. Do not clone or
        // alter a checkout, app watch list, or browser as a side effect.
        if (stillCurrent())
          await useUiStore.getState().activateWorkDocument({
            ...target,
            repoPath: "",
            repoName: item.repoName,
          });
      },
    });

    let sawFocusEvent = false;
    const subscription = window.onFocusChanged(({ payload }) => {
      sawFocusEvent = true;
      checks.focus(payload);
    });
    void subscription
      .then(() => window.isFocused())
      .then((focused) => {
        if (!sawFocusEvent) checks.focus(focused);
      })
      .catch(() => undefined);
    return () => {
      checks.dispose();
      void subscription.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [enabled, queryClient]);
}
