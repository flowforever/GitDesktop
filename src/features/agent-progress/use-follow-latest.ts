import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AgentFileEvent, followableFiles } from "./activity";

const HIGHLIGHT_MS = 2500;
const MAX_EVENT_AGE_MS = 2 * 60 * 60 * 1000;

export type AgentFollowHighlight = {
  repoPath: string;
  path: string;
  timestamp: number;
  staged: boolean;
};

type FollowSession = {
  repoPath: string;
  active: boolean;
  enabled: boolean;
  since: number;
  interrupted: ReadonlySet<string>;
};

const batchKey = (event: AgentFileEvent) =>
  JSON.stringify([event.provider, event.sessionId, event.toolUseId]);

export function useFollowLatest({
  repoPath,
  active,
  events,
  changed,
  confirmedAt,
  blocked,
  openDiff,
}: {
  repoPath: string;
  active: boolean;
  events: readonly AgentFileEvent[];
  changed: ReadonlySet<string>;
  confirmedAt: number;
  blocked: boolean;
  openDiff: (path: string) => boolean;
}) {
  const [session, setSession] = useState<FollowSession>();
  const [highlight, setHighlight] = useState<{
    repoPath: string;
    path: string;
    timestamp: number;
  }>();
  const cursor = useRef({ after: 0, seen: new Map<string, number>() });

  useLayoutEffect(() => {
    // A newly visible checkout starts from live events, not the stored inbox.
    const since = Date.now();
    cursor.current = { after: since, seen: new Map() };
    setHighlight(undefined);
    setSession((current) => ({
      repoPath,
      active,
      since,
      enabled: current?.repoPath === repoPath ? current.enabled : true,
      interrupted:
        current?.repoPath === repoPath ? current.interrupted : new Set(),
    }));
  }, [active, repoPath]);

  const following =
    active &&
    session?.active === true &&
    session.repoPath === repoPath &&
    session.enabled;

  function setFollowing(enabled: boolean) {
    const since = Date.now();
    cursor.current = { after: since, seen: new Map() };
    setHighlight(undefined);
    setSession({ repoPath, active, since, enabled, interrupted: new Set() });
  }
  const pause = useEffectEvent(() => {
    const since = Date.now();
    cursor.current = { after: since, seen: new Map() };
    setHighlight(undefined);
    const interrupted = new Set(events.map(batchKey));
    // Browsing drops the current batch, including an already observed in-flight
    // edit that reports completion later. It does not turn the switch off.
    setSession((current) =>
      current?.repoPath === repoPath
        ? { ...current, since, interrupted }
        : current,
    );
  });

  useEffect(() => {
    if (!following) return;
    const stop = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-agent-follow-control]")
      ) {
        return;
      }
      pause();
    };
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("wheel", stop, { capture: true, passive: true });
    window.addEventListener("keydown", stop, true);
    return () => {
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("wheel", stop, true);
      window.removeEventListener("keydown", stop, true);
    };
  }, [following]);

  const candidates = useMemo(
    () =>
      following && !blocked
        ? followableFiles(
            events.filter((event) => !session.interrupted.has(batchKey(event))),
            changed,
            session.since,
            confirmedAt,
          )
        : [],
    [following, blocked, events, changed, session, confirmedAt],
  );
  const open = useEffectEvent(openDiff);
  useEffect(() => {
    // Give each successfully opened diff a reading interval. Recompute the
    // queue from fresh Git evidence so a reverted file is never opened later.
    if (highlight || !candidates.length) return;
    const { after, seen } = cursor.current;
    const expired = Date.now() - MAX_EVENT_AGE_MS;
    for (const [path, timestamp] of seen) {
      if (timestamp < expired) seen.delete(path);
    }
    for (const { path, timestamp } of candidates) {
      if (timestamp <= Math.max(after, seen.get(path) ?? 0)) continue;
      seen.set(path, timestamp);
      if (open(path)) {
        setHighlight({ repoPath, path, timestamp });
        break;
      }
    }
  }, [candidates, highlight, repoPath]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(
      () => setHighlight(undefined),
      HIGHLIGHT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [highlight]);

  return {
    following,
    setFollowing,
    highlight:
      following && highlight?.repoPath === repoPath ? highlight : undefined,
  };
}
