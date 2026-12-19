import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import type { FileBytes } from "@/lib/git/api";
import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
} from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  prSnapshotComparisonOptions,
  prSnapshotFileOptions,
  prSnapshotFilesOptions,
} from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { loadPackageSource } from "./load-package-source";
import { lockedRegistryVersion } from "./registry-source-tags";
import {
  type ExternalRevision,
  pickExternalRevision,
  suggestVersionTag,
} from "./resolve-external-revision";
import type { ReviewDefinitionPosition } from "./review-definition-position";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
  type ReviewDefinitionTarget,
} from "./review-definition-types";
import {
  type PackageSourceOrigin,
  readRegisteredGitPackageSources,
} from "./review-external-sources";
import type { SourceRevisionChoice } from "./SourceRevisionPicker";

export type DefinitionScope = {
  repoPath: string;
  number: number;
  headSha: string;
  lens: RemoteLens;
  path: string | null;
  enabled: boolean;
  comparisonSupported: boolean;
  local?: { old?: string; new?: string };
};

export type ReviewDefinitionPreview = {
  visitId: number;
  references?: { partial: boolean };
  sourceLabel?: string;
  side: "old" | "new";
  sha: string;
  targets: (ReviewDefinitionTarget & { text: string })[];
};

const FILE_BYTES = 192_000;
const TOTAL_CHARS = 1_500_000;
const MAX_FILES = 48;
const REFERENCE_MAX_FILES = 160;
const REFERENCE_CONTEXT = /(?:^|\/)(?:[jt]sconfig[^/]*|package)\.json$/i;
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
  const nextVisit = useRef(0);
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    key: string;
    entries: ReviewDefinitionPreview[];
    index: number;
  } | null>(null);
  const [working, setWorking] = useState(false);
  const [sourcePicker, setSourcePicker] = useState<{
    key: string;
    epoch: number;
    position: ReviewDefinitionPosition;
    preview: ReviewDefinitionPreview | null;
    packageName: string;
    version: string | null;
    repos: { path: string; name: string }[];
  } | null>(null);
  const pendingPicker = useRef<AbortController | null>(null);
  const key = JSON.stringify([
    scope.repoPath,
    scope.number,
    scope.lens,
    scope.headSha,
    scope.path,
    scope.local,
  ]);
  const history = result?.key === key && scope.enabled ? result : null;
  const preview = history?.entries[history.index] ?? null;
  function remember(
    target: Omit<ReviewDefinitionPreview, "visitId">,
    from: ReviewDefinitionPreview | null,
  ) {
    const next = { ...target, visitId: ++nextVisit.current };
    setResult((previous) => {
      const entries =
        from &&
        previous?.key === key &&
        previous.entries[previous.index] === from
          ? [...previous.entries.slice(0, previous.index + 1), next].slice(-20)
          : [next];
      return { key, entries, index: entries.length - 1 };
    });
  }

  function clearSourcePicker() {
    pendingPicker.current?.abort();
    setSourcePicker(null);
  }

  function move(step: -1 | 1) {
    clearSourcePicker();
    active.current?.abort();
    setResult((previous) => {
      if (previous?.key !== key) return previous;
      const index = previous.index + step;
      return index >= 0 && index < previous.entries.length
        ? { ...previous, index }
        : previous;
    });
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: abort pending lookups on a review snapshot or availability change.
  useEffect(() => {
    const clear = () => {
      active.current?.abort();
      pendingPicker.current?.abort();
      setSourcePicker(null);
    };
    const unsubscribe = useUiStore.subscribe((state, previous) => {
      if (state.interactionEpoch !== previous.interactionEpoch) clear();
    });
    return () => {
      unsubscribe();
      clear();
    };
  }, [key, scope.enabled]);

  async function open(
    position: ReviewDefinitionPosition,
    from: ReviewDefinitionPreview | null = null,
    mode?: "references",
    selectedSource?: { revision: ExternalRevision; packageName: string },
  ): Promise<boolean | undefined> {
    if (from && (from !== preview || from.side !== position.side)) return;
    if (
      !scope.enabled ||
      lineComposerOpen() ||
      !DEFINITION_FILE_RE.test(position.path)
    )
      return;
    if (
      (!from && position.shownPath !== scope.path) ||
      position.paintedHead !== scope.headSha
    )
      return;
    if (!selectedSource) clearSourcePicker();
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    const timeout = setTimeout(
      () => task.abort("timeout"),
      mode ? 20000 : 9000,
    );
    const epoch = useUiStore.getState().interactionEpoch;
    const current = () =>
      !task.signal.aborted &&
      useUiStore.getState().interactionEpoch === epoch &&
      !lineComposerOpen();
    setWorking(true);
    let worker: Worker | undefined;
    try {
      let sha = from?.sha ?? scope.headSha;
      let path = position.path;
      if (!scope.local && !from && position.side === "old") {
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
      const localRevision =
        scope.local && (from?.sha ?? scope.local[position.side]);
      if (scope.local && !localRevision) return;
      const localSnapshot = localRevision
        ? await gitCodeSnapshotListing(scope.repoPath, localRevision)
        : null;
      if (localSnapshot) sha = localSnapshot.revision;
      const listing =
        localSnapshot?.paths ??
        (await client.fetchQuery(
          prSnapshotFilesOptions(scope.repoPath, scope.number, sha, scope.lens),
        ));
      const sourceLabel =
        localRevision === "worktree"
          ? "Working copy"
          : localRevision === "index"
            ? "Index"
            : localRevision === "HEAD"
              ? "HEAD"
              : scope.local
                ? (from?.sourceLabel ??
                  (position.side === "old" ? "Parent" : "Commit"))
                : undefined;
      if (!current()) return;
      const paths = listing
        .filter((entry) => !entry.undecodable)
        .map((entry) => entry.path);
      const known = new Set(paths);
      const files: Record<string, string | null> = Object.create(null);
      const origins = new Map<string, PackageSourceOrigin>();
      const picked =
        selectedSource &&
        (await loadPackageSource(
          selectedSource.revision,
          selectedSource.packageName,
          current,
          decode,
        ));
      if (selectedSource && (!picked || !current())) return;
      if (picked) {
        for (const [name, origin] of picked.origins) {
          if (known.has(name)) continue;
          known.add(name);
          paths.push(name);
          origins.set(name, origin);
        }
      }
      let lockfile: string | null = null;
      let chars = 0;
      let readCount = 0;
      async function read(names: readonly string[]) {
        const take = names.filter(
          (name) => known.has(name) && !Object.hasOwn(files, name),
        );
        if (
          take.length === 0 ||
          readCount + take.length > (mode ? REFERENCE_MAX_FILES : MAX_FILES)
        )
          return false;
        readCount += take.length;
        for (let i = 0; i < take.length; i += 6) {
          if (!current()) return false;
          const loaded = await Promise.all(
            take.slice(i, i + 6).map(async (name) => {
              try {
                if (picked && origins.has(name))
                  return [name, await picked.read(name)] as const;
                const data = scope.local
                  ? await gitCodeSnapshotFile(scope.repoPath, sha, name)
                  : await client.fetchQuery(
                      prSnapshotFileOptions(
                        scope.repoPath,
                        sha,
                        name,
                        scope.lens,
                      ),
                    );
                return [name, decode(data)] as const;
              } catch (error) {
                if (!mode) throw error;
                return [name, null] as const;
              }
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
      if (known.has(path) && (!(await read([path])) || !current())) return;
      const lock = paths
        .filter((candidate) => /(?:^|\/)package-lock\.json$/.test(candidate))
        .filter((candidate) =>
          position.shownPath.startsWith(
            candidate.slice(0, -"package-lock.json".length),
          ),
        )
        .sort((a, b) => b.length - a.length)[0];
      if (lock) {
        try {
          await read([lock]);
          const text = files[lock];
          lockfile = text ?? null;
          if (text && current() && !picked) {
            const { recentRepos } = await loadSettings();
            const external = await readRegisteredGitPackageSources({
              lockfile: text,
              repoPaths: recentRepos.map((repo) => repo.path),
              decode,
              current,
              origins,
            });
            for (const [name, body] of Object.entries(external)) {
              if (known.has(name)) {
                origins.delete(name);
                continue;
              }
              known.add(name);
              paths.push(name);
              files[name] = body;
            }
          }
        } catch {
          // Local matches remain useful without an available dependency source.
        }
      }
      if (mode === "references") {
        const configs = paths.filter((name) => REFERENCE_CONTEXT.test(name));
        const sources = paths.filter(
          (name) => DEFINITION_FILE_RE.test(name) && name !== path,
        );
        await read(
          [...configs, ...sources]
            .filter((name) => !Object.hasOwn(files, name))
            .slice(0, REFERENCE_MAX_FILES - readCount),
        );
        if (!current()) return;
      }
      if (!current()) return;
      if (!known.has(path)) {
        toast.info("This file was not found in the selected revision.");
        return;
      }
      worker = new Worker(
        new URL("./review-definition-worker.ts", import.meta.url),
        { type: "module" },
      );
      for (let round = 0; round < MAX_ROUNDS && current(); round++) {
        const output = await resolveInWorker(
          worker,
          {
            mode,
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
          .slice(0, mode ? 100 : 12)
          .map((target) => ({ ...target, text: files[target.path] as string }));
        const localTargets = targets.filter(
          (target) => !origins.has(target.path),
        );
        if (!mode && !localTargets.length && targets.length === 1) {
          const target = targets[0];
          const origin = origins.get(target.path);
          if (origin) {
            const { recentRepos } = await loadSettings();
            const repo = recentRepos.find(
              (entry) => entry.path === origin.repoPath,
            );
            if (!repo || !current()) return;
            useUiStore.getState().openRepositorySource({
              repoName: repo.name,
              repoPath: repo.path,
              sourceSnapshot: {
                commit: origin.commit,
                path: origin.path,
                line: target.line,
                column: target.column,
                label: selectedSource
                  ? selectedSource.revision.basis === "tag"
                    ? `Matched by version tag · ${selectedSource.revision.ref}`
                    : `Manually specified · ${selectedSource.revision.ref}`
                  : "Pinned by lockfile",
              },
            });
            return true;
          }
        }
        if (localTargets.length)
          remember(
            {
              side: position.side,
              sha,
              sourceLabel,
              targets: localTargets,
              ...(mode
                ? {
                    references: {
                      partial: !!output.partial || output.targets.length > 100,
                    },
                  }
                : {}),
            },
            from,
          );
        else if (mode)
          toast.info(
            !output.resolved
              ? "Could not resolve this symbol in the selected MR revision."
              : output.partial
                ? "No references found in the files analyzed. Coverage is partial."
                : "No references found in this MR revision.",
          );
        else if (!selectedSource && output.unresolvedPackageImport) {
          const { recentRepos } = await loadSettings();
          if (!current()) return;
          const { packageName } = output.unresolvedPackageImport;
          if (recentRepos.length) {
            setSourcePicker({
              key,
              epoch,
              position,
              preview: from,
              packageName,
              version: lockfile
                ? lockedRegistryVersion(lockfile, packageName)
                : null,
              repos: recentRepos,
            });
          } else
            toast.info("No added repository is available as a package source.");
        } else if (!selectedSource)
          toast.info("No definition found in this MR revision.");
        return;
      }
      if (current())
        toast.info(
          "Could not resolve the definition within the snapshot limit.",
        );
    } catch {
      if (current() || task.signal.reason === "timeout")
        toast.info(
          mode
            ? "Could not analyze references in this MR revision."
            : "Could not load the definition from this MR revision.",
        );
    } finally {
      clearTimeout(timeout);
      worker?.terminate();
      if (active.current === task) {
        active.current = null;
        setWorking(false);
      }
    }
  }
  async function openFile(path: string, line: number, sha: string) {
    if (
      !scope.enabled ||
      lineComposerOpen() ||
      sha !== scope.headSha ||
      !FULL_OID_RE.test(sha)
    )
      return;
    clearSourcePicker();
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    const epoch = useUiStore.getState().interactionEpoch;
    const current = () =>
      !task.signal.aborted &&
      useUiStore.getState().interactionEpoch === epoch &&
      !lineComposerOpen();
    setWorking(true);
    try {
      const files = await client.fetchQuery(
        prSnapshotFilesOptions(scope.repoPath, scope.number, sha, scope.lens),
      );
      if (
        !current() ||
        !files.some((file) => !file.undecodable && file.path === path)
      )
        return;
      const text = decode(
        await client.fetchQuery(
          prSnapshotFileOptions(scope.repoPath, sha, path, scope.lens),
        ),
      );
      if (!current()) return;
      if (text === null) {
        toast.info("This file is unavailable as text in this MR revision.");
        return;
      }
      const targetLine = Math.max(
        1,
        Math.min(line, text.split(/\r?\n/).length),
      );
      remember(
        {
          sha,
          side: "new",
          targets: [{ path, line: targetLine, column: 0, name: path, text }],
        },
        preview,
      );
    } catch {
      if (current())
        toast.info("Could not open this file from the MR revision.");
    } finally {
      if (active.current === task) {
        active.current = null;
        setWorking(false);
      }
    }
  }

  const chooser =
    sourcePicker?.key === key &&
    sourcePicker.epoch === useUiStore.getState().interactionEpoch
      ? sourcePicker
      : null;

  async function chooseSource(choice: SourceRevisionChoice) {
    if (!chooser) return false;
    pendingPicker.current?.abort();
    const controller = new AbortController();
    pendingPicker.current = controller;
    const current = () =>
      !controller.signal.aborted &&
      useUiStore.getState().interactionEpoch === chooser.epoch &&
      !lineComposerOpen();
    const revisionScope = {
      repos: chooser.repos,
      packageName: chooser.packageName,
      current,
      decode,
    };
    const revision =
      choice.kind === "version-tag"
        ? chooser.version &&
          (await suggestVersionTag(revisionScope, choice.path, chooser.version))
        : await pickExternalRevision(revisionScope, {
            ...choice,
            kind: choice.kind,
          });
    if (!revision || !current()) return false;
    const opened = await open(chooser.position, chooser.preview, undefined, {
      revision,
      packageName: chooser.packageName,
    });
    if (!opened && current()) setSourcePicker(chooser);
    return opened === true;
  }

  return {
    open,
    chooser,
    chooseSource,
    cancelSource: () => {
      clearSourcePicker();
      active.current?.abort();
    },
    findReferences: (position: ReviewDefinitionPosition) =>
      open(position, null, "references"),
    openFile,
    working,
    preview,
    canBack: !!history && history.index > 0,
    canForward: !!history && history.index + 1 < history.entries.length,
    historyIndex: history?.index ?? 0,
    move,
    close: () => {
      clearSourcePicker();
      active.current?.abort();
      setResult(null);
    },
  };
}
