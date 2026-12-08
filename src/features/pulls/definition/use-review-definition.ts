import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import type { FileBytes } from "@/lib/git/api";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  prSnapshotComparisonOptions,
  prSnapshotFileOptions,
  prSnapshotFilesOptions,
} from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { useUiStore } from "@/lib/stores/ui";
import type { ReviewDefinitionPosition } from "./review-definition-position";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
  type ReviewDefinitionTarget,
} from "./review-definition-types";

export type DefinitionScope = {
  repoPath: string;
  number: number;
  headSha: string;
  lens: RemoteLens;
  path: string | null;
  enabled: boolean;
  comparisonSupported: boolean;
};

export type ReviewDefinitionPreview = {
  side: "old" | "new";
  sha: string;
  targets: (ReviewDefinitionTarget & { text: string })[];
};

const FILE_BYTES = 192_000;
const TOTAL_CHARS = 1_500_000;
const MAX_FILES = 48;
const MAX_ROUNDS = 10;

function decode(data: FileBytes | null) {
  if (
    !data?.base64 ||
    data.tooLarge ||
    (data.size !== null && data.size > FILE_BYTES) ||
    data.base64.length > Math.ceil(FILE_BYTES / 3) * 4
  )
    return data?.size === 0 ? "" : null;
  try {
    const bytes = Uint8Array.from(atob(data.base64), (char) =>
      char.charCodeAt(0),
    );
    if (bytes.includes(0)) return null;
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function resolveInWorker(
  worker: Worker,
  input: ReviewDefinitionInput,
  signal: AbortSignal,
): Promise<ReviewDefinitionResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const clear = () => {
      worker.onmessage = null;
      worker.onerror = null;
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      clear();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      clear();
      if (data.error)
        reject(new Error("Language service did not resolve the file."));
      else resolve(data.result);
    };
    worker.onerror = () => {
      clear();
      reject(new Error("Language service could not start."));
    };
    worker.postMessage(input);
  });
}

export function useReviewDefinition(scope: DefinitionScope) {
  const client = useQueryClient();
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    key: string;
    preview: ReviewDefinitionPreview;
  } | null>(null);
  const [working, setWorking] = useState(false);
  const key = JSON.stringify([
    scope.repoPath,
    scope.number,
    scope.lens,
    scope.headSha,
    scope.path,
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: abort pending lookups on a review snapshot or availability change.
  useEffect(() => {
    const clear = () => active.current?.abort();
    const unsubscribe = useUiStore.subscribe((state, previous) => {
      if (state.interactionEpoch !== previous.interactionEpoch) clear();
    });
    return () => {
      unsubscribe();
      clear();
    };
  }, [key, scope.enabled]);

  async function open(position: ReviewDefinitionPosition) {
    if (
      !scope.enabled ||
      lineComposerOpen() ||
      !DEFINITION_FILE_RE.test(position.path)
    )
      return;
    if (
      position.shownPath !== scope.path ||
      position.paintedHead !== scope.headSha
    )
      return;
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    const timeout = setTimeout(() => task.abort("timeout"), 9000);
    const epoch = useUiStore.getState().interactionEpoch;
    const current = () =>
      !task.signal.aborted &&
      useUiStore.getState().interactionEpoch === epoch &&
      !lineComposerOpen();
    setWorking(true);
    let worker: Worker | undefined;
    try {
      let sha = scope.headSha;
      let path = position.path;
      if (position.side === "old") {
        if (!scope.comparisonSupported) {
          toast.info("The old-side snapshot is unavailable for this review.");
          return;
        }
        const pair = await client.fetchQuery(
          prSnapshotComparisonOptions(
            scope.repoPath,
            scope.number,
            sha,
            position.shownPath,
            scope.lens,
          ),
        );
        if (!current()) return;
        if (
          pair.headSha !== sha ||
          !FULL_OID_RE.test(pair.baseSha) ||
          (position.paintedBefore && position.paintedBefore !== pair.baseSha) ||
          pair.oldPath !== path
        ) {
          toast.info("Could not verify the old-side source for this line.");
          return;
        }
        sha = pair.baseSha;
        path = pair.oldPath;
      }
      const listing = await client.fetchQuery(
        prSnapshotFilesOptions(scope.repoPath, scope.number, sha, scope.lens),
      );
      if (!current()) return;
      const paths = listing
        .filter((entry) => !entry.undecodable)
        .map((entry) => entry.path);
      if (!paths.includes(path)) {
        toast.info("This file was not found in the selected MR revision.");
        return;
      }
      const known = new Set(paths);
      const files: Record<string, string | null> = Object.create(null);
      let chars = 0;
      let readCount = 0;
      async function read(names: readonly string[]) {
        const take = names.filter(
          (name) => known.has(name) && !Object.hasOwn(files, name),
        );
        if (take.length === 0 || readCount + take.length > MAX_FILES)
          return false;
        readCount += take.length;
        for (let i = 0; i < take.length; i += 6) {
          if (!current()) return false;
          const loaded = await Promise.all(
            take.slice(i, i + 6).map(async (name) => {
              const data = await client.fetchQuery(
                prSnapshotFileOptions(scope.repoPath, sha, name, scope.lens),
              );
              return [name, decode(data)] as const;
            }),
          );
          for (const [name, value] of loaded) {
            if (chars + (value?.length ?? 0) > TOTAL_CHARS) return false;
            chars += value?.length ?? 0;
            files[name] = value;
          }
        }
        return true;
      }
      if (!(await read([path])) || !current()) return;
      worker = new Worker(
        new URL("./review-definition-worker.ts", import.meta.url),
        { type: "module" },
      );
      for (let round = 0; round < MAX_ROUNDS && current(); round++) {
        const output = await resolveInWorker(
          worker,
          {
            path,
            paths,
            files,
            line: position.line,
            column: position.column,
            lineText: position.lineText,
          },
          task.signal,
        );
        if (!current()) return;
        if (output.read.length) {
          if (await read(output.read)) continue;
          break;
        }
        const targets = [
          ...new Map(
            output.targets.map((target) => [
              JSON.stringify([target.path, target.line, target.column]),
              target,
            ]),
          ).values(),
        ]
          .filter((target) => typeof files[target.path] === "string")
          .slice(0, 12)
          .map((target) => ({ ...target, text: files[target.path] as string }));
        if (targets.length)
          setResult({ key, preview: { side: position.side, sha, targets } });
        else toast.info("No definition found in this MR revision.");
        return;
      }
      if (current())
        toast.info(
          "Could not resolve the definition within the snapshot limit.",
        );
    } catch {
      if (current() || task.signal.reason === "timeout")
        toast.info("Could not load the definition from this MR revision.");
    } finally {
      clearTimeout(timeout);
      worker?.terminate();
      if (active.current === task) {
        active.current = null;
        setWorking(false);
      }
    }
  }
  return {
    open,
    working,
    preview: result?.key === key && scope.enabled ? result.preview : null,
    close: () => setResult(null),
  };
}
