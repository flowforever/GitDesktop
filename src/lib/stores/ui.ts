import { create } from "zustand";
import {
  forwardRepoWindowNavigation,
  interceptRepoWindowOpen,
} from "@/features/repo-windows/ownership";
import { focusDetachedReview } from "@/features/review-windows/bridge";
import { repoOriginPath, validateRepo } from "@/lib/git/api/repo";
import { normPath } from "@/lib/git/path";
import type { CommitAuthor, RemoteLens, RepoInfo } from "@/lib/git/types";
import type { WorkQueueId } from "@/lib/git/types/gitlab-work";
import { gitLabReviewDocument } from "@/lib/pulls/gitlab-review-document";
import type { PrSection } from "@/lib/pulls/pr-section";
import { retargetAmendPin } from "@/lib/stores/draft-pin";
import {
  armLinkHop,
  type BoardReturnRequest,
  EMPTY_NAV_HISTORY,
  type NavHistory,
  pruneHiddenTabs,
  readNavAnchor,
  recordNavigation,
  restoreStep,
  syncLens,
  takeLinkHop,
} from "@/lib/stores/nav-history";
import { holdNavigation } from "@/lib/stores/navigator-hold";
import { createOpenClaims } from "@/lib/stores/open-claims";
import {
  closeDocument,
  documentId,
  focusedRepositoryDocument,
  focusedRepositorySource,
  focusedWorkDocument,
  type MrDocument,
  openDocument,
  openRepositoryDocument,
  type RepositoryDocument,
  rememberRepositoryDocument,
  repositoryDocumentId,
  type WorkDocuments,
  workDocumentTabs,
} from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import { startViewTransition } from "@/lib/view-transition";

export type AppView =
  | "welcome"
  | "repo"
  | "settings"
  | "help"
  | "explore"
  | "mywork";
/** The views that can sit UNDER an overlay — where closing one returns to. */
type NonOverlayView = "welcome" | "repo" | "mywork";
/** Views that overlay a real screen. Derived from {@link AppView}, and
 *  `OVERLAY_VIEWS` below is exhaustive over it, so a new AppView member stops
 *  compiling until it is classified as one or the other. */
type OverlayView = Exclude<AppView, NonOverlayView>;
const OVERLAY_VIEWS: Record<OverlayView, true> = {
  settings: true,
  help: true,
  explore: true,
};
/** A type predicate rather than a boolean: the else branch has to narrow to
 *  {@link NonOverlayView} for the `previousView` writes to type-check at all. */
function isOverlayView(v: AppView): v is OverlayView {
  return v in OVERLAY_VIEWS;
}
export type RepoTab =
  | "changes"
  | "history"
  | "compare"
  | "pulls"
  | "worktrees"
  | "issues"
  | "projects"
  | "discussions"
  | "actions"
  | "findings"
  | "tags"
  | "insights"
  | "code-todos"
  | "tasks"
  | "agent";
/** Total over {@link RepoTab}, so the runtime check below can't drift from the union. */
const REPO_TAB_KEYS: Record<RepoTab, true> = {
  changes: true,
  history: true,
  compare: true,
  pulls: true,
  worktrees: true,
  issues: true,
  projects: true,
  discussions: true,
  actions: true,
  findings: true,
  tags: true,
  insights: true,
  "code-todos": true,
  tasks: true,
  agent: true,
};
/** Narrows an untrusted value (a hydrated notification's target) to a real tab. */
export function isRepoTab(v: unknown): v is RepoTab {
  return typeof v === "string" && Object.hasOwn(REPO_TAB_KEYS, v);
}
/** A create dialog the command palette / New menus can request from any tab. */
export type CreateKind =
  | "issue"
  | "local-issue"
  | "jira-issue"
  | "pr"
  | "local-pr"
  | "release"
  | "tag"
  | "discussion";
/** The tab each create dialog lives on; requestCreate switches to it. */
const CREATE_TAB: Record<CreateKind, RepoTab> = {
  issue: "issues",
  "local-issue": "issues",
  "jira-issue": "issues",
  pr: "pulls",
  "local-pr": "pulls",
  release: "tags",
  tag: "tags",
  discussion: "discussions",
};
/** A Settings section, matching the sidebar panel IDs. */
export type SettingsPanel =
  | "general"
  | "ai"
  | "mcp-servers"
  | "automations"
  | "notifications"
  | "keyboard"
  | "accounts"
  | "jira"
  | "git"
  | "editor"
  | "terminal"
  | "appearance"
  | "syntax"
  | "commands"
  | "agent-integrations"
  | "about";

export type SettingsTarget = SettingsPanel | "updates";

export interface SelectedPr {
  kind: "local" | "remote";
  /** Local PR id, or the remote PR number as a string. */
  id: string;
}

export interface SelectedIssue {
  kind: "local" | "remote" | "jira";
  /** Local issue id, the remote issue number as a string, or the Jira issue key
   *  (e.g. `PROJ-123`). */
  id: string;
}

/** Selected security finding, one variant per category the Findings tab lists.
 *  Alert / code-scanning / secret-scanning numbers are per-category sequences, so
 *  the `type` tag is what keeps two same-numbered findings distinct. */
export type SelectedFinding =
  | { type: "alert"; number: number }
  | { type: "codeScanning"; number: number }
  | { type: "secretScanning"; number: number }
  | { type: "advisory"; ghsaId: string }
  /** GitLab pipeline-report findings. `id` is always a *derived* identity —
   *  `secureFindingId` for SAST/secrets, `codeQualityFindingId` for code
   *  quality — because a report can omit the id or fingerprint outright, and
   *  every finding missing one would otherwise share the empty string. */
  | {
      type: "glFinding";
      category: "sast" | "secretDetection" | "codeQuality";
      id: string;
    }
  /** Bitbucket Code Insights annotations. Both uuids are server-guaranteed, and
   *  an annotation's is unique only within its report, so the pair is what
   *  identifies one row. */
  | { type: "bbFinding"; reportUuid: string; annotationUuid: string };

/** How many rows each Findings category has asked for. In the store (not panel
 *  state) so the list and the detail pane build identical query keys and share
 *  one cache entry. */
export interface FindingsLimits {
  alerts: number;
  codeScanning: number;
  secretScanning: number;
  advisories: number;
  /** Shared by GitLab's three categories — they come from one pipeline query. */
  gitlab: number;
  /** Bounds annotations per Bitbucket report — one query. */
  bitbucket: number;
}

/** One page per category — matches the shared LoadMoreRow PAGE_SIZE. */
const DEFAULT_FINDINGS_LIMITS: FindingsLimits = {
  alerts: 100,
  codeScanning: 100,
  secretScanning: 100,
  advisories: 100,
  gitlab: 100,
  bitbucket: 100,
};

export interface SelectedFile {
  path: string;
  staged: boolean;
  untracked: boolean;
}

/** Which forge sign-in the global ReconnectDialog is driving; null = closed.
 *  `mode: "login"` signs in a new session, `"refresh"` renews an existing one. */
export interface ReconnectTarget {
  provider: "github" | "gitlab";
  host: string;
  mode: "login" | "refresh";
  /** Extra OAuth scopes to request alongside the ones already granted. GitHub
   *  `refresh` only — the backend refuses them on any other arm. */
  scopes?: string[];
}

/** An in-progress commit message, persisted per repo + branch. */
export interface CommitDraft {
  title: string;
  body: string;
  coAuthors: CommitAuthor[];
  aiGenerated: boolean;
  amendingHash: string | null;
  /** The HEAD shown when useAmendCommit ran (`headBranchPin`'s form; on the
   *  force-push route, at confirm), the amend's branch pin beside `amendingHash`.
   *  Null when not amending, or when status was unread then and the oid pin
   *  stands alone. */
  amendingBranch: string | null;
}

const EMPTY_COMMIT_DRAFT: CommitDraft = {
  title: "",
  body: "",
  coAuthors: [],
  aiGenerated: false,
  amendingHash: null,
  amendingBranch: null,
};

/** Selections cleared when a navigation switches to a *different* repo — the
 *  same set openRepo / openPr reset, hoisted so the run/agent navigations
 *  stay in lockstep. Staying in the same repo keeps the user's other selections. */
const CROSS_REPO_RESET: Partial<UiState> = {
  // Absent on purpose: `queuedMerges` keys embed the repoPath (and lens), so
  // entries can't leak across repos, and clearing here would kill the queued-merge
  // chip's promised session persistence on any repo round-trip.
  compareBranch: null,
  localPrCreate: null,
  commitDialogOpen: false,
  selectedPr: null,
  pendingPrSection: null,
  pendingReviewId: null,
  pendingPrAlign: false,
  selectedIssue: null,
  selectedDiscussion: null,
  pendingIssueDraft: null,
  pendingCreate: null,
  selectedRunId: null,
  selectedFinding: null,
  findingsLimits: DEFAULT_FINDINGS_LIMITS,
  repoSettingsRequest: null,
  selectedTag: null,
  selectedTodo: null,
  selectedFile: null,
  selectedCommitHash: null,
  compareCommitHash: null,
  commitTitle: "",
  commitBody: "",
  commitCoAuthors: [],
  commitAiGenerated: false,
  amendingHash: null,
  amendingBranch: null,
  activeDraftKey: null,
  draftKeyRemaps: {},
  navHistory: EMPTY_NAV_HISTORY,
  boardReturn: null,
};

/** Key a queued merge by the SAME identity the PR view uses — repo + number +
 *  lens. The lens is part of it because a fork's origin and upstream can both
 *  carry a pull request numbered 7, and the view flips lens while staying
 *  mounted: without it, one lens's chip shows on the other, and the
 *  clear-on-non-OPEN effect deletes the other's record.
 *
 *  Opaque (never parsed back) and collision-free read from the RIGHT: the lens is
 *  a fixed two-value enum and the number is digits, so neither trailing segment
 *  can contain `#` however exotic the path in front of them is. */
export function queuedMergeKey(
  repoPath: string,
  number: number,
  lens: RemoteLens,
): string {
  return `${repoPath}#${number}#${lens}`;
}

/** Key a commit draft so each repo + branch keeps its own message. A git branch
 *  name can't contain a colon, so the key stays unambiguous. */
export function commitDraftKey(repoPath: string, branch: string): string {
  return `${repoPath}:${branch}`;
}

/** Where the draft captured under `key` lives now, following branch renames.
 *  Remaps are collapsed on write, so one lookup covers a chain of renames. */
export function resolveDraftKey(
  remaps: Record<string, string>,
  key: string | null,
): string | null {
  return key === null ? null : (remaps[key] ?? key);
}

function isEmptyDraft(d: CommitDraft): boolean {
  return (
    !d.title &&
    !d.body &&
    d.coAuthors.length === 0 &&
    d.amendingHash === null &&
    !d.aiGenerated
  );
}

export interface UiState {
  view: AppView;
  workDocuments: WorkDocuments;
  repositorySourceFocus: { id: string; epoch: number } | null;
  openRepositorySource: (document: RepositoryDocument) => void;
  workDocumentConnection: {
    document: MrDocument;
    closeDocumentId?: string;
  } | null;
  clearWorkDocumentConnection: () => void;
  workCategory: WorkQueueId;
  setWorkCategory: (category: WorkQueueId) => void;
  openRepositories: () => void;
  activateWorkDocument: (
    target: string | MrDocument,
    closeDocumentId?: string,
  ) => Promise<void>;
  closeWorkDocument: (id: string) => void;
  updateWorkDocument: (
    id: string,
    patch: Partial<
      Pick<
        MrDocument,
        "section" | "selectedPath" | "selectedCommitOid" | "title" | "url"
      >
    >,
  ) => void;
  /** Underlying view to return to when an overlay (settings, help, explore, my
   *  work) closes. */
  previousView: NonOverlayView;
  /** Settings section to jump to when opening Settings; null = leave as-is.
   *  Consumed (and cleared) by SettingsScreen once applied. */
  settingsTarget: SettingsTarget | null;
  settingsTabOpen: boolean;
  settingsPanel: SettingsPanel;
  /** Whether the MCP-registry browser (Settings → MCP servers) is open. In the store so the
   *  command palette can deep-link to it in one atomic navigation, whether or not the panel
   *  is mounted yet. */
  mcpBrowseOpen: boolean;
  /** Whether the Activity & Notifications popover is open. Held in the store so
   *  the command palette / a hotkey can toggle it regardless of which mount
   *  (header dock or bottom strip) is currently on screen. */
  activityOpen: boolean;
  /** The forge sign-in the global ReconnectDialog is driving; null = closed. Held
   *  in the store so any surface (repo panels, Settings, the palette) can open the
   *  one shared dialog. */
  reconnectTarget: ReconnectTarget | null;
  /** Session-scoped dismissals of the token-expiry notice, keyed
   *  `${provider}|${host}|${expiresAt}`. In-memory only (never persisted), so a
   *  dismissed notice returns next launch until the token is actually renewed. */
  dismissedExpiryNotices: Set<string>;
  /** Pull requests whose merge the forge accepted into a MERGE QUEUE rather than
   *  landing, keyed by {@link queuedMergeKey}. Nothing the app can fetch carries
   *  that state (no mergeStateStatus member reports it), so the accepted outcome
   *  is the only evidence there is — recorded here so the chip survives a switch
   *  away and back. In-memory only: a relaunch forgets, and the PR's own state
   *  takes over once it lands. */
  queuedMerges: Record<string, true>;
  repoPath: string | null;
  repoName: string | null;
  repoTab: RepoTab;
  /** Branch to compare the current branch against, on the Compare tab. */
  compareBranch: string | null;
  /** Selected PR on the Pull Requests tab. */
  selectedPr: SelectedPr | null;
  /** PR sub-tab to land on when the Pulls view next opens a PR — set from a
   *  notification row's click-through so the event's own tab opens; null asks
   *  for no switch. Consumed and cleared by the PR detail views. */
  pendingPrSection: PrSection | null;
  /** Review the Pulls view should scroll to once the opened PR's details land —
   *  set from a review notification's click-through, null when the event names no
   *  review. Consumed by the PR detail view, which hands it to its own reveal
   *  state rather than reading it per render. */
  pendingReviewId: string | null;
  /** One-shot: the Pulls list should align its state tab with the opened PR's
   *  ACTUAL state once that state is known. Raised by `openPr`, the one door every
   *  navigation from outside the list goes through (and `selectPrWithAlign`, its
   *  in-view twin for stack hops and body links), because that tab is panel state
   *  no navigation can reach, and the event behind one (a review posted on a PR
   *  that merged later) can't name the state either. Consumed by the panel once
   *  the state lands; a list reselection clears it, so it can only ever align the
   *  PR it opened. */
  pendingPrAlign: boolean;
  /** Selected issue on the Issues tab. */
  selectedIssue: SelectedIssue | null;
  /** Selected discussion (by number) on the Discussions tab. */
  selectedDiscussion: { number: number } | null;
  /** A draft to seed the next GitHub-issue create dialog (e.g. "Reference in
   *  new issue" from a discussion, or "Duplicate issue"); consumed and cleared
   *  by IssuesPanel. `labels` (names) carry over when duplicating. */
  pendingIssueDraft: {
    title: string;
    body: string;
    labels?: string[];
  } | null;
  /** A create dialog requested from the palette / a New menu; the owning panel
   *  opens its dialog when this matches its kind, then clears it. Survives the
   *  tab switch requestCreate performs, but not a repo switch (CROSS_REPO_RESET). */
  pendingCreate: CreateKind | null;
  /** The hoisted "create local PR" dialog: null = closed; an object = open, with
   *  optional branch seeds. Lives at RepositoryView level (outside the tab
   *  <Activity> wrappers) because its success handler navigates to the Pulls tab —
   *  a panel-hosted instance would conceal with the tab that launched it mid-close,
   *  deferring its close and unmount until that tab is next shown. */
  localPrCreate: { defaultHead?: string; defaultBase?: string } | null;
  /** Whether the pop-out commit dialog is open. In the store (not panel state)
   *  because the dialog is hoisted at RepositoryView level and opens from the
   *  palette as well as the commit box — including while the sidebar is
   *  collapsed, where the inline box is Activity-hidden. Not persisted. */
  commitDialogOpen: boolean;
  /** Selected workflow run (databaseId) on the Actions tab. */
  selectedRunId: number | null;
  /** Selected finding on the Findings tab. */
  selectedFinding: SelectedFinding | null;
  /** Per-category row limits on the Findings tab; "Load more" bumps one. */
  findingsLimits: FindingsLimits;
  /** A one-shot request to open Repository Settings at a section, raised by
   *  another surface (the Findings tab's "Dependabot is off" card, the
   *  description-ready toast). Stamped with the {@link normPath} repo it was
   *  raised for: CROSS_REPO_RESET already nulls this on every repo switch, so
   *  the stamp is the backstop for a route that ever sets repoPath without it.
   *  The menu that owns the dialog consumes and clears it. */
  repoSettingsRequest: {
    section: "security" | "general";
    repo: string;
  } | null;
  /** Selected tag (by name) on the Tags tab. */
  selectedTag: { tag: string } | null;
  /** Selected TODO on the Code TODOs tab. Carries the scan's authoritative
   *  `marker`/`text` (the Rust scanner gates markers to real comment openers, so
   *  these beat any client-side re-derivation) alongside its path + line. */
  selectedTodo: {
    path: string;
    line: number;
    marker: string;
    text: string;
  } | null;
  selectedFile: SelectedFile | null;
  selectedCommitHash: string | null;
  /** Commit selected on the Compare tab. Separate from `selectedCommitHash` (History's) so
   *  neither clobbers the other. Reset when the compare branch changes — a commit from one
   *  branch's compare list may not exist in another's. */
  compareCommitHash: string | null;
  commitTitle: string;
  commitBody: string;
  /** Co-authors credited on the next commit (Co-authored-by trailers). */
  commitCoAuthors: CommitAuthor[];
  generating: boolean;
  /** Whether the current commit draft was produced by AI generation. */
  commitAiGenerated: boolean;
  /** Hash of the commit being amended, or null for a normal commit. */
  amendingHash: string | null;
  /** The live mirror of {@link CommitDraft.amendingBranch}. */
  amendingBranch: string | null;
  /** Saved commit drafts keyed by repo+branch; survives repo/branch switches.
   *  The live commit fields above mirror the entry for `activeDraftKey`. */
  commitDrafts: Record<string, CommitDraft>;
  activeDraftKey: string | null;
  /** Draft keys a branch rename moved: captured key -> where that draft lives now.
   *  Lets a generation started before the rename recognise its own draft after it;
   *  a genuine branch switch or a repo switch clears the whole record. */
  draftKeyRemaps: Record<string, string>;
  /** In-repo Back/Forward trail, written by the recorder at the bottom of this file,
   *  by the history-aware actions (goBack, goForward, syncNavLens, setNavHiddenTabs)
   *  and by CROSS_REPO_RESET; rules live in nav-history.ts. */
  navHistory: NavHistory;
  /** Tabs whose panel does not render now (the Agent tab under Hide AI). Written only by
   *  setNavHiddenTabs; the history keeps no entry on one except the current entry. */
  navHiddenTabs: readonly RepoTab[];
  /** One-shot: the Projects panel should return to this anchor. Armed only by goBack and
   *  goForward; cleared by the panel's consume while it is the active tab, by a later
   *  restore to an entry without an anchor, by a syncNavLens re-seed and by
   *  CROSS_REPO_RESET. */
  boardReturn: BoardReturnRequest | null;
  /** Monotonic count of user navigation/selection actions; an async continuation
   *  snapshots it and strands when it moved. Bumped by every action a USER reaches that
   *  changes what is selected or where they are, overlay screens included (their opens
   *  and closes move `view`, which a landing navigation would flip out from under them);
   *  never by drafts, dialogs, toggles, navigation-owned one-shots, a reactive PRUNE of
   *  a selection the user didn't choose to drop, or an automatic correction the app
   *  performs for itself. A user action whose state lives in a COMPONENT rather than
   *  here bumps through {@link UiState.noteUserInteraction}. Every bump is synchronous at
   *  request time, transition-backed actions included, so a continuation claims its epoch
   *  BEFORE invoking a navigator and never re-reads it after. The one exception: a held
   *  cross-repo navigator's settle-time Settings re-check can bump up to the warm-up
   *  budget late, only while Settings' leave guard is registered (it asks about unsaved
   *  edits, or holds the move while a save is writing; see `openPr`'s hold). */
  interactionEpoch: number;
  /** Registered by SettingsScreen while it holds unsaved edits or a save is
   *  writing. Every navigator that can leave Settings from elsewhere consults it
   *  instead of navigating (Settings' own landings and closes are exempt; the
   *  remove-repo close and the worktree promote's landing bypass it); `resume`
   *  re-invokes the intercepted navigation with its original arguments. */
  settingsLeaveGuard: ((resume: () => void) => void) | null;
  setSettingsLeaveGuard: (guard: ((resume: () => void) => void) | null) => void;

  /** `bypassLeaveGuard` is for the worktree promote's landing only (it moves off
   *  a folder it is about to delete), never a user's gesture. `onApplied` runs
   *  inside the transition callback after the set: every call reaching that
   *  callback applies (a skipped transition still runs its update), so only a
   *  held move that Settings cancels, replaces or drops never fires it, and
   *  callers gate with `claimRepoOpen`/`repoOpenWatermark` before calling. It
   *  never bumps the epoch; the request's bump counted the move. */
  openRepo: (
    info: RepoInfo,
    opts?: {
      bypassLeaveGuard?: boolean;
      tab?: RepoTab;
      onApplied?: () => void;
      documentId?: string;
      /** View state transferred by the previous owner of this exact checkout. */
      returningRepository?: RepositoryDocument;
      /** Restore window-owned state only when the handoff actually lands. */
      beforeSelect?: () => void;
      closeDocumentId?: string;
      stillValid?: (epoch: number) => boolean;
    },
  ) => void;
  closeRepo: () => void;
  /** `closeRepo` that Settings' leave guard never holds, for the
   *  remove-open-repository close alone: it stops status polling before the
   *  repository is removed (and its folder trashed, when asked). */
  closeRepoUnguarded: () => void;
  /** Open a repo (if not already open) and select a PR — used by a notification
   *  row's click-through. `section` is the sub-tab to land on, or null to leave
   *  whichever tab the user is on. One atomic update so the landing target
   *  survives openRepo's own reset. */
  openPr: (target: {
    document?: MrDocument;
    closeDocumentId?: string;
    /** The detached owner transferring this document back to the main window. */
    returningWindowLabel?: string;
    kind: "remote" | "local";
    repoPath: string;
    repoName: string;
    ref: string;
    section: PrSection | null;
    /** Review to scroll to once the PR's details land; omitted/null = none. */
    reviewId?: string | null;
    /** Store-external state this navigation depends on, run inside the SAME
     *  view-transition callback as the selection, and only when the landing
     *  applies: a caller's repo-lens write, or the board's opener ref that the
     *  history's anchor read takes. With View Transitions the callback runs in a
     *  later task, crossfaded or not, so a lens write made outside it would pair
     *  the new lens with the old PR number and fetch a pair never selected. A
     *  {@link UiState.noteUserInteraction} it makes is dropped: this navigation's
     *  request-time bump covers it, and a late one would retire a newer action. */
    beforeSelect?: () => void;
    /** Re-check for the deferred-apply window, run FIRST inside the transition
     *  callback: an async caller's validity can lapse between scheduling and applying,
     *  and `false` abandons the whole landing. The argument is the epoch THIS
     *  navigation's own bump produced, so an {@link UiState.interactionEpoch} test is
     *  correct only against it — against any snapshot taken before the call, the
     *  request-time bump makes the check always refuse. */
    stillValid?: (epochAtRequest: number) => boolean;
    /** Side effect that counts only if this landing applies (a read-mark), run
     *  inside the transition callback after `stillValid` passed, `beforeSelect`
     *  ran and the set applied: a refused landing, a cross-repo one superseded
     *  during its warm-up, or a move Settings held and then cancelled, replaced
     *  or dropped, never fires it. It never bumps the epoch; the request's bump
     *  counted the move. */
    onApplied?: () => void;
  }) => void;
  /** Resolve the checkout first so number-only MR links land in a Review tab. */
  openRepoReview: (
    target: Parameters<UiState["openPr"]>[0] & {
      title?: string;
      expectGitLab?: boolean;
    },
  ) => Promise<void>;
  /** Open a repo (if not already open) and select one of its issues — the
   *  cross-repo path the work inbox navigates by. ONE atomic update: a repo
   *  switch landing apart from its selection pairs the new repo with the old
   *  selection, and fetches an issue the user never picked. */
  openIssue: (target: {
    repoPath: string;
    repoName: string;
    number: number;
    /** Store-external state this navigation depends on, run inside the SAME
     *  view-transition callback as the selection (openPr's field of the same
     *  name carries the full rationale). */
    beforeSelect?: () => void;
    /** Deferred-apply re-check; openPr's field of the same name carries the contract. */
    stillValid?: (epochAtRequest: number) => boolean;
  }) => void;
  /** Open a repo (if not already) and land on a workflow run in the Actions tab —
   *  used by a notification's click-through. Atomic, like openPr. */
  openRun: (target: {
    repoPath: string;
    repoName: string;
    runId: number;
    /** Deferred-apply re-check; openPr's field of the same name carries the contract. */
    stillValid?: (epochAtRequest: number) => boolean;
    /** Landing side effect; openPr's field of the same name carries the contract. */
    onApplied?: () => void;
  }) => void;
  /** Open a repo (if not already) and land on its Agent tab. Atomic. */
  openAgentTab: (target: {
    repoPath: string;
    repoName: string;
    /** Deferred-apply re-check; openPr's field of the same name carries the contract. */
    stillValid?: (epochAtRequest: number) => boolean;
    /** Landing side effect; openPr's field of the same name carries the contract. */
    onApplied?: () => void;
  }) => void;
  /** Open a repo (if not already) and, when `tab` is given, land on that tab;
   *  otherwise the current tab stands. Atomic. Unlike openRepo, staying in the
   *  same repo resets nothing. */
  openRepoView: (target: {
    repoPath: string;
    repoName: string;
    tab?: RepoTab;
    /** Deferred-apply re-check; openPr's field of the same name carries the contract. */
    stillValid?: (epochAtRequest: number) => boolean;
    /** Landing side effect; openPr's field of the same name carries the contract. */
    onApplied?: () => void;
  }) => void;
  /** Jump to a commit in the History tab (e.g. from the blame gutter). ONE atomic set of
   *  `repoTab` + `selectedCommitHash` — a follow-up `set()` gets clobbered by the deferred
   *  transition sets elsewhere. Pass the full 40-char hash; CommitDetailView fetches by
   *  hash, so any reachable commit resolves even if history hasn't paged that far. */
  openCommit: (hash: string) => void;
  openSettings: (target?: SettingsTarget) => void;
  clearSettingsTarget: () => void;
  selectSettingsPanel: (panel: SettingsPanel) => void;
  requestCloseSettingsTab: () => void;
  /** Navigate to Settings → MCP servers and open the registry browser, atomically. */
  openMcpBrowse: () => void;
  setMcpBrowseOpen: (open: boolean) => void;
  setActivityOpen: (open: boolean) => void;
  toggleActivity: () => void;
  /** Open the global ReconnectDialog for a forge sign-in. */
  openReconnect: (target: ReconnectTarget) => void;
  closeReconnect: () => void;
  /** Dismiss the token-expiry notice for `key` (session-scoped, not persisted). */
  dismissExpiryNotice: (key: string) => void;
  /** Record / forget that a PR's merge went into the forge's merge queue. */
  markMergeQueued: (key: string) => void;
  clearMergeQueued: (key: string) => void;
  closeSettings: () => void;
  openHelp: () => void;
  closeHelp: () => void;
  openExplore: () => void;
  closeExplore: () => void;
  openMyWork: (transfer?: {
    id: string;
    kind?: "mr" | "repository";
    stillValid: () => boolean;
    onApplied: () => void;
  }) => void;
  closeMyWork: () => void;
  setRepoTab: (tab: RepoTab) => void;
  setCompareBranch: (branch: string | null) => void;
  /** `setCompareBranch` for the panel's own default, picked when the target is
   *  unset or no longer offered (deleted, archived, checked out): an automatic
   *  correction, so it never advances {@link UiState.interactionEpoch}. */
  defaultCompareBranch: (branch: string) => void;
  selectPr: (pr: SelectedPr | null) => void;
  /** Drop the REMOTE PR and issue selections (with the PR's one-shot reveal and
   *  align) in one set: the prune a lens flip runs, never a user's pick, so it
   *  never advances {@link UiState.interactionEpoch}. */
  clearRemoteSelections: () => void;
  /** `selectPr` that also arms `pendingPrAlign`, for a pick made off the list: the
   *  list's state tab can't contain every PR a view or body links to, so
   *  the panel resolves the chosen PR's real state and aligns the tab to it. */
  selectPrWithAlign: (pr: SelectedPr) => void;
  setPendingPrSection: (section: PrSection | null) => void;
  setPendingReviewId: (reviewId: string | null) => void;
  /** Retire the pending tab align (consumed, or overridden by an explicit tab pick). */
  clearPendingPrAlign: () => void;
  selectIssue: (issue: SelectedIssue | null) => void;
  selectDiscussion: (discussion: { number: number } | null) => void;
  setPendingIssueDraft: (
    draft: { title: string; body: string; labels?: string[] } | null,
  ) => void;
  /** Switch to the create's tab and flag its panel to open the dialog. */
  requestCreate: (kind: CreateKind) => void;
  clearPendingCreate: () => void;
  /** Open the hoisted create-local-PR dialog, optionally seeding its branches. */
  openLocalPrCreate: (seeds?: {
    defaultHead?: string;
    defaultBase?: string;
  }) => void;
  closeLocalPrCreate: () => void;
  /** Open / close the hoisted pop-out commit dialog. */
  openCommitDialog: () => void;
  closeCommitDialog: () => void;
  selectRun: (id: number | null) => void;
  selectFinding: (finding: SelectedFinding | null) => void;
  setFindingsLimits: (limits: FindingsLimits) => void;
  /** Ask whichever surface owns the Repository Settings dialog to open it at
   *  `section`, for the repo `repoPath` names. Cleared by that surface as it
   *  opens (one-shot). */
  requestRepoSettings: (
    section: "security" | "general",
    repoPath: string,
  ) => void;
  clearRepoSettingsRequest: () => void;
  selectTag: (tag: { tag: string } | null) => void;
  setSelectedTodo: (
    todo: {
      path: string;
      line: number;
      marker: string;
      text: string;
    } | null,
  ) => void;
  selectFile: (file: SelectedFile | null) => void;
  /** Drop the file selection because the file is GONE (a reactive prune against fresh
   *  status), not because the user chose to. The non-bumping route: a background poll
   *  must not advance {@link UiState.interactionEpoch} and strand a click's continuation. */
  clearSelectedFile: () => void;
  /** Replace the selection because the selected file LEFT its section and a
   *  successor should show (the Changes advance) — a reactive pick against fresh
   *  status, not a user action, so like {@link clearSelectedFile} it never bumps
   *  {@link UiState.interactionEpoch}. */
  advanceSelectedFile: (file: SelectedFile) => void;
  /** Advance {@link UiState.interactionEpoch} for a USER action whose state lives in a
   *  component rather than this store — a panel-local tab pick is still "where the user
   *  is". Call it BEFORE the local set, so a continuation strands before it can land.
   *  A no-op inside a navigator's `beforeSelect`, whose request-time bump covers it. */
  noteUserInteraction: () => void;
  selectCommit: (hash: string | null) => void;
  /** Drop the History selection because its commit left this branch's history (an
   *  undo removed it), not because the user chose to. A prune, so it never bumps
   *  {@link UiState.interactionEpoch}: a pending amend landing must not strand. */
  clearSelectedCommit: () => void;
  /** Move the History selection onto a rewrite's new commit after its await lands (the
   *  edit-dates continuation). A landing, not a user action, so it never bumps
   *  {@link UiState.interactionEpoch}: a late bump would retire a newer action's continuation. */
  landSelectedCommit: (hash: string) => void;
  selectCompareCommit: (hash: string | null) => void;
  setCommitDraft: (title: string, body: string) => void;
  setCommitTitle: (title: string) => void;
  setCommitBody: (body: string) => void;
  setCommitCoAuthors: (coAuthors: CommitAuthor[]) => void;
  clearCommitDraft: () => void;
  /** Restore a snapshot for the draft `key` it belonged to (into `commitDrafts[key]`, and
   *  into the live fields only if that key is still active). Undoes an optimistic clear when
   *  a commit fails — `key` is captured at submit, so a mid-commit branch switch can't
   *  restore to the wrong branch. */
  restoreCommitDraft: (draft: CommitDraft, key: string | null) => void;
  setGenerating: (generating: boolean) => void;
  setCommitAiGenerated: (generated: boolean) => void;
  /** Ends amend mode, oid and branch pins together; amend mode starts only through
   *  {@link UiState.landAmend}, which takes both pins. */
  clearAmending: () => void;
  /** Lands an amend on the Changes tab: the commit's message and amend mode in ONE
   *  set. It never bumps {@link UiState.interactionEpoch}: it runs after the commit
   *  lookup's await, so the amend's request bumped instead (see useAmendCommit). */
  landAmend: (
    hash: string,
    branch: string | null,
    title: string,
    body: string,
  ) => void;
  /** Point the live commit fields at `key`'s saved draft (load on repo/branch
   *  switch). The previous draft is already mirrored in `commitDrafts`. */
  loadCommitDraft: (key: string) => void;
  /** Carry a commit draft across a branch rename: moves its `commitDrafts` entry
   *  and, when the renamed branch owns the live fields, retargets `activeDraftKey`.
   *  Always records the old -> new remap so consumers holding the old key (the
   *  generation guard, a `restoreCommitDraft` deferred behind a commit) resolve
   *  to the renamed draft — key identity, not stream survival: a poll that flips
   *  the key first has already cancelled an in-flight generation's next chunk. */
  migrateCommitDraft: (
    repoPath: string,
    fromBranch: string,
    toBranch: string,
  ) => void;
  /** One step through {@link UiState.navHistory}: a single set that bumps the epoch
   *  once. An empty direction, or any view but the repo, performs no set at all. */
  goBack: () => void;
  goForward: () => void;
  /** Marks the NEXT ui-store change as a link hop; call it on the line immediately
   *  before the select it describes. The mark dies with its task. The selecting
   *  navigators (openPr, openIssue, openRun, openCommit) mark their own landing, and a
   *  tab-only one needs no mark since a tab change always pushes, so a caller never
   *  marks before a navigator. */
  markLinkHop: () => void;
  /** Brings the history's lens stamp in step with the live lens of `repoPath`, re-seeding
   *  at the current location on a mismatch. Never bumps the epoch. */
  syncNavLens: (repoPath: string, lens: RemoteLens) => void;
  /** Records which tabs do not render and prunes their entries. Never bumps. */
  setNavHiddenTabs: (tabs: readonly RepoTab[]) => void;
  clearBoardReturn: () => void;
}

/** Starts the repo-shell warm-up for `root` and claims the open;
 *  `stillCurrent` fails once a newer open or any navigation arrived. */
export type RepoShellWarmup = (root: string) => {
  settled: Promise<void>;
  stillCurrent: () => boolean;
};

// Injected rather than imported: the warm-up and the open claims live in
// src/features/repository, and src/lib never imports from src/features.
let repoShellWarmup: RepoShellWarmup | null = null;

/** Installs the warm-up every cross-repo landing holds on. Replaces any earlier
 *  one, so a module re-evaluated by HMR re-registers cleanly. */
export function registerRepoShellWarmup(fn: RepoShellWarmup): void {
  repoShellWarmup = fn;
}

/** The registered warm-up for `root`, or null before registration —
 *  callers land immediately then (fail open). */
export function claimWarmRepoShell(
  root: string,
): ReturnType<RepoShellWarmup> | null {
  return repoShellWarmup ? repoShellWarmup(root) : null;
}

export const useUiStore = create<UiState>()((set, get) => {
  type DraftFieldsPatch = Partial<{
    commitTitle: string;
    commitBody: string;
    commitCoAuthors: CommitAuthor[];
    commitAiGenerated: boolean;
    amendingHash: string | null;
    amendingBranch: string | null;
  }>;
  // Mirror the live commit-draft fields into commitDrafts[activeDraftKey] on
  // every edit so a draft survives repo/branch switches; empty drafts are
  // pruned so the map doesn't accumulate blanks.
  const draftFieldsPatch = (
    s: UiState,
    patch: DraftFieldsPatch,
  ): Partial<UiState> => {
    const next = {
      commitTitle: s.commitTitle,
      commitBody: s.commitBody,
      commitCoAuthors: s.commitCoAuthors,
      commitAiGenerated: s.commitAiGenerated,
      amendingHash: s.amendingHash,
      amendingBranch: s.amendingBranch,
      ...patch,
    };
    const result: Partial<UiState> = { ...patch };
    if (s.activeDraftKey) {
      const draft: CommitDraft = {
        title: next.commitTitle,
        body: next.commitBody,
        coAuthors: next.commitCoAuthors,
        aiGenerated: next.commitAiGenerated,
        amendingHash: next.amendingHash,
        amendingBranch: next.amendingBranch,
      };
      const drafts = { ...s.commitDrafts };
      if (isEmptyDraft(draft)) delete drafts[s.activeDraftKey];
      else drafts[s.activeDraftKey] = draft;
      result.commitDrafts = drafts;
    }
    return result;
  };
  const setDraftFields = (patch: DraftFieldsPatch) =>
    set((s) => draftFieldsPatch(s, patch));

  // Advance the epoch NOW, ahead of a transition-backed navigation's scheduling:
  // with View Transitions, startViewTransition applies its patch in a later task
  // (under a crossfade, or without animation after any pending transition's
  // update; only reduced motion or a missing API applies it synchronously), so an
  // epoch riding inside the callback would land after a settling continuation's
  // guard had passed.
  // Safe outside the transition — the epoch has no visual subscribers, so this set
  // can't disturb the snapshot the transition captures. Returns the value it produced,
  // which a navigator hands to `stillValid` as the only epoch its re-check can compare
  // against (read back via `get()`: `set` applies synchronously, and that is how the
  // rest of this store reads fresh state).
  const bumpEpochNow = (): number => {
    set((s) => ({ interactionEpoch: s.interactionEpoch + 1 }));
    return get().interactionEpoch;
  };

  // The repo-view navigators (openRepo, openPr, openIssue, openRun, openAgentTab,
  // openRepoView) crossfade only when they change the top-level view: a
  // repo→repo swap or an in-repo landing skips the animation, since a crossfade
  // there double-exposes two differently laid-out headers. Read at REQUEST time.
  const repoViewMotion = () => ({ animate: get().view !== "repo" });

  // Hands a move off a dirty or saving Settings to its guard. Bumps for the
  // request first, so an older continuation (a claimed repo open) retires and
  // any hold carries this request's epoch; resume rules live in requestLeave.
  const interceptSettingsLeave = (resume: () => void): boolean => {
    const { view, settingsLeaveGuard } = get();
    if (view !== "settings" || settingsLeaveGuard === null) return false;
    bumpEpochNow();
    settingsLeaveGuard(resume);
    return true;
  };

  // Set while a navigator runs its caller's `beforeSelect`. That navigator bumped
  // at request time, so a note requested here (a lens switch's) is already
  // covered, and landing it now would retire a newer action claimed before the
  // callback ran, such as a pending repo open.
  let inBeforeSelect = false;
  const runBeforeSelect = (beforeSelect: (() => void) | undefined) => {
    if (!beforeSelect) return;
    // Restored, not cleared: a navigator applied synchronously from inside a
    // `beforeSelect` (reduced motion, no API) must not end the outer run early.
    const outer = inBeforeSelect;
    inBeforeSelect = true;
    try {
      beforeSelect();
    } finally {
      inBeforeSelect = outer;
    }
  };

  // History-aware writers commit their location and saved repository view in
  // one notification; the recorder must not need a follow-up snapshot write.
  const withRepositoryView = (s: UiState, patch: Partial<UiState>) => ({
    ...patch,
    workDocuments: rememberRepositoryDocument({ ...s, ...patch }),
  });

  // One plain set, not a transition: a restore changes no top-level view. The view is
  // tested with an early return so this body never spells a view key (the leave-guard
  // scan classes any member that does as a view writer).
  const restoreNav = (delta: -1 | 1) => {
    const s = get();
    if (s.view !== "repo") return;
    const step = restoreStep(s, delta, readNavAnchor);
    if (step === null) return;
    const epoch = s.interactionEpoch + 1;
    set(
      withRepositoryView(s, {
        ...step.patch,
        navHistory: step.navHistory,
        interactionEpoch: epoch,
        boardReturn: step.anchor ? { anchor: step.anchor, epoch } : null,
      }),
    );
  };

  return {
    view: "mywork",
    previousView: "mywork",
    workDocuments: { documents: [], activeId: null },
    workDocumentConnection: null,
    clearWorkDocumentConnection: () => set({ workDocumentConnection: null }),
    workCategory: "mine",
    setWorkCategory: (category) => {
      bumpEpochNow();
      set({ workCategory: category });
    },
    updateWorkDocument: (id, patch) =>
      set((s) =>
        !s.workDocuments.documents.some(
          (doc) =>
            documentId(doc) === id &&
            Object.entries(patch).some(
              ([key, value]) => doc[key as keyof MrDocument] !== value,
            ),
        )
          ? s
          : {
              workDocuments: {
                ...s.workDocuments,
                documents: s.workDocuments.documents.map((doc) =>
                  documentId(doc) === id ? { ...doc, ...patch } : doc,
                ),
              },
            },
      ),
    openRepositories: () => {
      if (interceptSettingsLeave(() => get().openRepositories())) return;
      if (forwardRepoWindowNavigation({ kind: "repositories" })) return;
      bumpEpochNow();
      startViewTransition(() =>
        set({
          view: "welcome",
          previousView: "welcome",
          workDocuments: { ...get().workDocuments, activeId: null },
        }),
      );
    },
    repositorySourceFocus: null,
    openRepositorySource: (document) => {
      const snapshot = document.sourceSnapshot;
      if (
        !snapshot ||
        !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(snapshot.commit) ||
        !Number.isSafeInteger(snapshot.line) ||
        snapshot.line < 1
      )
        return;
      if (interceptSettingsLeave(() => get().openRepositorySource(document)))
        return;
      const id = repositoryDocumentId(document);
      set((state) => {
        const next = openRepositoryDocument(state.workDocuments, document);
        const epoch = state.interactionEpoch + 1;
        return {
          interactionEpoch: epoch,
          repositorySourceFocus: { id, epoch },
          workDocuments: { ...next, activeId: state.workDocuments.activeId },
        };
      });
    },
    activateWorkDocument: async (target, closeDocumentId) => {
      if (
        interceptSettingsLeave(() =>
          get().activateWorkDocument(target, closeDocumentId),
        )
      )
        return;
      const id = typeof target === "string" ? target : documentId(target);
      const repository = get().workDocuments.repositories?.find(
        (entry) => repositoryDocumentId(entry) === id,
      );
      if (repository?.sourceSnapshot) {
        get().openRepositorySource(repository);
        if (closeDocumentId && closeDocumentId !== id)
          set((state) => ({
            workDocuments: closeDocument(state.workDocuments, closeDocumentId),
          }));
        return;
      }
      if (
        focusedRepositorySource(get()) &&
        (focusedWorkDocument(get()) ?? focusedRepositoryDocument(get())) === id
      ) {
        bumpEpochNow();
        return;
      }
      if (repository) {
        bumpEpochNow();
        const claimed = claimRepoOpen();
        try {
          const info = await validateRepo(repository.repoPath);
          if (!claimed()) return;
          if (repositoryDocumentId({ repoPath: info.root }) !== id)
            throw new Error(
              "This checkout now resolves to another repository.",
            );
          get().openRepo(info, {
            documentId: id,
            closeDocumentId,
            stillValid: (epoch) =>
              get().interactionEpoch === epoch &&
              get().workDocuments.repositories?.some(
                (entry) => repositoryDocumentId(entry) === id,
              ) === true,
          });
        } catch (error) {
          if (claimed()) toastError(error);
        }
        return;
      }
      const existing = get().workDocuments.documents.find(
        (d) => documentId(d) === id,
      );
      const doc = existing ?? (typeof target === "string" ? undefined : target);
      if (!doc) return;
      bumpEpochNow();
      const claimed = claimRepoOpen();
      try {
        if (!doc.repoPath) throw new Error("MR checkout is not connected");
        await validateRepo(doc.repoPath);
        const origin = await repoOriginPath(doc.repoPath);
        if (!claimed()) return;
        if (
          (origin.authority || origin.host).toLowerCase() !==
            doc.host.toLowerCase() ||
          origin.path.toLowerCase() !== doc.repoFullName.toLowerCase() ||
          origin.provider !== "gitlab"
        )
          throw new Error("MR checkout origin changed");
      } catch {
        if (!claimed()) return;
        get().openMyWork();
        set({ workDocumentConnection: { document: doc, closeDocumentId } });
        return;
      }
      get().openPr({
        kind: "remote",
        ref: String(doc.number),
        repoPath: doc.repoPath,
        repoName: doc.repoName,
        section: doc.section ?? null,
        document: doc,
        closeDocumentId,
        stillValid: (epoch) =>
          get().interactionEpoch === epoch &&
          (!existing ||
            get().workDocuments.documents.some(
              (entry) => documentId(entry) === id,
            )),
      });
    },
    closeWorkDocument: (id) => {
      if (interceptSettingsLeave(() => get().closeWorkDocument(id))) return;
      const state = get();
      const next = closeDocument(state.workDocuments, id);
      if (
        state.workDocuments.repositories?.some(
          (doc) => doc.sourceSnapshot && repositoryDocumentId(doc) === id,
        )
      ) {
        set({ workDocuments: next });
        return;
      }
      const focusedDocument =
        focusedWorkDocument(state) ?? focusedRepositoryDocument(state);
      if (focusedDocument !== id) {
        bumpEpochNow();
        set({
          workDocuments:
            state.view === "repo" && focusedDocument === null
              ? { ...next, activeId: null }
              : next,
        });
        return;
      }
      const tab = workDocumentTabs(next).find(
        (entry) => entry.id === next.activeId,
      );
      if (tab) {
        void get().activateWorkDocument(tab.id, id);
        return;
      }
      bumpEpochNow();
      startViewTransition(() =>
        set({
          view: "mywork",
          previousView: "mywork",
          workDocuments: closeDocument(get().workDocuments, id),
        }),
      );
    },
    settingsTarget: null,
    settingsTabOpen: false,
    settingsPanel: "general",
    mcpBrowseOpen: false,
    activityOpen: false,
    reconnectTarget: null,
    dismissedExpiryNotices: new Set<string>(),
    queuedMerges: {},
    repoPath: null,
    repoName: null,
    repoTab: "changes",
    compareBranch: null,
    selectedPr: null,
    pendingPrSection: null,
    pendingReviewId: null,
    pendingPrAlign: false,
    selectedIssue: null,
    selectedDiscussion: null,
    pendingIssueDraft: null,
    pendingCreate: null,
    localPrCreate: null,
    commitDialogOpen: false,
    selectedRunId: null,
    selectedFinding: null,
    findingsLimits: DEFAULT_FINDINGS_LIMITS,
    repoSettingsRequest: null,
    selectedTag: null,
    selectedTodo: null,
    selectedFile: null,
    selectedCommitHash: null,
    compareCommitHash: null,
    commitTitle: "",
    commitBody: "",
    commitCoAuthors: [],
    generating: false,
    commitAiGenerated: false,
    amendingHash: null,
    amendingBranch: null,
    commitDrafts: {},
    activeDraftKey: null,
    draftKeyRemaps: {},
    navHistory: EMPTY_NAV_HISTORY,
    navHiddenTabs: [],
    boardReturn: null,
    interactionEpoch: 0,
    settingsLeaveGuard: null,
    setSettingsLeaveGuard: (guard) => set({ settingsLeaveGuard: guard }),

    openRepo: (info, opts) => {
      if (
        !opts?.bypassLeaveGuard &&
        interceptSettingsLeave(() => get().openRepo(info, opts))
      )
        return;
      const epochAtRequest = bumpEpochNow();
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          if (opts?.stillValid?.(epochAtRequest) === false) return;
          const id = repositoryDocumentId({ repoPath: info.root });
          const acknowledgeDetachedOpen = opts?.onApplied;
          if (
            !opts?.returningRepository &&
            interceptRepoWindowOpen(id, opts?.tab, () => {
              if (
                get().interactionEpoch === epochAtRequest &&
                opts?.stillValid?.(epochAtRequest) !== false
              )
                acknowledgeDetachedOpen?.();
            })
          ) {
            forwardRepoWindowNavigation({
              kind: "checkout",
              path: info.root,
              tab: opts?.tab,
            });
            return;
          }
          const handedOff = opts?.returningRepository;
          if (handedOff && repositoryDocumentId(handedOff) !== id) return;
          const saved =
            handedOff ??
            get().workDocuments.repositories?.find(
              (entry) => repositoryDocumentId(entry) === id,
            );
          const savedLocation = saved?.viewState;
          const repoTab = opts?.tab ?? savedLocation?.repoTab ?? "changes";
          const location = savedLocation && {
            ...savedLocation,
            repoTab,
            navHistory: pruneHiddenTabs(
              savedLocation.navHistory,
              get().navHiddenTabs,
            ),
          };
          opts?.beforeSelect?.();
          set({
            ...CROSS_REPO_RESET,
            ...location,
            view: "repo",
            previousView: "repo",
            repoPath: info.root,
            repoName: info.name,
            repoTab,
            workDocuments: openRepositoryDocument(
              opts?.closeDocumentId
                ? closeDocument(get().workDocuments, opts.closeDocumentId)
                : get().workDocuments,
              {
                ...saved,
                repoPath: info.root,
                repoName: info.name,
                viewState: location,
              },
            ),
          });
          opts?.onApplied?.();
        }, motion);
      const warm =
        opts?.documentId && get().repoPath !== info.root
          ? claimWarmRepoShell(info.root)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        if (opts?.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openRepo(info, opts))) return;
        land();
      });
    },
    closeRepo: () => {
      if (interceptSettingsLeave(() => get().closeRepo())) return;
      if (forwardRepoWindowNavigation({ kind: "repositories" })) return;
      get().closeRepoUnguarded();
    },
    closeRepoUnguarded: () => {
      bumpEpochNow();
      startViewTransition(() =>
        set({
          view: "mywork",
          previousView: "mywork",
          workDocuments: { ...get().workDocuments, activeId: null },
          repoPath: null,
          repoName: null,
          repoTab: "changes",
          ...CROSS_REPO_RESET,
        }),
      );
    },
    openRepoReview: async (target) => {
      if (interceptSettingsLeave(() => get().openRepoReview(target))) return;
      if (target.kind === "local" || target.document) {
        get().openPr(target);
        return;
      }
      const claimed = claimRepoOpen();
      try {
        const origin = await repoOriginPath(target.repoPath);
        if (!claimed()) return;
        if (origin?.provider === "gitlab" || target.expectGitLab) {
          const document = gitLabReviewDocument(origin, target);
          if (!document)
            throw new Error("Could not identify this GitLab merge request.");
          const existing = get().workDocuments.documents.find(
            (entry) => documentId(entry) === documentId(document),
          );
          get().openPr({ ...target, document: existing ?? document });
          return;
        }
        get().openPr(target);
      } catch (error) {
        if (claimed()) toastError(error);
      }
    },
    openPr: (target) => {
      if (interceptSettingsLeave(() => get().openPr(target))) return;
      const epochAtRequest = bumpEpochNow();
      // Read at request time (repoViewMotion), so a warm-up hold can't move it.
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          // Nothing lands once the caller says the request has lapsed: the patch below
          // can apply in a later task, so its preconditions are re-checked here, not
          // at request time. The caller gets this navigation's own epoch to compare
          // against.
          if (target.stillValid?.(epochAtRequest) === false) return;
          if (
            target.kind === "remote" &&
            target.document &&
            forwardRepoWindowNavigation({
              kind: "review",
              path: target.repoPath,
              number: Number(target.ref),
              section: target.section,
            })
          )
            return;
          if (
            target.document &&
            focusDetachedReview(
              documentId(target.document),
              target.returningWindowLabel,
              target.section === null && !target.reviewId && !target.onApplied
                ? undefined
                : {
                    section: target.section,
                    reviewId: target.reviewId ?? null,
                    isCurrent: () =>
                      get().interactionEpoch === epochAtRequest &&
                      target.stillValid?.(epochAtRequest) !== false,
                    onApplied: target.onApplied,
                  },
            )
          )
            return;
          // Before the set, inside this callback: react-query updates an
          // observer's result synchronously, so the flush below renders the
          // caller's write and this selection in one pass.
          runBeforeSelect(target.beforeSelect);
          const switchingRepo = get().repoPath !== target.repoPath;
          // After `beforeSelect`, which can write the store and would spend the mark.
          armLinkHop();
          set({
            view: "repo",
            previousView: "repo",
            repoPath: target.repoPath,
            repoName: target.repoName,
            repoTab: "pulls",
            workDocuments: target.document
              ? openDocument(
                  target.closeDocumentId
                    ? closeDocument(get().workDocuments, target.closeDocumentId)
                    : get().workDocuments,
                  {
                    ...target.document,
                    repoPath: target.repoPath,
                    repoName: target.repoName,
                    number: Number(target.ref),
                  },
                )
              : {
                  ...get().workDocuments,
                  activeId: get().workDocuments.repositories?.find(
                    (entry) =>
                      repositoryDocumentId(entry) ===
                      repositoryDocumentId({ repoPath: target.repoPath }),
                  )
                    ? repositoryDocumentId({ repoPath: target.repoPath })
                    : null,
                },
            // Switching repos clears the rest the way openRepo does; staying in
            // the same repo keeps your other selections and just retargets the PR.
            // The explicit PR keys come AFTER the spread so it can't null them.
            ...(switchingRepo ? CROSS_REPO_RESET : {}),
            selectedPr: { kind: target.kind, id: target.ref },
            pendingPrSection: target.section,
            // In THIS set, not a follow-up one: a second set() would be clobbered
            // (see openCommit's note), and the reveal target must land with the
            // selection it belongs to.
            pendingReviewId: target.reviewId ?? null,
            // The list's state tab can't contain every PR a navigation opens —
            // arm the align here, where the selection lands, and let the panel resolve
            // the PR's real state.
            pendingPrAlign: true,
          });
          target.onApplied?.();
        }, motion);
      // A cross-repo jump holds on the new repo's shell warm-up, as a picked
      // open does, and yields to any newer open or navigation; a same-repo jump
      // (or one made before a warm-up is registered) lands now, unchanged.
      const warm =
        get().repoPath !== target.repoPath
          ? claimWarmRepoShell(target.repoPath)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        // A jump its caller retired (`stillValid`) yields first, silently.
        // Settings' guard can be registered during the hold without a bump, so
        // re-check before leaving; the resume re-requests this jump. That bump
        // is the epoch contract's one late bump, made only while Settings' guard
        // is registered: a later action that snapshotted the epoch without
        // bumping or claiming is dropped.
        if (target.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openPr(target))) return;
        land();
      });
    },
    openIssue: (target) => {
      if (interceptSettingsLeave(() => get().openIssue(target))) return;
      const epochAtRequest = bumpEpochNow();
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          if (target.stillValid?.(epochAtRequest) === false) return;
          runBeforeSelect(target.beforeSelect);
          const switchingRepo = get().repoPath !== target.repoPath;
          armLinkHop();
          set({
            view: "repo",
            previousView: "repo",
            repoPath: target.repoPath,
            repoName: target.repoName,
            repoTab: "issues",
            // Switching repos clears the rest the way openRepo does; the issue
            // comes AFTER the spread so the reset can't null the very selection
            // this navigation is landing on.
            ...(switchingRepo ? CROSS_REPO_RESET : {}),
            selectedIssue: { kind: "remote", id: String(target.number) },
          });
        }, motion);
      // Held across repos like openPr, which carries the rationale.
      const warm =
        get().repoPath !== target.repoPath
          ? claimWarmRepoShell(target.repoPath)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        if (target.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openIssue(target))) return;
        land();
      });
    },
    openRun: (target) => {
      if (interceptSettingsLeave(() => get().openRun(target))) return;
      const epochAtRequest = bumpEpochNow();
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          if (target.stillValid?.(epochAtRequest) === false) return;
          const switchingRepo = get().repoPath !== target.repoPath;
          armLinkHop();
          set({
            view: "repo",
            previousView: "repo",
            repoPath: target.repoPath,
            repoName: target.repoName,
            repoTab: "actions",
            ...(switchingRepo ? CROSS_REPO_RESET : {}),
            // After the reset (which nulls it) so the run stays selected.
            selectedRunId: target.runId,
          });
          target.onApplied?.();
        }, motion);
      // Held across repos like openPr, which carries the rationale.
      const warm =
        get().repoPath !== target.repoPath
          ? claimWarmRepoShell(target.repoPath)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        if (target.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openRun(target))) return;
        land();
      });
    },
    openAgentTab: (target) => {
      if (interceptSettingsLeave(() => get().openAgentTab(target))) return;
      const epochAtRequest = bumpEpochNow();
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          if (target.stillValid?.(epochAtRequest) === false) return;
          const switchingRepo = get().repoPath !== target.repoPath;
          set({
            view: "repo",
            previousView: "repo",
            repoPath: target.repoPath,
            repoName: target.repoName,
            repoTab: "agent",
            ...(switchingRepo ? CROSS_REPO_RESET : {}),
          });
          target.onApplied?.();
        }, motion);
      // Held across repos like openPr, which carries the rationale.
      const warm =
        get().repoPath !== target.repoPath
          ? claimWarmRepoShell(target.repoPath)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        if (target.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openAgentTab(target))) return;
        land();
      });
    },
    openRepoView: (target) => {
      if (interceptSettingsLeave(() => get().openRepoView(target))) return;
      const epochAtRequest = bumpEpochNow();
      const motion = repoViewMotion();
      const land = () =>
        startViewTransition(() => {
          if (target.stillValid?.(epochAtRequest) === false) return;
          const switchingRepo = get().repoPath !== target.repoPath;
          set({
            view: "repo",
            previousView: "repo",
            repoPath: target.repoPath,
            repoName: target.repoName,
            ...(target.tab ? { repoTab: target.tab } : {}),
            ...(switchingRepo ? CROSS_REPO_RESET : {}),
          });
          target.onApplied?.();
        }, motion);
      // Held across repos like openPr, which carries the rationale.
      const warm =
        get().repoPath !== target.repoPath
          ? claimWarmRepoShell(target.repoPath)
          : null;
      if (!warm) {
        land();
        return;
      }
      holdNavigation(warm, () => {
        if (target.stillValid?.(epochAtRequest) === false) return;
        if (interceptSettingsLeave(() => get().openRepoView(target))) return;
        land();
      });
    },
    setRepoTab: (tab) =>
      set((s) => ({ repoTab: tab, interactionEpoch: s.interactionEpoch + 1 })),
    openCommit: (hash) => {
      armLinkHop();
      set((s) => ({
        repoTab: "history",
        selectedCommitHash: hash,
        interactionEpoch: s.interactionEpoch + 1,
      }));
    },
    // Atomic (a follow-up set() would be clobbered); rationale in the compareCommitHash doc.
    setCompareBranch: (branch) =>
      set((s) => ({
        compareBranch: branch,
        compareCommitHash: null,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    defaultCompareBranch: (branch) =>
      set({ compareBranch: branch, compareCommitHash: null }),
    // Clears any armed reveal AND tab align in the SAME set (openPr's atomicity):
    // both belong to the PR the notification opened, and picking another from the
    // list would leave them armed to fire on a later return to that one.
    selectPr: (pr) =>
      set((s) => ({
        selectedPr: pr,
        pendingReviewId: null,
        pendingPrAlign: false,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    clearRemoteSelections: () =>
      set((s) => ({
        ...(s.selectedPr?.kind === "remote"
          ? { selectedPr: null, pendingReviewId: null, pendingPrAlign: false }
          : {}),
        ...(s.selectedIssue?.kind === "remote" ? { selectedIssue: null } : {}),
      })),
    setPendingPrSection: (section) => set({ pendingPrSection: section }),
    setPendingReviewId: (reviewId) => set({ pendingReviewId: reviewId }),
    // selectPr plus the tab align, in ONE set: selectPr clears the flag, so a
    // follow-up arming set() would race it.
    selectPrWithAlign: (pr) =>
      set((s) => ({
        selectedPr: pr,
        pendingReviewId: null,
        pendingPrAlign: true,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    clearPendingPrAlign: () => set({ pendingPrAlign: false }),
    selectIssue: (issue) =>
      set((s) => ({
        selectedIssue: issue,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    selectDiscussion: (discussion) =>
      set((s) => ({
        selectedDiscussion: discussion,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    setPendingIssueDraft: (draft) => set({ pendingIssueDraft: draft }),
    // Bumps for the tab switch, not the one-shot: this lands the user on another tab.
    requestCreate: (kind) =>
      set((s) => ({
        repoTab: CREATE_TAB[kind],
        pendingCreate: kind,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    clearPendingCreate: () => set({ pendingCreate: null }),
    openLocalPrCreate: (seeds) => set({ localPrCreate: seeds ?? {} }),
    closeLocalPrCreate: () => set({ localPrCreate: null }),
    openCommitDialog: () => set({ commitDialogOpen: true }),
    closeCommitDialog: () => set({ commitDialogOpen: false }),
    selectRun: (id) =>
      set((s) => ({
        selectedRunId: id,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    selectFinding: (finding) =>
      set((s) => ({
        selectedFinding: finding,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    setFindingsLimits: (limits) => set({ findingsLimits: limits }),
    requestRepoSettings: (section, repoPath) =>
      set({ repoSettingsRequest: { section, repo: normPath(repoPath) } }),
    clearRepoSettingsRequest: () => set({ repoSettingsRequest: null }),
    selectTag: (tag) =>
      set((s) => ({
        selectedTag: tag,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    setSelectedTodo: (todo) =>
      set((s) => ({
        selectedTodo: todo,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    selectCommit: (hash) =>
      set((s) => ({
        selectedCommitHash: hash,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    clearSelectedCommit: () => set({ selectedCommitHash: null }),
    landSelectedCommit: (hash) => set({ selectedCommitHash: hash }),
    selectCompareCommit: (hash) =>
      set((s) => ({
        compareCommitHash: hash,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    openSettings: (target) => {
      if (forwardRepoWindowNavigation({ kind: "settings", target })) return;
      if (!target && get().view === "settings" && get().settingsTabOpen) return;
      bumpEpochNow();
      startViewTransition(() => {
        const { view } = get();
        set({
          view: "settings",
          settingsTarget: target ?? null,
          settingsTabOpen: true,
          previousView: isOverlayView(view) ? get().previousView : view,
        });
      });
    },
    clearSettingsTarget: () => set({ settingsTarget: null }),
    selectSettingsPanel: (settingsPanel) => set({ settingsPanel }),
    // One atomic update (inside the view transition) so the browse flag isn't
    // clobbered by the deferred set the transition schedules.
    openMcpBrowse: () => {
      bumpEpochNow();
      startViewTransition(() => {
        const { view } = get();
        set({
          view: "settings",
          settingsTarget: "mcp-servers",
          settingsTabOpen: true,
          mcpBrowseOpen: true,
          previousView: isOverlayView(view) ? get().previousView : view,
        });
      });
    },
    setMcpBrowseOpen: (open) => set({ mcpBrowseOpen: open }),
    setActivityOpen: (open) => set({ activityOpen: open }),
    toggleActivity: () => set((s) => ({ activityOpen: !s.activityOpen })),
    openReconnect: (target) => set({ reconnectTarget: target }),
    closeReconnect: () => set({ reconnectTarget: null }),
    dismissExpiryNotice: (key) =>
      set((s) => ({
        dismissedExpiryNotices: new Set(s.dismissedExpiryNotices).add(key),
      })),
    markMergeQueued: (key) =>
      set((s) => ({ queuedMerges: { ...s.queuedMerges, [key]: true } })),
    clearMergeQueued: (key) =>
      set((s) => {
        if (!s.queuedMerges[key]) return {};
        const { [key]: _gone, ...rest } = s.queuedMerges;
        return { queuedMerges: rest };
      }),
    requestCloseSettingsTab: () => {
      if (interceptSettingsLeave(() => get().requestCloseSettingsTab())) return;
      get().closeSettings();
    },
    closeSettings: () => {
      bumpEpochNow();
      startViewTransition(() =>
        set((state) => ({
          view: state.view === "settings" ? state.previousView : state.view,
          settingsTabOpen: false,
          settingsTarget: null,
          settingsPanel: "general",
          mcpBrowseOpen: false,
        })),
      );
    },
    openHelp: () => {
      if (interceptSettingsLeave(() => get().openHelp())) return;
      if (forwardRepoWindowNavigation({ kind: "help" })) return;
      bumpEpochNow();
      startViewTransition(() => {
        const { view } = get();
        set({
          view: "help",
          previousView: isOverlayView(view) ? get().previousView : view,
        });
      });
    },
    closeHelp: () => {
      bumpEpochNow();
      startViewTransition(() => set({ view: get().previousView }));
    },
    openExplore: () => {
      if (interceptSettingsLeave(() => get().openExplore())) return;
      bumpEpochNow();
      startViewTransition(() => {
        const { view } = get();
        set({
          view: "explore",
          previousView: isOverlayView(view) ? get().previousView : view,
        });
      });
    },
    closeExplore: () => {
      bumpEpochNow();
      startViewTransition(() => set({ view: get().previousView }));
    },
    openMyWork: (transfer) => {
      if (interceptSettingsLeave(() => get().openMyWork(transfer))) return;
      const epoch = bumpEpochNow();
      startViewTransition(() => {
        const state = get();
        if (transfer) {
          if (
            state.interactionEpoch !== epoch ||
            !transfer.stillValid() ||
            !workDocumentTabs(state.workDocuments).some(
              (tab) =>
                tab.kind === (transfer.kind ?? "mr") && tab.id === transfer.id,
            )
          )
            return;
          const workDocuments = closeDocument(state.workDocuments, transfer.id);
          if (state.workDocuments.activeId !== transfer.id) {
            // Transferring a background tab must not navigate the main window.
            set({ workDocuments });
            transfer.onApplied();
            return;
          }
          // One transition and one state update: never depend on a second
          // close action running before the first navigation has applied.
          set({
            view: "mywork",
            previousView: "mywork",
            workDocuments: { ...workDocuments, activeId: null },
          });
          transfer.onApplied();
          return;
        }
        set({
          view: "mywork",
          previousView: "mywork",
          workDocuments: { ...state.workDocuments, activeId: null },
        });
      });
    },
    closeMyWork: () => {
      bumpEpochNow();
      startViewTransition(() => set({ view: get().previousView }));
    },
    selectFile: (file) =>
      set((s) => ({
        selectedFile: file,
        interactionEpoch: s.interactionEpoch + 1,
      })),
    clearSelectedFile: () => set({ selectedFile: null }),
    advanceSelectedFile: (file) => set({ selectedFile: file }),
    noteUserInteraction: () => {
      if (!inBeforeSelect) bumpEpochNow();
    },
    setCommitDraft: (title, body) =>
      setDraftFields({ commitTitle: title, commitBody: body }),
    setCommitTitle: (title) => setDraftFields({ commitTitle: title }),
    setCommitBody: (body) => setDraftFields({ commitBody: body }),
    setCommitCoAuthors: (coAuthors) =>
      setDraftFields({ commitCoAuthors: coAuthors }),
    clearCommitDraft: () =>
      set((s) => {
        const drafts = { ...s.commitDrafts };
        if (s.activeDraftKey) delete drafts[s.activeDraftKey];
        return {
          commitTitle: "",
          commitBody: "",
          commitCoAuthors: [],
          commitAiGenerated: false,
          amendingHash: null,
          amendingBranch: null,
          commitDrafts: drafts,
        };
      }),
    restoreCommitDraft: (draft, key) =>
      set((s) => {
        // `key` is captured before the commit is awaited, so a rename landing in
        // between must restore where that draft lives now — the same identity
        // seam the generation guard resolves through.
        const target = resolveDraftKey(s.draftKeyRemaps, key);
        const result: Partial<UiState> = {};
        // The amend's branch pin follows that rename too, as migrateCommitDraft's
        // does: the emptied draft gave the rename nothing to carry.
        const restored =
          key !== null && target !== null
            ? {
                ...draft,
                amendingBranch: retargetAmendPin(
                  draft.amendingBranch,
                  s.repoPath,
                  key,
                  target,
                ),
              }
            : draft;
        // Put the message back into the draft it belonged to.
        if (target) {
          const drafts = { ...s.commitDrafts };
          if (isEmptyDraft(restored)) delete drafts[target];
          else drafts[target] = restored;
          result.commitDrafts = drafts;
        }
        // Only touch the live fields if that draft is still the active one —
        // if the user switched branches mid-commit, leave their current draft
        // alone (the restored message reappears when they switch back).
        if (s.activeDraftKey === target) {
          result.commitTitle = restored.title;
          result.commitBody = restored.body;
          result.commitCoAuthors = restored.coAuthors;
          result.commitAiGenerated = restored.aiGenerated;
          result.amendingHash = restored.amendingHash;
          result.amendingBranch = restored.amendingBranch;
        }
        return result;
      }),
    setGenerating: (generating) => set({ generating }),
    setCommitAiGenerated: (generated) =>
      setDraftFields({ commitAiGenerated: generated }),
    clearAmending: () =>
      setDraftFields({ amendingHash: null, amendingBranch: null }),
    landAmend: (hash, branch, title, body) =>
      set((s) => ({
        ...draftFieldsPatch(s, {
          commitTitle: title,
          commitBody: body,
          amendingHash: hash,
          amendingBranch: branch,
        }),
        repoTab: "changes",
      })),
    loadCommitDraft: (key) =>
      set((s) => {
        // The outgoing draft is already mirrored in commitDrafts, so just point
        // the live fields at the requested key's draft (or a blank one).
        if (key === s.activeDraftKey) return {};
        const d = s.commitDrafts[key] ?? EMPTY_COMMIT_DRAFT;
        return {
          activeDraftKey: key,
          // A real switch retires the rename record: anything it was keeping
          // alive is bound to the key we're leaving, so it can't apply here.
          draftKeyRemaps: {},
          commitTitle: d.title,
          commitBody: d.body,
          commitCoAuthors: d.coAuthors,
          commitAiGenerated: d.aiGenerated,
          amendingHash: d.amendingHash,
          amendingBranch: d.amendingBranch,
        };
      }),
    migrateCommitDraft: (repoPath, fromBranch, toBranch) =>
      set((s) => {
        const oldKey = commitDraftKey(repoPath, fromBranch);
        const newKey = commitDraftKey(repoPath, toBranch);
        if (oldKey === newKey) return {};
        const result: Partial<UiState> = {};
        const carried = s.commitDrafts[oldKey];
        // An amend's branch pin names the branch, so it follows the rename too.
        const moved =
          carried?.amendingBranch === fromBranch
            ? { ...carried, amendingBranch: toBranch }
            : carried;
        const retargeting = s.activeDraftKey === oldKey;
        // A draft already sitting under the new name belongs to a branch that no
        // longer answers to it, so the state carried across the rename wins —
        // including an empty one, which must leave no entry for the live fields
        // (about to point here) to contradict.
        if (moved || (retargeting && s.commitDrafts[newKey])) {
          const drafts = { ...s.commitDrafts };
          delete drafts[oldKey];
          if (moved) drafts[newKey] = moved;
          else delete drafts[newKey];
          result.commitDrafts = drafts;
        }
        // Recorded for every rename, not just the retargeting one: the status
        // poll can flip the key first, and a generation or a deferred restore
        // still holds the old key. Collapse existing entries onto the new key so
        // a chain of renames stays one lookup deep, dropping any identities.
        const remaps: Record<string, string> = {};
        for (const [from, to] of Object.entries(s.draftKeyRemaps)) {
          const next = to === oldKey ? newKey : to;
          if (next !== from) remaps[from] = next;
        }
        remaps[oldKey] = newKey;
        // A freshly claimed name has no live owner elsewhere, so any surviving
        // mapping AWAY from it is dead — left in place it would hijack the key.
        delete remaps[newKey];
        result.draftKeyRemaps = remaps;
        if (retargeting) {
          result.activeDraftKey = newKey;
          if (s.amendingBranch === fromBranch) result.amendingBranch = toBranch;
        } else if (s.activeDraftKey === newKey && moved) {
          // The status poll can flip the key to the new name before this runs,
          // which blanks the live fields; put the carried-over draft back into
          // them so the rename never costs the user their message.
          result.commitTitle = moved.title;
          result.commitBody = moved.body;
          result.commitCoAuthors = moved.coAuthors;
          result.commitAiGenerated = moved.aiGenerated;
          result.amendingHash = moved.amendingHash;
          result.amendingBranch = moved.amendingBranch;
        }
        return result;
      }),
    goBack: () => restoreNav(-1),
    goForward: () => restoreNav(1),
    markLinkHop: () => armLinkHop(),
    syncNavLens: (repoPath, lens) => {
      const s = get();
      // A lens read for another repository says nothing about this history.
      if (s.view !== "repo" || s.repoPath === null) return;
      if (s.repoPath !== repoPath) return;
      const navHistory = syncLens(s, lens);
      if (navHistory === s.navHistory) return;
      // A re-seed drops the board entry a pending return was armed from.
      if (navHistory.entries === s.navHistory.entries)
        set(withRepositoryView(s, { navHistory }));
      else set(withRepositoryView(s, { navHistory, boardReturn: null }));
    },
    setNavHiddenTabs: (tabs) => {
      const s = get();
      const { navHiddenTabs, navHistory } = s;
      const next = new Set(tabs);
      const same =
        next.size === new Set(navHiddenTabs).size &&
        navHiddenTabs.every((tab) => next.has(tab));
      if (same) return;
      set(
        withRepositoryView(s, {
          navHiddenTabs: tabs,
          navHistory: pruneHiddenTabs(navHistory, tabs),
        }),
      );
    },
    clearBoardReturn: () => set({ boardReturn: null }),
  };
});

// The Back/Forward recorder: the one observer of committed location changes, since the
// navigators apply in a later task and many writers move the location. Registered here,
// ahead of every other module's subscriber. Its own write re-enters it, and that pass
// records nothing, since the history itself moved. The write re-runs every listener, so
// each later one is called twice per recorded change (nested, then the outer pass): a
// listener registered after it must react to a field change, never to the call itself.
// The outer pass reads the live state, so `navHistory` itself reads as changed in both.
useUiStore.subscribe((next, prev) => {
  const hop = takeLinkHop();
  // A repository tab supplies its own history on arrival. Ordinary repo
  // navigation still seeds a new trail when the checkout changes.
  const restoredRepositoryHistory =
    next.repoPath !== prev.repoPath &&
    focusedRepositoryDocument(next) !== null &&
    next.workDocuments.repositories?.some(
      (document) =>
        repositoryDocumentId(document) === next.workDocuments.activeId &&
        document.viewState?.navHistory === next.navHistory,
    );
  const navHistory = restoredRepositoryHistory
    ? next.navHistory
    : recordNavigation(next, prev, hop, readNavAnchor);
  const workDocuments = rememberRepositoryDocument(
    navHistory === next.navHistory ? next : { ...next, navHistory },
  );
  if (navHistory !== next.navHistory || workDocuments !== next.workDocuments)
    useUiStore.setState({ navHistory, workDocuments });
});

const repositoryOpenClaims = createOpenClaims(
  () => useUiStore.getState().interactionEpoch,
);
export const claimRepoOpen = repositoryOpenClaims.claim;
export const repoOpenWatermark = repositoryOpenClaims.watermark;
export const claimRepoOpenOrder = repositoryOpenClaims.claimOrder;
export const reserveRepoOpen = repositoryOpenClaims.reserve;
