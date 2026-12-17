import { CaretDownIcon, FolderOpenIcon } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
  nativePrCheckoutWorktree,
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

export function matchingReviewWorktree(
  rows: UserWorktree[],
  props: Pick<
    Props,
    | "provider"
    | "headRefName"
    | "headRepositoryOwner"
    | "crossRepository"
    | "headSha"
    | "identity"
  >,
): UserWorktree | undefined {
  const nativeBranch = prLocalBranch({
    provider: props.provider,
    headRefName: props.headRefName,
    crossRepository: props.crossRepository,
    headRepositoryOwner: props.headRepositoryOwner,
  });
  const branch =
    nativeBranch ?? `review/pr-${props.identity.number}/${props.headRefName}`;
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
  const paths = [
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
  const primary =
    all.find(({ root }) => sameCheckout(root, props.repoPath)) ?? all[0];
  const main = primary?.rows.find((row) => row.isMain && !isBareMainRow(row));
  const matched = all.flatMap(
    ({ rows }) => matchingReviewWorktree(rows, props) ?? [],
  )[0];
  return { primary, main, matched };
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
      initial.lens === state.current.lens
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
      if (!path && kind === "mr" && found.primary) {
        const { root, rows } = found.primary;
        if (
          !initial.canCreate ||
          !state.current.canCreate ||
          refuseWhileOffline() ||
          promotionBlocksCheckout(root)
        )
          return;
        const requested = deriveDefaultWorktreePath(
          root,
          rows,
          `pr-${initial.identity.number}`,
        );
        if (!requested) return;
        await nativePrCheckoutWorktree(
          root,
          initial.identity.number,
          initial.lens,
          requested,
          false,
          undefined,
          true,
        );
        path = resolveTarget(root, requested);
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
    (targets?.primary && props.canCreate)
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
      <DropdownMenuContent align="end" className="min-w-52">
        {!targets?.primary && (
          <DropdownMenuItem disabled>{emptyLabel}</DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={!targets?.main}
          onClick={() => void activate("main", false)}
          title={targets?.main?.path}
        >
          Open Main Worktree
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!targets?.main}
          onClick={() => void activate("main", true)}
          title={targets?.main?.path}
        >
          Open Main Worktree in VS Code
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!mrAvailable}
          onClick={() => void activate("mr", false)}
          title={targets?.matched?.path}
        >
          {targets?.matched
            ? "Open MR Worktree"
            : "Create and open MR Worktree"}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!mrAvailable}
          onClick={() => void activate("mr", true)}
          title={targets?.matched?.path}
        >
          {targets?.matched
            ? "Open MR Worktree in VS Code"
            : "Create and open MR Worktree in VS Code"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
