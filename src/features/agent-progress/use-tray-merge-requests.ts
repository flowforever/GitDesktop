import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent, useState } from "react";
import { followWorkspaceMrLink } from "@/features/pulls/review-mr-links";
import {
  useGitLabWorkAccounts,
  useGitLabWorkHosts,
} from "@/lib/git/queries/gitlab-work";
import type { MyWorkPage } from "@/lib/git/types/forge-repos";
import { isMac, isWindows } from "@/lib/hotkeys/binding";
import { invoke } from "@/lib/tauri/invoke";
import {
  TRAY_MR_RANGE_DAYS,
  type TrayMrRangeDays,
  trayNewMergeRequests,
} from "./tray-new-merge-requests";

const KEY = "giteverything.tray-mr-range";
const POLL_MS = 5 * 60_000;
const enabledPlatform = () => isTauri() && (isMac || isWindows);

function daysFrom(value: unknown): TrayMrRangeDays | undefined {
  return TRAY_MR_RANGE_DAYS.find((days) => value === days);
}

function initialRange() {
  try {
    return daysFrom(Number(localStorage.getItem(KEY))) ?? 1;
  } catch {
    return 1;
  }
}

export function useTrayMergeRequests(
  ready: boolean,
  labels: readonly string[],
) {
  const client = useQueryClient();
  const [days, setDays] = useState(initialRange);
  const enabled = enabledPlatform() && ready;
  const hosts = useGitLabWorkHosts(enabled);
  // Observe the existing app-wide account watcher. A different login must
  // never inherit the previous account's MR titles in its tray.
  const accounts = useGitLabWorkAccounts(false);
  const activeHosts = new Set(hosts.data ?? []);
  const hostKey = (accounts.data ?? [])
    .filter(({ host, login }) => activeHosts.has(host) && Boolean(login))
    .sort((a, b) => a.host.localeCompare(b.host));
  const connected = enabled && hostKey.length > 0;
  const sortedLabels = [...labels].sort();

  const mine = useQuery({
    queryKey: ["tray-merge-requests", "mine", days, hostKey],
    queryFn: () =>
      invoke<MyWorkPage>("gitlab_work_recent_for_tray", {
        section: "mine",
        labels: [],
        days,
      }),
    enabled: connected,
    staleTime: POLL_MS,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });

  const team = useQuery({
    queryKey: ["tray-merge-requests", "team", days, hostKey, sortedLabels],
    queryFn: () =>
      invoke<MyWorkPage>("gitlab_work_recent_for_tray", {
        section: "team",
        labels: sortedLabels,
        days,
      }),
    enabled: connected && sortedLabels.length > 0,
    staleTime: POLL_MS,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });

  useEffect(() => {
    if (!enabledPlatform()) return;
    const groups = trayNewMergeRequests(
      connected && !mine.isError ? (mine.data?.items ?? []) : [],
      connected && labels.length && !team.isError
        ? (team.data?.items ?? [])
        : [],
      Date.now(),
      days,
    );
    void invoke("tray_set_merge_requests", { days, groups }).catch(
      () => undefined,
    );
  }, [
    connected,
    days,
    labels.length,
    mine.data,
    mine.isError,
    team.data,
    team.isError,
  ]);

  const onOpen = useEffectEvent((url: unknown, mounted: () => boolean) => {
    if (connected && typeof url === "string") {
      followWorkspaceMrLink(url, { queryClient: client, mounted });
    }
  });

  useEffect(() => {
    if (!enabledPlatform()) return;
    let live = true;
    const openings = listen<unknown>(
      "tray-open-merge-request",
      ({ payload }) => {
        if (live) onOpen(payload, () => live);
      },
    ).catch(() => () => undefined);
    const selections = listen<unknown>("tray-mr-range", ({ payload }) => {
      const days = daysFrom(payload);
      if (!live || days === undefined) return;
      setDays(days);
      try {
        localStorage.setItem(KEY, String(days));
      } catch {
        // The new range still applies to this run.
      }
    }).catch(() => () => undefined);
    return () => {
      live = false;
      void openings.then((off) => off());
      void selections.then((off) => off());
    };
  }, []);
}
