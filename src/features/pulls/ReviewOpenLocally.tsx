import {
  CaretDownIcon,
  CodeIcon,
  FolderOpenIcon,
  GitBranchIcon,
} from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { proveWorkRepoCheckout } from "@/features/mywork/work-repo-checkout";
import { useOpenWorktree } from "@/features/repository/useOpenRepoByPath";
import {
  REVIEW_OPEN_LOCAL_WORKTREE,
  REVIEW_WINDOW_PREFIX,
} from "@/features/review-windows/bridge";
import {
  detectEditors,
  nativePrCreateReviewWorktree,
  openWithProgram,
} from "@/lib/git/api";
import { prLocalBranch } from "@/lib/git/checkout-route";
import type { ForgeProvider, RemoteLens } from "@/lib/git/types";
import { listUserWorktrees, type UserWorktree } from "@/lib/git/worktree";
import {
  deriveDefaultWorktreePath,
  isBareMainRow,
  resolveTarget,
  sameCheckout,
} from "@/lib/git/worktree-default-path";
import { refuseWhileOffline } from "@/lib/offline-writes";
import type { RecentRepo } from "@/lib/settings/api";
import { reviewOriginKey } from "@/lib/settings/review-checkouts";
import { useConfirm } from "@/lib/stores/confirm";
import { promotionBlocksCheckout } from "@/lib/stores/worktree-removal";
import { toastError } from "@/lib/toast";
import { useLatestRef } from "@/lib/use-latest-ref";
import type { MrChatIdentity } from "./mr-chat/context";

type Props = {
  identity: MrChatIdentity;
  url: string;
  provider: ForgeProvider;
  repoPath: string;
  recents: readonly RecentRepo[];
  lens: RemoteLens;
  headRefName: string;
  headRepositoryOwner?: string | null;
  crossRepository?: boolean | null;
  headSha: string | undefined;
  canCreate: boolean;
};

type MatchProps = Pick<
  Props,
  | "provider"
  | "headRefName"
  | "headRepositoryOwner"
  | "crossRepository"
  | "headSha"
  | "identity"
>;

function localReviewBranch(props: MatchProps): string {
  const nativeBranch = prLocalBranch({
    provider: props.provider,
    headRefName: props.headRefName,
    crossRepository: props.crossRepository,
    headRepositoryOwner: props.headRepositoryOwner,
  });
  return (
    nativeBranch ?? `review/pr-${props.identity.number}/${props.headRefName}`
  );
}

export function matchingReviewWorktree(
  rows: UserWorktree[],
  props: MatchProps,
): UserWorktree | undefined {
  const branch = localReviewBranch(props);
  return rows.find((row) => {
    if (row.isMain || row.isDetached) return false;
    if (props.crossRepository === false)
      return row.branch === props.headRefName;
    // A local owner prefix alone cannot prove fork origin; require the exact
    // reviewed tip as well. An unknown fork/same-repo relationship fails closed.
    return (
      props.crossRepository === true &&
      !!props.headSha &&
      row.head === props.headSha &&
      row.branch === branch
    );
  });
}

async function localTargets(props: Props, current: () => boolean) {
  const identity = {
    host: new URL(props.url).hostname,
    repoFullName: props.identity.repoFullName,
    provider: props.provider,
    url: props.url,
  };
  const origin = reviewOriginKey(
    props.identity.host,
    props.identity.repoFullName,
  );
  const preferred = origin
    ? props.recents.filter((repo) => repo.reviewDefaultFor === origin)
    : [];
  const paths = [
    ...preferred.map((repo) => repo.path),
    props.repoPath,
    ...props.recents.map((repo) => repo.path),
  ].filter(
    (path, i, values) =>
      !!path && values.findIndex((other) => sameCheckout(path, other)) === i,
  );
  const clones = await Promise.all(
    paths.map((path) => proveWorkRepoCheckout(identity, path, current)),
  );
  if (!current()) return null;
  const verified = clones.filter((clone) => clone !== null);
  const all = await Promise.all(
    verified.map(async ({ root }) => ({
      root,
      rows: await listUserWorktrees(root, { prune: false }),
    })),
  );
  const primary = all[0];
  const main = primary?.rows.find((row) => row.isMain && !isBareMainRow(row));
  const matched = all.flatMap(
    ({ rows }) => matchingReviewWorktree(rows, props) ?? [],
  )[0];
  // Fork checkout does not record upstream provenance. A namesake at another
  // revision is neither safe to reuse automatically nor an absent worktree.
  const unverifiedFork =
    !matched && props.crossRepository === true
      ? all
          .flatMap(({ rows }) => rows)
          .find(
            (row) =>
              !row.isMain &&
              !row.isDetached &&
              row.branch === localReviewBranch(props),
          )
      : undefined;
  return { primary, main, matched, unverifiedFork };
}

function creationDestination(
  primary: NonNullable<Awaited<ReturnType<typeof localTargets>>>["primary"],
  number: number,
) {
  if (!primary) return null;
  const requested = deriveDefaultWorktreePath(
    primary.root,
    primary.rows,
    `pr-${number}`,
  );
  if (!requested) return null;
  return { root: primary.root, path: resolveTarget(primary.root, requested) };
}

export function ReviewOpenLocally(props: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [targets, setTargets] =
    useState<Awaited<ReturnType<typeof localTargets>>>();
  const state = useLatestRef(props);
  const flight = useRef(false);
  const mounted = useRef(true);
  const openWorktree = useOpenWorktree();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function stillCurrent(initial: Props) {
    return (
      mounted.current &&
      initial.repoPath === state.current.repoPath &&
      initial.url === state.current.url &&
      initial.headSha === state.current.headSha &&
      initial.lens === state.current.lens &&
      initial.identity.number === state.current.identity.number &&
      initial.identity.host === state.current.identity.host &&
      initial.identity.repoFullName === state.current.identity.repoFullName &&
      initial.provider === state.current.provider &&
      initial.headRefName === state.current.headRefName &&
      initial.headRepositoryOwner === state.current.headRepositoryOwner &&
      initial.crossRepository === state.current.crossRepository
    );
  }
  function menuChanged(next: boolean) {
    setOpen(next);
    if (!next) return;
    setTargets(undefined);
    const initial = state.current;
    const current = () => stillCurrent(initial);
    void localTargets(initial, current)
      .then((result) => {
        if (current()) setTargets(result);
      })
      .catch((e: unknown) => {
        if (current()) {
          setTargets(null);
          toastError(e);
        }
      });
  }
  const reviewCheckoutOptions =
    "A local Worktree is on an unverified revision. Use Checkout options in Conversation to review it.";
  async function activate(kind: "main" | "mr", editor: boolean) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    const initial = state.current;
    const current = () => stillCurrent(initial);
    try {
      const program = editor
        ? (await detectEditors()).find((candidate) =>
            /^(Visual Studio Code|VS Code)$/i.test(candidate.name),
          )?.path
        : null;
      if (!current()) return;
      if (editor && !program) {
        toast.info("Visual Studio Code was not detected.");
        return;
      }
      const found = await localTargets(initial, current);
      if (!found || !current()) return;
      let path = kind === "main" ? found.main?.path : found.matched?.path;
      if (kind === "mr" && found.unverifiedFork) {
        toast.info(reviewCheckoutOptions);
        return;
      }
      if (!path && kind === "mr" && found.primary) {
        const planned = creationDestination(
          found.primary,
          initial.identity.number,
        );
        if (
          !planned ||
          !initial.canCreate ||
          !state.current.canCreate ||
          refuseWhileOffline() ||
          promotionBlocksCheckout(planned.root)
        )
          return;
        const app = editor ? "VS Code" : "GitEverything";
        const confirmed = await useConfirm.getState().ask({
          title: "Create MR Worktree?",
          body: (
            <dl className="space-y-2">
              <div>
                <dt>Default Review clone</dt>
                <dd className="break-all font-mono">{planned.root}</dd>
              </div>
              <div>
                <dt>Worktree destination</dt>
                <dd className="break-all font-mono">{planned.path}</dd>
              </div>
              <div>
                <dt>Open in</dt>
                <dd>{app}</dd>
              </div>
            </dl>
          ),
          confirmLabel: `Create and open in ${app}`,
          holdOffline: true,
        });
        if (
          !confirmed ||
          !current() ||
          !state.current.canCreate ||
          refuseWhileOffline()
        )
          return;
        const refreshed = await localTargets(state.current, current);
        if (
          !refreshed ||
          !current() ||
          !state.current.canCreate ||
          refuseWhileOffline()
        )
          return;
        if (refreshed.unverifiedFork) {
          toast.info(reviewCheckoutOptions);
          return;
        }
        const destination = creationDestination(
          refreshed.primary,
          initial.identity.number,
        );
        if (
          refreshed.matched ||
          !destination ||
          destination.root !== planned.root ||
          destination.path !== planned.path
        ) {
          toast.info(
            "The local checkout changed. Reopen Open locally to review the new destination.",
          );
          return;
        }
        if (promotionBlocksCheckout(destination.root)) return;
        await nativePrCreateReviewWorktree(
          destination.root,
          initial.identity.number,
          initial.lens,
          destination.path,
        );
        path = destination.path;
      }
      if (!current()) return;
      if (!path) {
        toast.info("No matching local checkout was found.");
        return;
      }
      if (program) await openWithProgram(program, path);
      else if (
        isTauri() &&
        getCurrentWindow().label.startsWith(REVIEW_WINDOW_PREFIX)
      ) {
        await emitTo(
          { kind: "WebviewWindow", label: "main" },
          REVIEW_OPEN_LOCAL_WORKTREE,
          path,
        );
      } else await openWorktree(path, current, { tab: "changes" });
    } catch (e) {
      if (current()) toastError(e);
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const mrAvailable = !!(
    targets?.matched ||
    (targets?.primary && !targets.unverifiedFork && props.canCreate)
  );
  const emptyLabel =
    targets === undefined
      ? "Checking local clones…"
      : targets === null
        ? "Could not check local clones"
        : "No matching local clone";
  return (
    <DropdownMenu open={open} onOpenChange={menuChanged}>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="xs" disabled={busy} />}
      >
        <FolderOpenIcon data-icon="inline-start" />
        Open locally
        <CaretDownIcon className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(23.5rem,var(--available-width),calc(100vw-1rem))] min-w-0 rounded-lg p-3.5"
      >
        {!targets?.primary && (
          <DropdownMenuItem disabled>{emptyLabel}</DropdownMenuItem>
        )}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2 p-0 pb-1 font-semibold text-popover-foreground">
            <FolderOpenIcon
              className="size-4 text-muted-foreground"
              aria-hidden
            />
            Main Worktree
          </DropdownMenuLabel>
          {targets?.main && <WorktreePath path={targets.main.path} />}
          <div className="ml-6 mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-2">
            <DropdownMenuItem
              className="justify-center rounded-md border border-border bg-muted/50"
              disabled={!targets?.main}
              onClick={() => void activate("main", false)}
            >
              <FolderOpenIcon
                className="size-4 text-muted-foreground"
                aria-hidden
              />
              Open in GitEverything
            </DropdownMenuItem>
            <DropdownMenuItem
              className="justify-center rounded-md border border-border bg-transparent"
              disabled={!targets?.main}
              onClick={() => void activate("main", true)}
            >
              <CodeIcon className="size-4 text-blue-500" aria-hidden />
              Open in VS Code
            </DropdownMenuItem>
          </div>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="my-2.5" />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-wrap items-center gap-2 p-0 pb-1 font-semibold text-popover-foreground">
            <GitBranchIcon
              className="size-4 text-muted-foreground"
              aria-hidden
            />
            MR Worktree
            {targets?.matched && !targets.unverifiedFork && (
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                Existing match
              </span>
            )}
          </DropdownMenuLabel>
          {targets?.unverifiedFork ? (
            <>
              <WorktreePath path={targets.unverifiedFork.path} />
              <p className="pl-6 pb-1 text-xs text-muted-foreground">
                {reviewCheckoutOptions}
              </p>
            </>
          ) : targets?.matched ? (
            <WorktreePath path={targets.matched.path} />
          ) : targets?.primary ? (
            <p className="pl-6 pb-1 text-xs text-muted-foreground">
              Not created yet
            </p>
          ) : null}
          <div className="ml-6 mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-2">
            <DropdownMenuItem
              className="justify-center rounded-md border border-border bg-muted/50"
              disabled={!mrAvailable}
              onClick={() => void activate("mr", false)}
            >
              <FolderOpenIcon
                className="size-4 text-muted-foreground"
                aria-hidden
              />
              Open in GitEverything
            </DropdownMenuItem>
            <DropdownMenuItem
              className="justify-center rounded-md border border-border bg-transparent"
              disabled={!mrAvailable}
              onClick={() => void activate("mr", true)}
            >
              <CodeIcon className="size-4 text-blue-500" aria-hidden />
              Open in VS Code
            </DropdownMenuItem>
          </div>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WorktreePath({ path }: { path: string }) {
  return (
    <p
      className="truncate pl-6 pb-1 font-mono text-xs text-muted-foreground"
      title={path}
    >
      {path}
    </p>
  );
}
