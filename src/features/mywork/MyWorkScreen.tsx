import {
  ArrowSquareOutIcon,
  ArrowsClockwiseIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CheckSquareIcon,
  CircleDashedIcon,
  CircleNotchIcon,
  EyeIcon,
  FolderIcon,
  FolderPlusIcon,
  GitPullRequestIcon,
  MagnifyingGlassIcon,
  TrayIcon,
  UsersThreeIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ListRowSkeletons } from "@/components/list-row-skeleton";
import { ProviderIcon } from "@/components/provider-icon";
import { RelativeTime } from "@/components/relative-time";
import { SelectClipText } from "@/components/select-clip-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  OFFLINE_ROWS_NOTICE,
  offlinePendingMessage,
  refreshFailed,
} from "@/features/conversations/remote-section-state";
import { claimRepoOpen } from "@/features/repository/useOpenRepoByPath";
import {
  detachedReviewKey,
  focusDetachedReview,
  useDetachedReviews,
} from "@/features/review-windows/bridge";
import { clipTitleFromText } from "@/lib/clip-title";
import { copyText } from "@/lib/clipboard";
import { suppressContextMenu } from "@/lib/context-menu";
import { composedErrorPresentation, presentError } from "@/lib/error-summary";
import { rateLimitSummary } from "@/lib/forge-backoff";
import { forgePrHeadRef, validateRepo } from "@/lib/git/api";
import { normPath } from "@/lib/git/path";
import {
  useCompleteWorkTodo,
  useGitLabWorkAccounts,
  useGitLabWorkCategoryCounts,
  useGitLabWorkHosts,
  useGitLabWorkItems,
  useGitLabWorkMrStatuses,
  useGitLabWorkTodos,
} from "@/lib/git/queries/gitlab-work";
import {
  type ForgeProvider,
  type MyWorkItem,
  type PrHeadRef,
  providerLabel,
  type RepoInfo,
} from "@/lib/git/types";
import type {
  MrListStatus,
  WorkCategory,
  WorkCustomFilter,
  WorkMergeRequestStatus,
  WorkQueueId,
} from "@/lib/git/types/gitlab-work";
import { listUserWorktrees, type UserWorktree } from "@/lib/git/worktree";
import {
  bindingToAriaKeyshortcuts,
  formatBinding,
  hasChordModifier,
} from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { applyRepoLens } from "@/lib/repo-lens/queries";
import type { RecentRepo } from "@/lib/settings/api";
import { useAddRecentRepo, useSettings } from "@/lib/settings/queries";
import { useErrorDialog } from "@/lib/stores/error-dialog";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { isAppError } from "@/lib/tauri/invoke";
import { parseableDate } from "@/lib/time";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConnectWorkRepoDialog } from "./ConnectWorkRepoDialog";
import { CustomWorkFilterDialog } from "./CustomWorkFilterDialog";
import {
  filterMyWork,
  groupMyWorkByRepository,
  MY_WORK_LISTBOX_ID,
  matchLocalRepos,
  mergeMyWorkPages,
  myWorkOptionId,
} from "./mywork-utils";
import { TeamLabelsDialog } from "./TeamLabelsDialog";
import { WatchMrDialog } from "./WatchMrDialog";
import type { WorkQueueFlyoutHost } from "./WorkDocumentBar";
import { WorkItemAuthor, WorkItemLabels } from "./WorkItemMetadata";
import { WorkMrStatus, WorkMyReview } from "./WorkMrStatuses";
import { WorkTodosList } from "./WorkTodosList";
import { NO_CUSTOM_WORK_FILTERS, workQueueItems } from "./work-categories";
import {
  proveWorkRepoCheckout,
  reviewRepoCandidates,
  workRepoRecent,
} from "./work-repo-checkout";

/** Stable empty default, so a settings read that hasn't landed doesn't hand a
 *  fresh array to every render. */
const NO_RECENTS: RecentRepo[] = [];
const NO_LABELS: string[] = [];

const WORK_CATEGORY_ICONS = {
  mine: TrayIcon,
  team: UsersThreeIcon,
  mentioned: ChatCircleIcon,
  todos: CheckSquareIcon,
  issues: CircleDashedIcon,
} satisfies Record<WorkCategory, typeof TrayIcon>;

const WORK_ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_minmax(3.5rem,13%)_minmax(4rem,14%)_1rem] @min-[40rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,16%)_minmax(4.25rem,12%)_minmax(5rem,15%)_1rem]";

const WORK_MR_ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_minmax(3.5rem,13%)_minmax(4rem,14%)_1rem] @min-[40rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,16%)_minmax(4.25rem,12%)_minmax(5rem,15%)_1rem] @min-[50rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,13%)_minmax(4.25rem,9%)_5.5rem_8rem_minmax(4rem,10%)_1rem]";

// Per-provider copy as Records rather than ternary chains, so adding a forge is
// one entry per surface and no sentence can silently keep another's wording.

const FETCH_NOTICE: Record<ForgeProvider, string> = {
  github: "Fetching from GitHub…",
  gitlab: "Fetching from GitLab…",
  bitbucket: "Fetching from Bitbucket…",
};

const FAILURE_NOTICE: Record<ForgeProvider, string> = {
  github:
    "GitHub couldn't be reached. Check that gh is installed and signed in.",
  gitlab: "GitLab couldn't be reached.",
  bitbucket: "Bitbucket couldn't be reached.",
};

const SIGN_IN_TITLE: Record<ForgeProvider, string> = {
  github: "GitHub CLI (gh) not found",
  gitlab: "GitLab CLI (glab) not found",
  bitbucket: "Bitbucket account not connected",
};

const SIGN_IN_BODY: Record<ForgeProvider, string> = {
  github:
    "Install the GitHub CLI (gh) and run gh auth login to see your pull requests and issues here.",
  gitlab:
    "Install the GitLab CLI (glab) and run glab auth login to see your merge requests and issues here.",
  bitbucket:
    "Add an Atlassian API token in Settings → Accounts to see your Bitbucket pull requests here.",
};

/** The failure kinds a sign-in fixes, so a lone broken provider can name the
 *  remedy instead of echoing an IPC message. Reached two ways: the sources
 *  probe reads local config, so a CLI uninstalled while its hosts file
 *  survives still enables the leg and fails here loudly; and a sign-out
 *  inside the probe's 5-minute window does the same. */
const SIGN_IN_KINDS = new Set([
  "ghNotFound",
  "glabNotFound",
  "bitbucketNotConfigured",
]);

/** The sources probe's own failure. Its command folds every provider probe to
 *  false internally, so reaching this means the IPC call itself didn't land. */
const SOURCES_NOTICE = "Couldn't check which forges are connected.";

/** Every provider id, as an exhaustive Record so widening `ForgeProvider` fails
 *  the build here rather than quietly narrowing the check below. */
const FORGE_PROVIDERS: Record<ForgeProvider, true> = {
  github: true,
  gitlab: true,
  bitbucket: true,
};

/** `RecentRepo.provider` is a stored string, so an id this build doesn't know
 *  fails over to the item's own provider rather than reaching the backend as a
 *  tag it can't deserialize — a rejection the open's deadline would swallow into
 *  a silent main-workspace landing. */
function asForgeProvider(value: string | undefined): ForgeProvider | null {
  return value !== undefined && Object.hasOwn(FORGE_PROVIDERS, value)
    ? (value as ForgeProvider)
    : null;
}

/** One provider's slice of the inbox: whether it is configured at all, and the
 *  query carrying its rows. */
type MyWorkLeg = {
  provider: ForgeProvider;
  enabled: boolean;
  query: ReturnType<typeof useGitLabWorkItems>;
};

/** Which provider a failure came from, or null for the sources probe itself. */
type LegError = { provider: ForgeProvider | null; error: unknown };

/** A leg has ANSWERED for its current key. Placeholder rows belong to the
 *  previous one — a recents change re-keys the Bitbucket leg — so they stay on
 *  screen without being an answer this screen may count or speak for. */
const hasAnswered = (leg: MyWorkLeg) =>
  leg.query.isSuccess && !leg.query.isPlaceholderData;

/** A leg has settled, either way. `isPending` can't stand in for this: a leg
 *  the sources probe left disabled stays pending forever. */
const settled = (leg: MyWorkLeg) => hasAnswered(leg) || leg.query.isError;

/** The leg holds a page of its OWN, not the previous key's placeholder. */
const hasOwnData = (leg: MyWorkLeg) =>
  leg.query.data !== undefined && !leg.query.isPlaceholderData;

/** A leg has settled on what it shows NOW: a failure being refetched, or one
 *  parked offline with nothing of its own loaded, hasn't, so it can't let an
 *  empty inbox claim to be complete. A park over its own loaded page has: that
 *  page is still this leg's answer. */
const settledNow = (leg: MyWorkLeg) =>
  hasAnswered(leg) ||
  refreshFailed(leg.query) ||
  (leg.query.isPaused && hasOwnData(leg));

/**
 * What the error screen speaks for. The sources probe answers only when it left
 * nothing behind to ask: its data survives a failed refetch, so legs that are
 * still configured have their own answers and those are the truth — the probe's
 * failure drops to a notice rather than replacing a forge's real reply. Legs
 * speak only once every one of them has failed and settled: a leg parked
 * offline is waiting, not failing, and its Retry would only park again.
 */
function failedLegs(sourcesError: unknown, legs: MyWorkLeg[]): LegError[] {
  if (legs.length === 0) {
    return sourcesError === null
      ? []
      : [{ provider: null, error: sourcesError }];
  }
  if (!legs.every((l) => refreshFailed(l.query))) return [];
  return legs.map((l) => ({ provider: l.provider, error: l.query.error }));
}

/** Stable empty defaults, so a suppressed notice, error list or unpainted row
 *  set doesn't hand a fresh array to every render. */
const NO_LEGS: MyWorkLeg[] = [];
const NO_ERRORS: LegError[] = [];
const NO_ITEMS: MyWorkItem[] = [];

/** Budget for optional worktree preference after live checkout identity is
 * proven. Expiry falls back to that proven checkout; it cannot prove absence. */
const WORKTREE_RESOLVE_BUDGET_MS = 1500;

/** Grace period before a resolving open lights its row, so a resolution that
 *  answers quickly never flashes a spinner. */
const PENDING_AFFORDANCE_MS = 300;

/** How long the skeleton holds after the FIRST forge answers, waiting for the
 *  rest. Owner-ratified trade: one clean paint beats fastest-first rows — a
 *  handful of rows landing and then reshuffling as a slower leg arrives reads
 *  worse than a brief wait. Sized to cover a cold `gh search` pair (measured
 *  2-4s), the slowest common leg; a forge slower than this still paints late
 *  under its "Fetching from…" notice. */
const FIRST_PAINT_GRACE_MS = 3500;

/** Open generation. Module-scoped because MyWorkScreen unmounts on every view
 *  change: against a component ref, a continuation from a previous mount would
 *  compare with a fresh counter, pass its own supersede check, and navigate the
 *  app by itself. Read only from handlers and continuations, never in render. */
let openGen = 0;

/** Resolves `work` against what's left of `deadline`, answering `fallback` on
 *  both rejection and expiry — the caller treats slow and broken alike. */
function withDeadline<T>(
  work: Promise<T>,
  deadline: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(
        () => resolve(fallback),
        Math.max(0, deadline - Date.now()),
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * A checkout's navigation target, or null when it can't be validated in time.
 * `root` rather than the caller's path: git prints worktree paths with forward
 * slashes while validate_repo answers the canonical spelling, and every
 * repo-identity consumer (query keys, per-repo stores, the session lists'
 * `s.repoPath === repoPath` filters) compares that form as a plain string — two
 * spellings of one checkout would read as two different repos.
 */
async function resolveTarget(
  path: string,
  deadline: number,
): Promise<{ path: string; name: string } | null> {
  // A spent budget would race git against a zero-length timeout and discard the
  // result — don't spawn the process at all.
  if (Date.now() >= deadline) return null;
  const info = await withDeadline<RepoInfo | null>(
    validateRepo(path),
    deadline,
    null,
  );
  return info ? { path: info.root, name: info.name } : null;
}

/**
 * Whether a matched checkout's STORED classification can support opening this
 * row. Repo detection answers from glab's SAVED hosts, while the inbox
 * enumerates account hosts as well — a token authenticates glab with no saved
 * host at all — so a self-managed host known only by token classifies its clones
 * as GitHub while its rows arrive as GitLab, and landing there would resolve the
 * wrong integration.
 *
 * This is the cheap half of a two-stage gate, and it only drops KNOWN
 * disagreement: it runs at render time with no IPC, so an unclassified checkout
 * (the same token-only host, which the backfill can never tag) has to pass here.
 * `proveWorkRepoCheckout` settles those against the backend's live verdict.
 */
function providerAgrees(recent: RecentRepo, item: MyWorkItem): boolean {
  const stored = asForgeProvider(recent.provider);
  return stored === null || stored === item.provider;
}

/**
 * Stored matches are preferred. MR opens also probe a finite set of known paths
 * and sibling clone destinations: missing or stale metadata must not hide a
 * checkout that can prove its live origin. Every candidate is still proven at
 * open time before anything navigates.
 */
function openableMatches(
  item: MyWorkItem,
  recents: readonly RecentRepo[],
): RecentRepo[] {
  const matched = matchLocalRepos(item, recents).filter((r) =>
    providerAgrees(r, item),
  );
  return item.isPullRequest
    ? reviewRepoCandidates(item, recents, matched)
    : matched;
}

/**
 * Optimistic row copy uses only cheap, stored matches. An MR open can discover
 * another checkout after live proof without starting git reads during rendering.
 */
function hasOpenableMatch(
  item: MyWorkItem,
  recents: readonly RecentRepo[],
): boolean {
  return matchLocalRepos(item, recents).some((r) => providerAgrees(r, item));
}

/**
 * The first candidate whose origin really is this item's repository, else null.
 * Both clones of an ambiguous key can be in recents, so a single failed proof
 * says nothing about the rest. These required local reads retain their backend
 * timeouts; a newer action retires proof between reads and between candidates.
 */
async function provenCandidate(
  item: MyWorkItem,
  candidates: readonly RecentRepo[],
  stillValid: () => boolean,
): Promise<RecentRepo | null> {
  for (const candidate of candidates) {
    if (!stillValid()) return null;
    const info = await proveWorkRepoCheckout(item, candidate.path, stillValid);
    if (info) return { ...candidate, ...workRepoRecent(item, info) };
  }
  return null;
}

/**
 * The repo's main worktree when `repoPath` is itself a linked one, else null.
 * A worktree opened through the folder picker lands in recents like any other
 * checkout, so a matched row can't be assumed to be the main workspace.
 */
function mainWorktreeOf(
  worktrees: UserWorktree[],
  repoPath: string,
): string | null {
  const main = worktrees.find((w) => w.isMain);
  // normPath for comparison only — git spells worktree paths with forward
  // slashes where validate_repo hands back Windows separators.
  if (!main || normPath(main.path) === normPath(repoPath)) return null;
  return main.path;
}

/**
 * The worktree whose checked-out branch is provably this PR's head, else null.
 * Every unknown — a slow or failed head-ref read, an unproven head, no branch
 * match — is a null, and the caller's deadline bounds the read. Candidates are
 * not filtered against `repoPath`: a head branch checked out in the matched
 * checkout itself is still the proven answer, and returning it is what keeps
 * the main-workspace preference from pulling the user off their own branch.
 */
async function branchWorktreeOf(
  item: MyWorkItem,
  worktrees: UserWorktree[],
  repoPath: string,
  provider: ForgeProvider,
  deadline: number,
): Promise<string | null> {
  const candidates = worktrees.filter((w) => w.branch !== "");
  if (candidates.length === 0) return null;
  // A spent budget would race the forge CLI against a zero-length timeout and
  // discard the result — don't spawn the process at all.
  if (Date.now() >= deadline) return null;
  const head = await withDeadline<PrHeadRef | null>(
    forgePrHeadRef(provider, repoPath, item.number),
    deadline,
    null,
  );
  // A fork PR's head branch lives in a different repository, where that branch
  // name routinely also exists locally — only a head slug matching this item's
  // repo proves a local branch IS the PR's, so an empty or foreign slug falls
  // back to whatever the caller had chosen.
  if (
    !head ||
    head.headRefName === "" ||
    head.headRepoFullName.toLowerCase() !== item.repoFullName.toLowerCase()
  ) {
    return null;
  }
  // Exact compare: git branch names are case-sensitive.
  return candidates.find((w) => w.branch === head.headRefName)?.path ?? null;
}

/** Inset from the row's leading edge for a keyboard-opened menu's anchor, so the
 *  popup hangs beside the row rather than off the viewport edge. */
const MENU_KEY_ANCHOR_INSET_PX = 12;

/**
 * Opens a row's context menu from the keyboard.
 *
 * A real `contextmenu` event on the row is the only route: Base UI takes the
 * popup's anchor solely from such an event's coordinates (its trigger's handler
 * is what calls `setAnchor`, and the public actions ref exposes only
 * close/unmount), and the list's own capture handler reads the row out of the
 * event target. Dispatching one drives both, exactly as a right-click does.
 */
function openRowContextMenu(url: string): void {
  const row = document.getElementById(myWorkOptionId(url));
  if (!row) return;
  const rect = row.getBoundingClientRect();
  row.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: Math.round(rect.left + MENU_KEY_ANCHOR_INSET_PX),
      clientY: Math.round(rect.top + rect.height / 2),
    }),
  );
}

/**
 * The cross-repo work inbox — every open pull request and issue involving you on
 * GitHub, GitLab and Bitbucket, newest first, without switching repositories to
 * find them. Each forge loads on its own, so a provider you aren't signed in to
 * (or one that is down) never decides what the others can show.
 * Read-only: Enter (or a click) navigates, to the repo when it's cloned locally
 * and to the browser when it isn't. Palette-reachable and launched from the
 * Welcome screen; Back / Esc return to the previous view.
 */
export function MyWorkScreen({
  active = true,
  verticalTabs = false,
  queueHost = null,
  queuePicker = false,
  mrStatus: controlledMrStatus,
  onMrStatusChange,
}: {
  active?: boolean;
  verticalTabs?: boolean;
  queueHost?: HTMLDivElement | null;
  queuePicker?: boolean;
  mrStatus?: MrListStatus;
  onMrStatusChange?: (status: MrListStatus) => void;
}) {
  const t = useT();
  const filterRef = useRef<HTMLInputElement>(null);
  const bindings = useEffectiveBindings();
  const filterKey = bindings.get("focus-filter");
  const refreshKey = bindings.get("work-refresh");
  const inheritedRefreshKey = bindings.get("fetch");
  const closeMyWork = useUiStore((s) => s.closeMyWork);
  const openSettings = useUiStore((s) => s.openSettings);
  const openHelp = useUiStore((s) => s.openHelp);
  const category = useUiStore((s) => s.workCategory);
  const setCategory = useUiStore((s) => s.setWorkCategory);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [customFilter, setCustomFilter] = useState<
    WorkCustomFilter | "new" | null
  >(null);
  const [watchOpen, setWatchOpen] = useState(false);
  const [defaultMrStatus, setDefaultMrStatus] = useState<MrListStatus>("open");
  const mrStatus = controlledMrStatus ?? defaultMrStatus;
  const setMrStatus = onMrStatusChange ?? setDefaultMrStatus;
  const [connectItem, setConnectItem] = useState<MyWorkItem | null>(null);
  useHotkeyAction("work-configure-labels", () => {
    setCategory("team");
    setLabelsOpen(true);
  });
  useHotkeyAction("work-watch-mr", () => setWatchOpen(true));
  const openPr = useUiStore((s) => s.openPr);
  const openIssue = useUiStore((s) => s.openIssue);
  const [filter, setFilter] = useState("");
  useHotkeyAction("focus-filter", () => filterRef.current?.focus(), active);
  const [author, setAuthor] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const authorRef = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLButtonElement>(null);
  useHotkeyAction(
    "work-filter-author",
    () => authorRef.current?.click(),
    active && category !== "todos",
  );
  useHotkeyAction(
    "work-filter-label",
    () => labelRef.current?.click(),
    active && category !== "todos",
  );
  const [collapsedRepos, setCollapsedRepos] = useState<Set<string>>(
    () => new Set(),
  );
  const filtering =
    filter.trim().length > 0 ||
    (category !== "todos" && (author !== null || label !== null));
  const toggleRepository = (key: string) => {
    setCollapsedRepos((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  // The active row is tracked by URL (unique per item) rather than by index, so
  // a filter change can't silently retarget the selection to a different item.
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  // The row whose open is still resolving where to land, or null.
  const [pendingOpenUrl, setPendingOpenUrl] = useState<string | null>(null);
  // Latches the first paint: set when every configured leg has answered, or when
  // the grace window closes, whichever comes first. Never unset — a leg that
  // becomes configured later (a sign-in mid-session) and every refetch arrive
  // underneath the rows already on screen instead of dropping back to a
  // skeleton. Component state because the screen unmounts on close, so each open
  // gets its own window.
  const [firstPaint, setFirstPaint] = useState(false);

  const settings = useSettings();
  const addRecent = useAddRecentRepo();
  const recents = settings.data?.recentRepos ?? NO_RECENTS;
  // One leg per forge, each gated on the sources probe: a provider with no
  // sign-in behind it is never asked, so it can neither fail nor delay the rows
  // the others already have. Bitbucket has no account-wide search, so its leg
  // takes EVERY recent path: `bitbucket_my_work` gates each on its own origin,
  // which costs a `git remote get-url` per recent on essentially every fetch
  // (that cache's TTL is far shorter than the gap between opens). Filtering on
  // the stored `provider` here would instead hide Bitbucket work forever for
  // anyone who never opens the repo list that backfills it.
  const hosts = useGitLabWorkHosts(active);
  const sources = {
    ...hosts,
    data: hosts.data ? { gitlab: hosts.data.length > 0 } : undefined,
  };
  const gitlabOn = sources.data?.gitlab === true;
  const accounts = useGitLabWorkAccounts(active && gitlabOn);
  const teamLabels = settings.data?.myWorkTeamLabels ?? NO_LABELS;
  const customFilters =
    settings.data?.myWorkCustomFilters ?? NO_CUSTOM_WORK_FILTERS;
  const queueItems = workQueueItems(customFilters);
  const selectedFilter = customFilters.find((filter) => filter.id === category);
  const section =
    selectedFilter || category.startsWith("custom:")
      ? "team"
      : (category as WorkCategory);
  const queueLabels = selectedFilter?.labels ?? teamLabels;
  useEffect(() => {
    if (settings.data && category.startsWith("custom:") && !selectedFilter)
      setCategory("team");
  }, [settings.data, category, selectedFilter, setCategory]);
  const watchedUrls = settings.data?.myWorkWatchedMergeRequests ?? NO_LABELS;
  const categoryCounts = useGitLabWorkCategoryCounts(
    teamLabels,
    mrStatus,
    watchedUrls,
    customFilters,
  );
  const gitlab = useGitLabWorkItems(
    section === "todos" ? "mine" : section,
    queueLabels,
    active && gitlabOn && category !== "todos",
    mrStatus,
    watchedUrls,
  );
  const todos = useGitLabWorkTodos(active && gitlabOn && category === "todos");
  const completeTodo = useCompleteWorkTodo();
  const legs: MyWorkLeg[] = [
    {
      provider: "gitlab",
      enabled:
        gitlabOn &&
        category !== "todos" &&
        (section !== "team" || queueLabels.length > 0),
      query: gitlab,
    },
  ];
  const enabledLegs = legs.filter((l) => l.enabled);
  // The legs that actually ANSWERED. Only these may describe what an empty inbox
  // covers: a forge that failed has no reach to claim, and saying otherwise makes
  // a page that is hiding items look complete.
  const answeredLegs = enabledLegs.filter(hasAnswered);
  // Only configured legs contribute rows: a provider the probe has since turned
  // off keeps its cached page, and serving rows nothing can refresh would also
  // leave the combobox pointing at a listbox no branch mounts.
  const page = mergeMyWorkPages(enabledLegs.map((l) => l.query.data));
  const queryClient = useQueryClient();
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which open generation lit the pending row, so an older open finishing late
  // can't darken an affordance a newer one owns.
  const pendingGenRef = useRef(0);

  const items = page.items;
  const groups = groupMyWorkByRepository(
    filterMyWork(items, "all", filter, { author, label }),
  ).map((group) => ({
    ...group,
    collapsed: !filtering && collapsedRepos.has(group.key),
  }));
  const visible = groups.flatMap((group) =>
    group.collapsed ? [] : group.items,
  );

  const anySettled = enabledLegs.some(settled);
  const allSettled = enabledLegs.every(settled);
  const sourcesPending = sources.isPending;
  // Everything configured has answered — or the probe came back with nothing to
  // configure — so there is no window left to wait out. Read during render, not
  // only from the latch effect below: a reopen with every leg still cached is
  // due on its FIRST render, and waiting for the effect would paint one
  // skeleton frame the single-query screen never had.
  const paintDue = !sourcesPending && allSettled;
  const loading =
    (!firstPaint && !paintDue) || (enabledLegs.length > 0 && gitlab.isPending);
  // The latch. A leg's settled state is monotonic within a mount, so the window
  // arms at most once — when the first forge answers — and is cleared again the
  // moment the rest catch up inside it. Latching even when `paintDue` already
  // painted is what stops a leg configured LATER from dropping rows back to a
  // skeleton.
  useEffect(() => {
    if (firstPaint) return;
    if (paintDue) {
      setFirstPaint(true);
      return;
    }
    // Nothing to hold yet: the probe is still out, or no forge has answered.
    if (sourcesPending || !anySettled) return;
    const timer = setTimeout(() => setFirstPaint(true), FIRST_PAINT_GRACE_MS);
    return () => clearTimeout(timer);
  }, [firstPaint, paintDue, sourcesPending, anySettled]);

  // The rows a user can actually act on. The grace window holds skeletons over a
  // settled leg's rows, so `visible` alone would let arrows reach — and Enter
  // OPEN — an item never painted, and would point the combobox's ARIA ids at a
  // listbox no branch has mounted. Keyboard, ARIA and the painted list read this
  // one set, which is `visible` itself the moment anything paints.
  const interactive = loading ? NO_ITEMS : visible;
  // Every page-derived total in the shell rides the body's paint gate together:
  // a partial number sitting above skeletons and then changing as the held-back
  // legs land is one defect, not one per tab. Header and tab strip share the
  // predicate so they can't disagree: numbers appear once something is on screen
  // for them to describe — rows, or a forge that answered empty. Skeletons, "no
  // accounts connected" and the all-failed screen get none. Deliberately NOT
  // gated on allSettled while rows show: totals grow as legs land and the
  // per-provider pending notice is the disclosure — hiding numbers above
  // rendered rows would desync the header from the list it describes.
  const showCounts =
    !loading && (items.length > 0 || (allSettled && answeredLegs.length > 0));
  // Derived, never stored: a row the filter has hidden simply stops being
  // active, and arrow keys restart from the ends of the new visible set.
  const activeIndex = interactive.findIndex((i) => i.url === activeUrl);
  const activeId =
    activeIndex >= 0 ? myWorkOptionId(interactive[activeIndex].url) : undefined;
  useHotkeyAction(
    "work-open-selected",
    () => {
      const item = interactive[activeIndex];
      if (item) void openItem(item);
    },
    active && category !== "todos" && activeIndex >= 0,
  );
  // Only a total failure earns the error screen — one failed leg among several
  // is a quiet toolbar notice alongside the rows the rest supplied.
  const errors = failedLegs(
    sources.isError ? sources.error : null,
    enabledLegs,
  );
  // And only when there is nothing for it to replace: rows an earlier fetch or
  // another leg supplied outlive the failure, which drops to a toolbar notice.
  const fatal = errors.length > 0 && items.length === 0;
  // Nothing drawn, a leg parked before it ever answered, and every other leg
  // parked or settled: the inbox waits for the connection, never an endless
  // skeleton or an empty claim. A leg that answered empty doesn't count: zero
  // rows is a loaded answer, so the empty copy stays and the toolbar reports
  // that refreshing is paused.
  const offline =
    !fatal &&
    items.length === 0 &&
    enabledLegs.some((l) => l.query.isPaused && !hasOwnData(l)) &&
    enabledLegs.every((l) => l.query.isPaused || settledNow(l));
  const refreshing =
    sources.isFetching ||
    enabledLegs.some((l) => l.query.isFetching) ||
    (category === "todos" && todos.isFetching);
  // Refetches the sources probe too: a sign-in that landed while the inbox was
  // open only shows up as a newly configured leg.
  function refresh() {
    void sources.refetch();
    if (gitlabOn) void accounts.refetch();
    void queryClient.invalidateQueries({ queryKey: ["gitlab-work"] });
  }

  useHotkeyAction("work-refresh", refresh, active && !refreshing);
  useHotkeyAction("refresh-current-page", refresh, active && !refreshing);
  const refreshShortcut = Object.hasOwn(
    settings.data?.hotkeys ?? {},
    "work-refresh",
  )
    ? refreshKey
    : inheritedRefreshKey;

  // Esc closes the inbox. Guarded so Base UI popups (which mark the event
  // consumed) get first claim; an effect event reads the latest closeMyWork.
  const onEscape = useEffectEvent(() => closeMyWork());
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) onEscape();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // openItem clears its own timer on every exit path; this catches an unmount
  // while one is still armed — and retires the mount's continuations: a quick
  // reopen restores view === "mywork", so the view guard alone can't see it.
  useEffect(() => {
    return () => {
      openGen += 1;
      if (pendingTimerRef.current !== null) {
        clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

  // Every navigation goes through an atomic navigator: an openRepo followed by a
  // select would pair the new repo with the old selection, because the
  // view-transition callback that carries the selection is deferred.
  // `preferWorktree: false` is the escape hatch back to the main workspace
  // (Shift+Enter, shift-click, or the context menu); everything else lands where
  // the branch actually is.
  async function openItem(
    item: MyWorkItem,
    opts?: { preferWorktree?: boolean; connectedRepo?: RecentRepo },
  ) {
    // Claim the generation before any early return, so EVERY open — including
    // the browser arm, which never awaits — supersedes a pending one; a stale
    // continuation must strand rather than stomp the newer action or yank the
    // user back. The counter outlives the screen (this one unmounts on every
    // view change), so a continuation from a previous mount stays superseded;
    // the view is read live because the screen can be gone entirely.
    const gen = ++openGen;
    if (item.isPullRequest && focusDetachedReview(documentId(item))) return;
    if (
      item.isPullRequest &&
      !opts?.connectedRepo &&
      opts?.preferWorktree !== false
    ) {
      const id = documentId({
        host: item.host,
        repoFullName: item.repoFullName,
        number: item.number,
      });
      if (
        useUiStore
          .getState()
          .workDocuments.documents.some((doc) => documentId(doc) === id)
      ) {
        useUiStore.getState().activateWorkDocument(id);
        return;
      }
    }
    // Issues retain their stored-match/browser route. MR opens may discover a
    // checkout under a known parent, but only live origin proof permits a landing.
    const candidates = openableMatches(
      item,
      opts?.connectedRepo ? [opts.connectedRepo, ...recents] : recents,
    );
    if (candidates.length === 0) {
      if (item.isPullRequest) setConnectItem(item);
      else openUrl(item.url);
      return;
    }
    // Claimed here, before the first await but after the browser-only arm, so a
    // browser-only click leaves opens made elsewhere (the picker, a held
    // notification jump) alone; this screen's own it retires by `openGen`. A newer
    // open claimed elsewhere retires this one. Read only before the navigator
    // call, whose own claim would retire it.
    const claimed = claimRepoOpen();
    const superseded = () =>
      gen !== openGen || !claimed() || useUiStore.getState().view !== "mywork";
    // EVERY row is proven below, whatever its provider: the key's host and owner
    // are STORED values, so a re-pointed origin leaves any provider's key naming
    // a checkout that is no longer this project. GitLab carries a second reason —
    // it persists only the segment BEFORE the repo name, so `team-a/sub/repo` and
    // `team-b/sub/repo` answer the same key and the candidates can be DIFFERENT
    // projects. Elsewhere the key is identity, so several candidates are clones of
    // the one right repository and the proof only has to find a live one.
    let match = candidates[0];
    // Issues keep their stale-path/browser feedback. MR proof below validates
    // once, with its pending affordance already armed before the first read.
    if (!item.isPullRequest) {
      try {
        await validateRepo(match.path);
      } catch (e) {
        if (superseded()) return;
        if (candidates.length === 1) {
          openUrl(item.url);
          if (isAppError(e) && e.kind === "notARepo") {
            toast.error(`${match.path} is no longer a git repository.`);
          } else {
            toastError(e);
          }
          return;
        }
      }
    }
    if (superseded()) return;
    // Where a local landing goes, in one rule: a matched row that is itself a
    // linked worktree prefers its repo's main workspace, and a PROVEN PR head
    // branch outranks that toward the worktree holding it. Every unknown stays
    // on match.path, silently — nothing broke for the user.
    let targetPath = match.path;
    let targetName = match.name;
    {
      // Armed before the first await, not before the network leg: listing
      // worktrees runs a prune that can block for seconds, and a freeze the row
      // doesn't acknowledge reads as a dropped keypress. Held locally as well as
      // on the ref — the ref is what an unmount can reach, but only this
      // generation may clear its own timer out of it.
      const timer = setTimeout(() => {
        if (superseded()) return;
        setPendingOpenUrl(item.url);
      }, PENDING_AFFORDANCE_MS);
      pendingTimerRef.current = timer;
      // Ownership is claimed at ARM time, not fire time: a successor open must
      // own the affordance from its first instant, or the superseded open's
      // cleanup darkens a row the successor is still resolving.
      pendingGenRef.current = gen;
      try {
        // Correctness precedes the optional worktree budget: a slow valid origin
        // must not be reported as a missing checkout.
        const proven = await provenCandidate(
          item,
          candidates,
          () => !superseded(),
        );
        if (superseded()) return;
        if (!proven) {
          if (item.isPullRequest) setConnectItem(item);
          else openUrl(item.url);
          return;
        }
        // Everything below resolves against the PROVEN checkout, not the key's
        // first match.
        match = proven;
        targetPath = proven.path;
        targetName = proven.name;
        if (
          item.isPullRequest &&
          (!opts?.connectedRepo ||
            normPath(opts.connectedRepo.path) !== normPath(proven.path)) &&
          !recents.some(
            (recent) =>
              recent.path === proven.path &&
              recent.host?.toLowerCase() === item.host.toLowerCase() &&
              recent.provider === item.provider &&
              recent.owner === item.repoOwner &&
              recent.repoName === item.repoName,
          )
        ) {
          await addRecent.mutateAsync(proven);
          if (superseded()) return;
        }
        const deadline = Date.now() + WORKTREE_RESOLVE_BUDGET_MS;
        // Listed once and shared: both preferences read the same snapshot, and
        // this is the leg that can block.
        const worktrees = await withDeadline(
          listUserWorktrees(match.path),
          deadline,
          [],
        );
        if (superseded()) return;
        // The fallback is resolved AND validated first, before the optional
        // network leg can spend the budget on it: the semantics promise the main
        // workspace whenever the branch is unconfirmed, so that promise must not
        // depend on how slow the head-ref read turns out to be. Costs one local
        // git call even when the branch goes on to win.
        // Null when the matched row already IS the main workspace, so the
        // ordinary main-clone open never re-validates or re-spells its path.
        const mainPath = mainWorktreeOf(worktrees, match.path);
        // Where the open lands if the branch is never looked up. Proving a head
        // can only matter when some branch-bearing checkout sits somewhere ELSE
        // than that: a single-checkout clone has nowhere to be redirected to, and
        // the common open must stay keypress-instant rather than wait on a forge
        // call whose every outcome is the path it already has.
        const fallbackPath = mainPath ?? match.path;
        const lookupCanMove = worktrees.some(
          (w) => w.branch !== "" && normPath(w.path) !== normPath(fallbackPath),
        );
        let landing: { path: string; name: string } | null = null;
        if (mainPath) {
          // git skips its prune while another process holds the worktree-admin
          // lock, so a checkout deleted out-of-band can still be listed.
          landing = await resolveTarget(mainPath, deadline);
          if (superseded()) return;
        }
        if (
          lookupCanMove &&
          item.isPullRequest &&
          (opts?.preferWorktree ?? true)
        ) {
          // `providerAgrees` already dropped every candidate whose stored provider
          // contradicts the row, so a CLASSIFIED checkout necessarily agrees here.
          // The fallback covers the unclassified ones: a recent the owner probe
          // hasn't touched, or one carrying an id this build doesn't know.
          const branch = await branchWorktreeOf(
            item,
            worktrees,
            match.path,
            asForgeProvider(match.provider) ?? item.provider,
            deadline,
          );
          if (superseded()) return;
          if (branch && normPath(branch) === normPath(match.path)) {
            // The proven head is the matched checkout itself — stay on the
            // user's own branch rather than moving them to the main workspace.
            landing = null;
          } else if (branch) {
            const branchTarget = await resolveTarget(branch, deadline);
            if (superseded()) return;
            // A branch that won't validate keeps the main-workspace fallback
            // rather than dropping back to the matched worktree.
            if (branchTarget) landing = branchTarget;
          }
        }
        if (landing) {
          targetPath = landing.path;
          targetName = landing.name;
        }
      } finally {
        clearTimeout(timer);
        if (pendingTimerRef.current === timer) pendingTimerRef.current = null;
        // Only the generation that owns the affordance may darken it.
        if (pendingGenRef.current === gen) {
          pendingGenRef.current = 0;
          setPendingOpenUrl(null);
        }
      }
      if (superseded()) return;
    }
    // Land under the origin lens (the match keyed on the ORIGIN slug): a fork
    // sitting on "upstream" resolves this number against the parent repo. Keyed on
    // the path actually navigated to, since a worktree carries its own lens. The
    // lens write is session-only. Clears are safe: an unchanged lens short-circuits
    // before them, and a real flip drops old-lens siblings before the landing set.
    const applyLens = () =>
      applyRepoLens(queryClient, targetPath, "origin", {
        clearSelections: true,
        persist: false,
      });
    // Re-checked when the navigator applies, a frame or a warm-up hold after this
    // call: generation for a later click here (a browser-only one claims nothing
    // and moves no epoch), epoch for any other action. Never `claimed()`: the
    // navigator claims again, which would retire this open.
    const stillValid = (epochAtRequest: number) =>
      gen === openGen &&
      useUiStore.getState().interactionEpoch === epochAtRequest;
    if (item.isPullRequest) {
      openPr({
        kind: "remote",
        document: {
          host: item.host,
          repoFullName: item.repoFullName,
          number: item.number,
          title: item.title,
          url: item.url,
          repoPath: targetPath,
          repoName: targetName,
        },
        repoPath: targetPath,
        repoName: targetName,
        ref: String(item.number),
        section: null,
        // Inside the navigator's view-transition callback, so the lens and the
        // selection reach the same commit; applied here it would land a render
        // early and fetch the new lens against the OLD number.
        beforeSelect: applyLens,
        stillValid,
      });
    } else {
      openIssue({
        repoPath: targetPath,
        repoName: targetName,
        number: item.number,
        beforeSelect: applyLens,
        stillValid,
      });
    }
  }

  // Arrow keys from the filter input move the selection through the visible
  // rows and Enter opens it, so a keyboard user goes type → arrows → Enter
  // without ever leaving the input. Shift+Enter is the keyboard route to the
  // main workspace.
  const onInputArrow = listKeyboardNav({
    items: interactive,
    activeIndex,
    onActivate: (item) => setActiveUrl(item.url),
  });
  function onInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (category === "todos" || e.nativeEvent.isComposing || e.keyCode === 229)
      return;
    if (e.key === "Enter" && !hasChordModifier(e)) {
      const item = interactive[activeIndex];
      if (!item) return;
      e.preventDefault();
      void openItem(item, { preferWorktree: !e.shiftKey });
      return;
    }
    // The menu keys reach the row's context menu from here because focus never
    // leaves this input: pressed on the input they would target it instead, and
    // it sits outside the list's menu trigger, so the rows' only menu route is
    // this one. Targets the active row, which the menu already acts on.
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      const item = interactive[activeIndex];
      // Swallowed whenever a row is active, even if it scrolled out of the
      // virtualizer and couldn't be found: the input's own edit menu is the
      // wrong answer to a row-menu request. With no active row there is no row
      // menu to ask for, so that menu stays reachable.
      if (item) {
        e.preventDefault();
        openRowContextMenu(item.url);
      }
      return;
    }
    onInputArrow(e);
  }

  const queues = (
    <aside
      aria-label={t("Work queues")}
      className={cn(
        "my-work-queues shrink-0",
        verticalTabs
          ? "work-sidebar-queues"
          : "w-32 overflow-y-auto overscroll-y-contain border-r px-2 py-5 sm:w-[12rem] sm:px-3 lg:w-[15.625rem] lg:py-6",
      )}
    >
      <p
        className={cn(
          "px-2.5 font-mono text-[10px] font-semibold tracking-wide text-muted-foreground uppercase",
          verticalTabs ? "pb-2" : "pb-3 sm:pb-4",
        )}
      >
        {t("Work queues")}
      </p>
      <Tabs
        orientation="vertical"
        value={category}
        onValueChange={(v) => setCategory(v as WorkQueueId)}
        className="w-full"
      >
        <TabsList
          aria-label={t("Work queues")}
          aria-orientation="vertical"
          className="w-full gap-1 bg-transparent p-0"
        >
          {queueItems.map(({ value, label, icon, custom }) => {
            const Icon = WORK_CATEGORY_ICONS[icon];
            return (
              <TabsTrigger
                key={value}
                value={value}
                className="work-queue-button min-h-9 flex-none rounded-sm border-0 px-2.5 text-left whitespace-normal lg:min-h-[38px] lg:text-[13px]"
              >
                <Icon className="size-3.5" aria-hidden />
                <span className="flex-1">{custom ? label : t(label)}</span>
                <Count n={gitlabOn ? categoryCounts[value] : null} />
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>
      <Button
        size="sm"
        variant="ghost"
        className="mt-2 w-full justify-start"
        onClick={() => setCustomFilter("new")}
        disabled={settings.isPending}
      >
        {t("Add filter")}
      </Button>
    </aside>
  );

  return (
    <div className="my-work-design flex min-h-0 flex-1 font-sans">
      {verticalTabs
        ? active && !queuePicker && queueHost && createPortal(queues, queueHost)
        : queues}
      <section
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-3 pt-3 sm:px-5 sm:pt-4 lg:px-6"
        aria-label={t("My Work")}
      >
        <h1 className="sr-only">My Work</h1>
        <header
          className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2"
          role="group"
          aria-label={t("My Work controls")}
        >
          <div className="flex min-w-52 flex-1 flex-wrap items-center gap-2.5">
            {verticalTabs && queuePicker && (
              <select
                aria-label={t("Work queues")}
                className="h-[34px] max-w-full rounded-md border bg-background px-2 text-xs font-medium"
                value={category}
                onChange={(event) =>
                  setCategory(event.currentTarget.value as WorkQueueId)
                }
              >
                {queueItems.map(({ value, label, custom }) => (
                  <option key={value} value={value}>
                    {custom ? label : t(label)}
                    {gitlabOn && categoryCounts[value] !== null
                      ? ` (${categoryCounts[value]})`
                      : ""}
                  </option>
                ))}
              </select>
            )}
            {category !== "todos" && category !== "issues" && (
              <ToggleGroup
                aria-label={t("MR status")}
                size="sm"
                spacing={1}
                className="work-status-switch h-[34px] rounded-[6px] border p-0.5 data-[size=sm]:rounded-[6px]"
                value={[mrStatus]}
                onValueChange={(next) => {
                  const status = next[0];
                  if (
                    status === "open" ||
                    status === "merged" ||
                    status === "closed"
                  ) {
                    setMrStatus(status);
                  }
                }}
              >
                <ToggleGroupItem
                  value="open"
                  className="h-7 rounded-[5px] px-2.5"
                >
                  {t("Open")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="merged"
                  className="h-7 rounded-[5px] px-2.5"
                >
                  {t("Merged")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="closed"
                  className="h-7 rounded-[5px] px-2.5"
                >
                  {t("Closed")}
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            <div
              className={cn(
                "relative max-w-[316px] flex-1",
                verticalTabs ? "min-w-44" : "min-w-28",
              )}
            >
              <MagnifyingGlassIcon
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                ref={filterRef}
                data-work-filter=""
                aria-describedby={
                  category === "todos" ? undefined : "my-work-keyboard-hint"
                }
                aria-keyshortcuts={
                  filterKey ? bindingToAriaKeyshortcuts(filterKey) : undefined
                }
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={onInputKeyDown}
                title={
                  category === "todos"
                    ? undefined
                    : t("Use ↑/↓ to select and Enter to open.")
                }
                placeholder="Filter by title, repository, or number"
                aria-label={t("Filter your work")}
                role={category === "todos" ? undefined : "combobox"}
                aria-expanded={
                  category === "todos" ? undefined : interactive.length > 0
                }
                // Same predicate as aria-expanded, and the same set the list renders:
                // the listbox only mounts in the list branch, so pointing at its id
                // from any other state — including the grace window's skeletons —
                // would reference a node that isn't there.
                aria-controls={
                  category !== "todos" && interactive.length > 0
                    ? MY_WORK_LISTBOX_ID
                    : undefined
                }
                aria-autocomplete={category === "todos" ? undefined : "list"}
                aria-activedescendant={
                  category === "todos" ? undefined : activeId
                }
                className={cn(
                  "work-search h-[34px] rounded-[6px] pl-8",
                  filterKey && "lg:pr-20",
                )}
              />
              {filterKey && (
                <kbd
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border bg-background px-1 text-[10px] text-muted-foreground lg:block"
                >
                  {formatBinding(filterKey)}
                </kbd>
              )}
              <span id="my-work-keyboard-hint" className="sr-only">
                {t("Use ↑/↓ to select and Enter to open.")}
              </span>
            </div>
            {category !== "todos" && (
              <div className="flex shrink-0 items-center gap-1.5">
                <MyWorkFacet
                  name="Author"
                  triggerRef={authorRef}
                  shortcut={bindings.get("work-filter-author")}
                  selection={author}
                  values={items.flatMap((item) =>
                    item.authorLogin ? [item.authorLogin] : [],
                  )}
                  onChange={setAuthor}
                />
                <MyWorkFacet
                  name="Label"
                  triggerRef={labelRef}
                  shortcut={bindings.get("work-filter-label")}
                  selection={label}
                  values={items.flatMap((item) => item.labels ?? [])}
                  onChange={setLabel}
                />
              </div>
            )}
            {verticalTabs && queuePicker && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCustomFilter("new")}
                disabled={settings.isPending}
              >
                {t("Add filter")}
              </Button>
            )}
            {selectedFilter && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCustomFilter(selectedFilter)}
              >
                {t("Edit filter")}
              </Button>
            )}
            {category === "team" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLabelsOpen(true)}
              >
                Configure labels
                {teamLabels.length > 0 ? ` (${teamLabels.length})` : ""}
              </Button>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {showCounts && (
              <span className="shrink-0 text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                {category === "todos"
                  ? `${todos.data?.items.length ?? 0} to-dos`
                  : filtering
                    ? `${visible.length} of ${items.length} items`
                    : `${items.length} items`}
              </span>
            )}

            <MyWorkNotices
              legs={fatal ? NO_LEGS : enabledLegs}
              bodyOffline={offline}
              sourcesFailed={!fatal && sources.isError}
              capped={
                category !== "todos" &&
                !loading &&
                items.length > 0 &&
                page.truncated
              }
            />
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-sm border-primary/25 bg-accent text-primary dark:border-primary/25 dark:bg-accent"
              onClick={() => setWatchOpen(true)}
              title={
                bindings.get("work-watch-mr")
                  ? `${t("Watch MR")} (${formatBinding(bindings.get("work-watch-mr") ?? "")})`
                  : t("Watch MR")
              }
            >
              <EyeIcon aria-hidden />
              {t("Watch MR")}
            </Button>
            <Button variant="ghost" size="sm" onClick={openHelp}>
              {t("Help")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => openSettings()}>
              {t("Settings")}
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              className="size-8 rounded-sm"
              aria-label={t("Refresh")}
              title={
                refreshShortcut
                  ? `${t("Refresh")} (${formatBinding(refreshShortcut)})`
                  : t("Refresh")
              }
              aria-keyshortcuts={
                refreshShortcut
                  ? bindingToAriaKeyshortcuts(refreshShortcut)
                  : undefined
              }
              disabled={refreshing}
              onClick={refresh}
            >
              {refreshing ? <Spinner /> : <ArrowsClockwiseIcon />}
            </Button>
          </div>
        </header>

        {category === "todos" ? (
          <WorkTodosList
            query={todos}
            connected={gitlabOn}
            sourcesPending={hosts.isPending}
            filter={filter}
            completing={completeTodo.isPending}
            completionNotice={
              completeTodo.isPaused
                ? "Offline. To-do completion will resume when the connection returns."
                : null
            }
            onComplete={(todo) =>
              void completeTodo
                .mutateAsync({ host: todo.host, id: todo.id })
                .catch(toastError)
            }
            onRetry={refresh}
            onOpen={(todo) => {
              if (todo.item) void openItem(todo.item);
              else void openUrl(todo.url);
            }}
          />
        ) : category === "team" && teamLabels.length === 0 ? (
          <QuietLine>
            Configure your team labels to find matching merge requests.
          </QuietLine>
        ) : (
          <MyWorkBody
            loading={loading}
            offline={offline}
            errors={fatal ? errors : NO_ERRORS}
            // "Items may be missing", never "the page is full": a leg hit its
            // server-side cap, the merged union overshot, or a provider lost part of
            // its results. True on a page that arrives short, so the copy it drives
            // may only claim incompleteness.
            capped={page.truncated}
            noSources={sources.isSuccess && enabledLegs.length === 0}
            answered={answeredLegs.map((l) => l.provider)}
            allSettled={enabledLegs.every(settledNow)}
            items={items}
            visible={visible}
            groups={groups}
            filtering={filtering}
            onToggleRepository={toggleRepository}
            mrStatus={mrStatus}
            activeIndex={activeIndex}
            recents={recents}
            pendingOpenUrl={pendingOpenUrl}
            onRetry={refresh}
            onSelect={setActiveUrl}
            onOpen={(item, opts) => void openItem(item, opts)}
          />
        )}
      </section>
      {customFilter && (
        <CustomWorkFilterDialog
          filter={customFilter === "new" ? undefined : customFilter}
          filters={customFilters}
          onClose={() => setCustomFilter(null)}
          onComplete={(id) => {
            setCategory(id);
            setCustomFilter(null);
          }}
        />
      )}
      {labelsOpen && (
        <TeamLabelsDialog
          labels={teamLabels}
          onClose={() => setLabelsOpen(false)}
        />
      )}
      {watchOpen && (
        <WatchMrDialog open={watchOpen} onOpenChange={setWatchOpen} />
      )}
      {connectItem && (
        <ConnectWorkRepoDialog
          item={connectItem}
          onClose={() => setConnectItem(null)}
          onConnected={async (repo, stillValid) => {
            if (!stillValid()) return;
            const item = connectItem;
            setConnectItem(null);
            await openItem(item, { connectedRepo: repo });
          }}
        />
      )}
    </div>
  );
}

type MyWorkRepository = ReturnType<typeof groupMyWorkByRepository>[number] & {
  collapsed: boolean;
};

/** Opens an item, optionally overriding the worktree preference. */
type OpenItem = (item: MyWorkItem, opts?: { preferWorktree?: boolean }) => void;

/** The body's state machine: offline → loading → error → no sources → empty →
 *  filtered-empty → list. Split from the shell so the virtualizer below only
 *  ever mounts with rows. */
function MyWorkBody({
  loading,
  offline,
  errors,
  capped,
  noSources,
  answered,
  allSettled,
  items,
  visible,
  groups,
  filtering,
  onToggleRepository,
  mrStatus,
  activeIndex,
  recents,
  pendingOpenUrl,
  onRetry,
  onSelect,
  onOpen,
}: {
  loading: boolean;
  /** Nothing drawn while a leg waits offline: a parked first fetch never ends
   *  the paint window, so this outranks `loading`. */
  offline: boolean;
  errors: LegError[];
  capped: boolean;
  noSources: boolean;
  /** The forges that ANSWERED — the only ones the empty state may speak for. */
  answered: ForgeProvider[];
  allSettled: boolean;
  items: MyWorkItem[];
  visible: MyWorkItem[];
  groups: MyWorkRepository[];
  filtering: boolean;
  onToggleRepository: (key: string) => void;
  mrStatus: MrListStatus;
  activeIndex: number;
  recents: readonly RecentRepo[];
  pendingOpenUrl: string | null;
  onRetry: () => void;
  onSelect: (url: string) => void;
  onOpen: OpenItem;
}) {
  if (offline) {
    return <QuietLine>{offlinePendingMessage("your work")}</QuietLine>;
  }
  if (loading) {
    return <ListRowSkeletons rows={8} lines={1} name="your work" />;
  }
  if (errors.length > 0) {
    return <MyWorkError errors={errors} onRetry={onRetry} />;
  }
  if (noSources) {
    // The cold-start landing for a machine with no CLI installed: the sources
    // probe folds a missing gh to "not configured", so this line, not the error
    // screen, is where a first run needs the sign-in commands.
    return (
      <QuietLine>
        Connect GitLab in Settings → Accounts, or run glab auth login, to see
        your work.
      </QuietLine>
    );
  }
  // Rows appear on the first leg's data, but "nothing involves you" answers for
  // EVERY forge — a leg that settles instantly and empty (Bitbucket with no
  // local checkouts) must not speak for one still fetching.
  if (items.length === 0 && !allSettled) {
    return <ListRowSkeletons rows={8} lines={1} name="your work" />;
  }
  if (items.length === 0) {
    // Every claim here is scoped to the forges that ANSWERED, so a failed leg's
    // reach is never spoken for; the toolbar notice names it instead. One answering
    // forge names itself; several can only speak neutrally, since the empty
    // answer is every one of theirs. A capped empty page must not read as
    // "nothing exists".
    const sole = answered.length === 1 ? answered[0] : null;
    const source = sole ? providerLabel(sole) : "Your forges";
    const nothing = "No open items in this category.";
    return capped ? (
      <QuietLine>
        {`${source} didn't return everything. There may be work this view can't show.`}
      </QuietLine>
    ) : (
      <QuietLine>{nothing}</QuietLine>
    );
  }
  if (groups.length === 0) {
    return <QuietLine>No items match.</QuietLine>;
  }
  return (
    <MyWorkList
      items={visible}
      groups={groups}
      filtering={filtering}
      onToggleRepository={onToggleRepository}
      mrStatus={mrStatus}
      activeIndex={activeIndex}
      recents={recents}
      pendingOpenUrl={pendingOpenUrl}
      onSelect={onSelect}
      onOpen={onOpen}
    />
  );
}

/** The virtualized row list, plus one shared context menu for the whole list
 *  (capture phase records the row before the menu opens). */
function MyWorkList({
  items,
  groups,
  filtering,
  onToggleRepository,
  mrStatus,
  activeIndex,
  recents,
  pendingOpenUrl,
  onSelect,
  onOpen,
}: {
  items: MyWorkItem[];
  groups: MyWorkRepository[];
  filtering: boolean;
  onToggleRepository: (key: string) => void;
  mrStatus: MrListStatus;
  activeIndex: number;
  recents: readonly RecentRepo[];
  pendingOpenUrl: string | null;
  onSelect: (url: string) => void;
  onOpen: OpenItem;
}) {
  const t = useT();
  const parentRef = useRef<HTMLDivElement>(null);
  const [menuItem, setMenuItem] = useState<MyWorkItem | null>(null);
  const rowIndex = new Map<string, number>();
  const rows: (
    | { kind: "repository"; group: (typeof groups)[number] }
    | { kind: "item"; item: MyWorkItem }
  )[] = [];
  for (const group of groups) {
    rows.push({ kind: "repository", group });
    if (group.collapsed) continue;
    for (const item of group.items) {
      rowIndex.set(item.url, rows.length);
      rows.push({ kind: "item", item });
    }
  }
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    getItemKey: (index) => {
      const row = rows[index];
      return row.kind === "repository" ? `repo:${row.group.key}` : row.item.url;
    },
    estimateSize: (index) => (rows[index].kind === "repository" ? 32 : 52),
    overscan: 12,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const visibleUrls = new Set(
    virtualItems.flatMap(({ index }) => {
      const row = rows[index];
      return row.kind === "item" ? [row.item.url] : [];
    }),
  );
  const mrStatuses = useGitLabWorkMrStatuses(items, visibleUrls);
  const showMrStatuses = items.some(
    (item) => item.provider === "gitlab" && item.isPullRequest,
  );

  // Armed by a right-click, consumed by the very next run of the align effect:
  // the menu opens anchored to the cursor, so aligning the row it selected would
  // slide the list out from under it.
  const skipAlignRef = useRef(false);

  // Keep the keyboard-selected row in view. Keyed on the active ITEM, not its
  // index: a re-scroll on any list change would fight the user's own scrolling
  // on every unrelated re-render (the shared clock ticks these rows every 30s),
  // and a later provider's rows merging in ABOVE the selection shift its index
  // without moving it — re-aligning there yanks a user who scrolled elsewhere.
  const activeItemUrl = activeIndex >= 0 ? items[activeIndex].url : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the selection moves
  useEffect(() => {
    if (skipAlignRef.current) {
      skipAlignRef.current = false;
      return;
    }
    const index = activeItemUrl ? rowIndex.get(activeItemUrl) : undefined;
    if (index !== undefined) {
      virtualizer.scrollToIndex(index, { align: "auto" });
    }
  }, [activeItemUrl]);

  // A right-click on blank space hits no row — suppress the menu rather than
  // show an empty popup.
  function onContextMenu(e: ReactMouseEvent) {
    const url = (e.target as HTMLElement)
      .closest("[data-my-work-url]")
      ?.getAttribute("data-my-work-url");
    const item = url ? items.find((i) => i.url === url) : undefined;
    if (item) {
      setMenuItem(item);
      // Move the highlight with the menu, so it can't act on a row other than
      // the one aria-activedescendant is pointing at — but arm the skip only
      // when the index will actually change, or the flag would outlive this
      // click and swallow the next keyboard scroll.
      if (item.url !== items[activeIndex]?.url) skipAlignRef.current = true;
      onSelect(item.url);
    } else {
      setMenuItem(null);
      suppressContextMenu(e);
    }
  }

  return (
    <div className="work-list @container/work-list flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border">
      <div
        aria-hidden
        className={cn(
          showMrStatuses ? WORK_MR_ROW_COLUMNS : WORK_ROW_COLUMNS,
          "shrink-0 items-center gap-2 border-b bg-muted/50 px-3 py-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase",
        )}
      >
        <span className="pl-6">
          {items[0]?.isPullRequest ? "Merge request" : "Issue"}
        </span>
        <span className="hidden @min-[40rem]/work-list:inline">
          {t("Author")}
        </span>
        <span>Status</span>
        {showMrStatuses && (
          <>
            <span className="hidden @min-[50rem]/work-list:inline">
              {t("Pipeline")}
            </span>
            <span className="hidden @min-[50rem]/work-list:inline">
              {t("Approval requirements")}
            </span>
          </>
        )}
        <span>Updated</span>
      </div>
      <ContextMenu>
        {/* The scroll element keeps its own ref rather than riding the Trigger's
            render prop — the virtualizer needs that node, and a merged-ref miss
            would leave the list unmeasured and blank. */}
        <ContextMenuTrigger
          render={
            <div
              onContextMenuCapture={onContextMenu}
              className="flex min-h-0 flex-1 flex-col"
            />
          }
        >
          <div
            ref={parentRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
          >
            <div
              className="relative w-full"
              style={{ height: `${virtualizer.getTotalSize()}px` }}
            >
              {/* Group toggles are outside the listbox's accessibility tree.
                  Only clickable work items participate in combobox navigation. */}
              <div
                role="listbox"
                id={MY_WORK_LISTBOX_ID}
                aria-label="Your work"
                className="absolute inset-0"
              >
                {virtualItems.map((v) => {
                  const row = rows[v.index];
                  if (row.kind !== "item") return null;
                  return (
                    <div
                      key={v.key}
                      data-index={v.index}
                      ref={virtualizer.measureElement}
                      role="presentation"
                      className="absolute top-0 left-0 w-full"
                      style={{ transform: `translateY(${v.start}px)` }}
                    >
                      <MyWorkRow
                        item={row.item}
                        showMrStatuses={showMrStatuses}
                        mrStatusInfo={mrStatuses.get(row.item.url)}
                        local={hasOpenableMatch(row.item, recents)}
                        active={row.item.url === activeItemUrl}
                        pending={row.item.url === pendingOpenUrl}
                        mrStatus={mrStatus}
                        onSelect={onSelect}
                        onOpen={onOpen}
                      />
                    </div>
                  );
                })}
              </div>
              {virtualItems.map((v) => {
                const row = rows[v.index];
                if (row.kind !== "repository") return null;
                return (
                  <div
                    key={v.key}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    className="absolute top-0 left-0 z-10 w-full"
                    style={{ transform: `translateY(${v.start}px)` }}
                  >
                    <MyWorkRepositoryHeader
                      group={row.group}
                      filtering={filtering}
                      onToggle={onToggleRepository}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="min-w-44">
          {menuItem && (
            <>
              {/* The escape hatch from the worktree-aware default: only ever
                  offered for a PR that resolves to a checkout the open would
                  actually take — same set, so the entry can't promise a landing
                  the provider gate refuses. */}
              {menuItem.isPullRequest &&
                hasOpenableMatch(menuItem, recents) && (
                  <ContextMenuItem
                    onClick={() => onOpen(menuItem, { preferWorktree: false })}
                  >
                    Open in main workspace
                  </ContextMenuItem>
                )}
              <ContextMenuItem onClick={() => openUrl(menuItem.url)}>
                {`Open on ${providerLabel(menuItem.provider)}`}
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => copyText(menuItem.url, "Link copied")}
              >
                Copy link
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
    </div>
  );
}

/** A facet only narrows the rows already fetched for the queue and status. */
function MyWorkFacet({
  name,
  selection,
  values,
  onChange,
  triggerRef,
  shortcut,
}: {
  name: "Author" | "Label";
  triggerRef?: React.Ref<HTMLButtonElement>;
  shortcut?: string | null;
  selection: string | null;
  values: string[];
  onChange: (next: string | null) => void;
}) {
  const options = [
    ...new Set(selection === null ? values : [...values, selection]),
  ].sort((a, b) => a.localeCompare(b));
  const display = (value: string) => (name === "Author" ? `@${value}` : value);
  const title = selection === null ? name : `${name}: ${display(selection)}`;
  return (
    <Select
      value={selection === null ? "all" : `value:${selection}`}
      onValueChange={(value) =>
        onChange(value?.startsWith("value:") ? value.slice(6) : null)
      }
    >
      <SelectTrigger
        ref={triggerRef}
        aria-keyshortcuts={
          shortcut ? bindingToAriaKeyshortcuts(shortcut) : undefined
        }
        aria-label={`Filter by ${name.toLowerCase()}`}
        className={cn(
          "h-[34px] max-w-36 shrink-0 rounded-[6px]",
          selection !== null && "border-primary/40 bg-accent",
        )}
        title={shortcut ? `${title} (${formatBinding(shortcut)})` : title}
      >
        <SelectValue>
          {selection === null ? name : display(selection)}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="min-w-44"
      >
        <SelectItem value="all">
          {name === "Author" ? "All authors" : "All labels"}
        </SelectItem>
        {options.map((option) => (
          <SelectItem value={`value:${option}`} key={option}>
            <SelectClipText>{display(option)}</SelectClipText>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Keep status discoverable without reserving a row below the result list. */
function MyWorkNotices({
  legs,
  bodyOffline,
  sourcesFailed,
  capped,
}: {
  legs: MyWorkLeg[];
  bodyOffline: boolean;
  sourcesFailed: boolean;
  capped: boolean;
}) {
  const lines = legs.flatMap((leg) => {
    if (leg.query.isPaused) {
      if (bodyOffline) return [];
      return hasOwnData(leg)
        ? [OFFLINE_ROWS_NOTICE]
        : [offlinePendingMessage(`${providerLabel(leg.provider)} work`)];
    }
    if (refreshFailed(leg.query)) return [FAILURE_NOTICE[leg.provider]];
    return settledNow(leg) ? [] : [FETCH_NOTICE[leg.provider]];
  });
  if (sourcesFailed) lines.push(SOURCES_NOTICE);
  if (capped)
    lines.push(
      "Results may be incomplete. Filtering only searches loaded items.",
    );
  const notices = [...new Set(lines)];
  return (
    <>
      <span className="sr-only" aria-live="polite">
        {notices.join(" ")}
      </span>
      {notices.length > 0 && (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Work results status"
                title="Work results status"
                className="size-8 text-muted-foreground"
              />
            }
          >
            <WarningCircleIcon
              aria-hidden
              className={capped ? "text-warning" : undefined}
            />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-(--available-height) overflow-y-auto"
          >
            <PopoverTitle>Work results status</PopoverTitle>
            <div className="max-h-48 overflow-y-auto break-words">
              {notices.map((line) => (
                <PopoverDescription key={line}>{line}</PopoverDescription>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}

/** One inbox row: labels follow the title; author and age occupy the second line. */
function MyWorkRepositoryHeader({
  group,
  filtering,
  onToggle,
}: {
  group: MyWorkRepository;
  filtering: boolean;
  onToggle: (key: string) => void;
}) {
  const className =
    "work-repo-heading flex h-8 w-full items-center gap-2 border-b px-3 text-left text-xs font-semibold";
  const content = (
    <>
      <CaretRightIcon
        aria-hidden
        className={cn(
          "size-3 shrink-0 text-muted-foreground",
          !group.collapsed && "rotate-90",
        )}
      />
      <FolderIcon
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden
      />
      <span className="truncate">{group.repo.repoFullName}</span>
      <Count n={group.items.length} />
      <span className="ml-auto flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
        <ProviderIcon
          provider={group.repo.provider}
          className="size-3 shrink-0"
        />
        <span className="truncate">{group.repo.host}</span>
      </span>
    </>
  );
  if (filtering) return <div className={className}>{content}</div>;
  return (
    <button
      type="button"
      aria-label={`${group.repo.repoFullName} on ${group.repo.host || providerLabel(group.repo.provider)}, ${group.items.length} items`}
      aria-expanded={!group.collapsed}
      className={cn(
        className,
        "hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      )}
      onClick={() => onToggle(group.key)}
    >
      {content}
    </button>
  );
}

function MyWorkRow({
  item,
  local,
  showMrStatuses,
  mrStatusInfo,
  active,
  pending,
  mrStatus,
  onSelect,
  onOpen,
}: {
  item: MyWorkItem;
  local: boolean;
  showMrStatuses: boolean;
  mrStatusInfo?: WorkMergeRequestStatus;
  active: boolean;
  pending: boolean;
  mrStatus: MrListStatus;
  onSelect: (url: string) => void;
  onOpen: OpenItem;
}) {
  const detached = useDetachedReviews(
    (state) =>
      item.isPullRequest &&
      Boolean(state.labels[detachedReviewKey(documentId(item))]),
  );
  const t = useT();
  const supportsMrStatuses = item.isPullRequest && item.provider === "gitlab";
  const isClosed = item.isPullRequest && mrStatus === "closed";
  const Icon = item.isPullRequest ? GitPullRequestIcon : CircleDashedIcon;
  const typeLabel = item.isPullRequest ? "Merge request" : "Issue";
  const browserLabel = item.isPullRequest
    ? "Choose or clone a local repository to open full MR detail"
    : `Opens on ${item.host || providerLabel(item.provider)} — not a local repository`;
  return (
    <button
      type="button"
      id={myWorkOptionId(item.url)}
      data-my-work-url={item.url}
      role="option"
      aria-selected={active}
      aria-busy={pending}
      // The combobox input owns focus and drives the selection, so an option
      // must not also be a Tab stop.
      tabIndex={-1}
      // tabIndex alone doesn't stop a CLICK from focusing the button, which
      // would move focus off the combobox input and kill arrow/Enter nav;
      // suppressing mousedown's default keeps focus without affecting activation.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        onSelect(item.url);
        // Shift-click mirrors Shift+Enter: open the main workspace instead of
        // the worktree holding the head branch.
        onOpen(item, { preferWorktree: !e.shiftKey });
      }}
      className={cn(
        showMrStatuses ? WORK_MR_ROW_COLUMNS : WORK_ROW_COLUMNS,
        "min-h-[52px] w-full items-center gap-2 border-b px-3 py-1.5 text-left text-xs",
        active
          ? "work-row-current bg-accent text-accent-foreground shadow-[inset_3px_0_var(--color-ring)]"
          : "hover:bg-muted/60",
      )}
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <span
          role="img"
          aria-label={typeLabel}
          title={typeLabel}
          className="mt-0.5 shrink-0 text-muted-foreground"
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className="truncate text-sm font-bold"
            onMouseEnter={clipTitleFromText}
          >
            {item.title}
          </span>
          {detached && (
            <span className="inline-flex w-fit items-center gap-1 rounded border border-primary/25 bg-primary/5 px-1.5 text-[10px] text-primary">
              <ArrowSquareOutIcon aria-hidden /> Focus window
            </span>
          )}
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {item.isPullRequest ? "!" : "#"}
              {item.number}
            </span>
            {supportsMrStatuses && (
              <WorkMyReview review={mrStatusInfo?.myReview} />
            )}
            <WorkItemLabels
              item={item}
              className="flex-nowrap overflow-hidden [&_[data-slot=badge]]:rounded-[4px]"
            />
          </span>
          {supportsMrStatuses && (
            <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 @min-[50rem]/work-list:hidden">
              <WorkMrStatus kind="pipeline" status={mrStatusInfo} />
              <WorkMrStatus kind="approval" status={mrStatusInfo} />
            </span>
          )}
          <span className="sr-only">
            {item.repoFullName}, {providerLabel(item.provider)}, {item.host}
          </span>
        </span>
      </span>
      <span className="sr-only min-w-0 @min-[40rem]/work-list:not-sr-only @min-[40rem]/work-list:inline-flex">
        <WorkItemAuthor login={item.authorLogin} />
      </span>
      <span>
        <Badge
          variant={item.isDraft ? "secondary" : "outline"}
          className={cn(
            "h-5 max-w-full gap-1 rounded-[4px] border-0 font-semibold",
            isClosed
              ? "bg-destructive/15 text-destructive"
              : item.isDraft || (item.isPullRequest && mrStatus === "merged")
                ? "bg-merged/15 text-merged"
                : "bg-success/15 text-success",
          )}
        >
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {isClosed
            ? t("Closed")
            : item.isDraft
              ? "Draft"
              : item.isPullRequest && mrStatus === "merged"
                ? "Merged"
                : "Open"}
        </Badge>
      </span>
      {showMrStatuses && (
        <>
          <span className="hidden min-w-0 @min-[50rem]/work-list:inline">
            {supportsMrStatuses && (
              <WorkMrStatus kind="pipeline" status={mrStatusInfo} />
            )}
          </span>
          <span className="hidden min-w-0 @min-[50rem]/work-list:inline">
            {supportsMrStatuses && (
              <WorkMrStatus kind="approval" status={mrStatusInfo} />
            )}
          </span>
        </>
      )}
      <span className="truncate text-[11px] text-muted-foreground">
        {parseableDate(item.updatedAt) && (
          <RelativeTime date={item.updatedAt} />
        )}
      </span>
      <span className="text-muted-foreground">
        {pending ? (
          <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden />
        ) : !local ? (
          <span role="img" aria-label={browserLabel} title={browserLabel}>
            {item.isPullRequest ? (
              <FolderPlusIcon className="size-3" aria-hidden />
            ) : (
              <ArrowSquareOutIcon className="size-3" aria-hidden />
            )}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** Use the same cache-backed queue counts even while the My Works page is hidden. */
export function WorkQueuesFlyout({
  host,
  status,
  onSelect,
}: {
  host: WorkQueueFlyoutHost;
  status: MrListStatus;
  onSelect: (category: WorkQueueId) => void;
}) {
  const t = useT();
  const settings = useSettings();
  const hosts = useGitLabWorkHosts(false);
  const category = useUiStore((state) => state.workCategory);
  const customFilters =
    settings.data?.myWorkCustomFilters ?? NO_CUSTOM_WORK_FILTERS;
  const queueItems = workQueueItems(customFilters);
  const counts = useGitLabWorkCategoryCounts(
    settings.data?.myWorkTeamLabels ?? NO_LABELS,
    status,
    settings.data?.myWorkWatchedMergeRequests ?? NO_LABELS,
    customFilters,
  );
  return createPortal(
    <div
      role="menu"
      aria-label={t("Work queues")}
      onBlur={(event) => {
        if (
          !host.node.parentElement?.parentElement?.contains(event.relatedTarget)
        )
          host.dismiss();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || hasChordModifier(event)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          host.dismiss(true);
          return;
        }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
          return;
        event.preventDefault();
        event.stopPropagation();
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            '[role="menuitemradio"]',
          ),
        );
        const index = items.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length;
        items[next]?.focus();
      }}
    >
      <p className="work-queue-flyout-title">{t("My works")}</p>
      {queueItems.map(({ value, label, icon, custom }) => {
        const Icon = WORK_CATEGORY_ICONS[icon];
        return (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={category === value}
            tabIndex={category === value ? 0 : -1}
            className="work-queue-flyout-item"
            onClick={() => {
              onSelect(value);
              host.dismiss(true);
            }}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="flex-1">{custom ? label : t(label)}</span>
            <Count n={hosts.data?.length ? counts[value] : null} />
          </button>
        );
      })}
    </div>,
    host.node,
  );
}

/** Hide the count until the corresponding queue has responded. */
function Count({ n }: { n: number | null }) {
  if (n === null) return null;
  return (
    <span className="ml-1 shrink-0 rounded-[5px] bg-muted/75 px-1.5 font-mono text-[10px] leading-4 tabular-nums text-muted-foreground">
      {n}
    </span>
  );
}

function QuietLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
      <span className="max-w-sm">{children}</span>
    </p>
  );
}

/** The lines under the error title: a lone provider whose sign-in is the fixable
 *  thing gets that remedy, a lone provider otherwise gets its own summary, and
 *  several failing at once each get a labelled one. Summaries, never raw text:
 *  forge CLI output is multi-line, and an outage reads as the shared
 *  "Couldn't reach …" line. */
function errorLines(
  errors: LegError[],
  signIn: ForgeProvider | null,
): string[] {
  if (signIn !== null) return [SIGN_IN_BODY[signIn]];
  if (errors.length === 1) return [presentError(errors[0].error).summary];
  return errors.map((e) => {
    const label = providerLabel(e.provider);
    const summary = presentError(e.error).summary;
    // The outage and rate-limit sentences already name their forge; a limit an
    // app headline wraps reads as that headline, so it keeps the label.
    return summary.startsWith(`Couldn't reach ${label}`) ||
      rateLimitSummary(e.error) !== null
      ? summary
      : `${label}: ${summary}`;
  });
}

/** Shown only when every configured forge failed, so it never hides rows another
 *  provider supplied. Offers a retry either way. */
function MyWorkError({
  errors,
  onRetry,
}: {
  errors: LegError[];
  onRetry: () => void;
}) {
  const t = useT();
  const soleProvider = errors.length === 1 ? errors[0].provider : null;
  const soleError = errors.length === 1 ? errors[0].error : null;
  const soleKind = isAppError(soleError) ? soleError.kind : "";
  const signIn =
    soleProvider !== null && SIGN_IN_KINDS.has(soleKind) ? soleProvider : null;
  // The lines above show summaries only, so Details is the one route to the raw
  // forge text (an outage's host and OS reason ride only there).
  const details =
    errors.length === 1
      ? presentError(errors[0].error)
      : composedErrorPresentation(
          "Couldn't load your work",
          errors.map((e) => e.error),
          errors.map((e) => providerLabel(e.provider)),
        );
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-xs font-medium">
        {signIn !== null ? SIGN_IN_TITLE[signIn] : "Couldn't load your work"}
      </p>
      <div className="max-w-xs text-xs text-muted-foreground">
        {errorLines(errors, signIn).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("Retry")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => useErrorDialog.getState().open(details)}
        >
          Details
        </Button>
      </div>
    </div>
  );
}
