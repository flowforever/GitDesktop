import {
  ArrowUpIcon,
  CaretRightIcon,
  DotsThreeIcon,
  FilePlusIcon,
  PaperclipIcon,
  SelectionIcon,
  StopIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  type ClipboardEvent,
  type RefObject,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { usePanelActive } from "@/components/panel-portal";
import { PathText } from "@/components/path-text";
import { SelectClipText } from "@/components/select-clip-text";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import { ReviewComparisonContext } from "@/features/pulls/review-comparison-context";
import {
  AGENT_LABELS,
  AgentPicker,
  EffortPicker,
  ModelPicker,
} from "@/features/sessions/AgentPickers";
import { SessionConversationView } from "@/features/sessions/SessionConversationView";
import {
  type AgentKind,
  agentDefaultsFor,
  defaultAgentKind,
} from "@/lib/ai/agent";
import {
  type AgentPermissionMode,
  agentPermissionOptions,
  defaultAgentPermission,
  isAgentPermissionMode,
} from "@/lib/ai/agent-permissions";
import { clipTitleFromText } from "@/lib/clip-title";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import { splitUnifiedDiff } from "@/lib/git/diff-split";
import { FULL_OID_RE } from "@/lib/git/oid";
import { normPath } from "@/lib/git/path";
import {
  prSnapshotComparisonOptions,
  prSnapshotFileOptions,
} from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useMrTextDraft } from "@/lib/pulls/mr-document-drafts";
import { useSettings } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { errorMessage } from "@/lib/tauri/invoke";
import { useLatestRef } from "@/lib/use-latest-ref";
import { buildPrSnapshotContext, decodePrFullFile } from "../pr-full-context";
import { verifiedMrSelection, verifiedMrSourceSelection } from "./attachments";
import { CodexApprovalPicker } from "./CodexApprovalPicker";
import { ComposerSuggestions } from "./ComposerSuggestions";
import {
  type CodexApprovalChoice,
  type CodexApprovalMode,
  DEFAULT_CODEX_CHAT_APPROVAL,
} from "./codex-approval";
import { type ComposerChoice, useMrChatCompletion } from "./completion";
import {
  type MrChatAttachment,
  type MrChatContext,
  type MrChatFileContext,
  type MrChatSelectionRequest,
  mrChatKey,
} from "./context";
import { readMrReviewPrompt, saveMrReviewPrompt } from "./review-prompt";
import { matchesMrChat, useMrChatStore } from "./store";
import {
  getMrChatUploads,
  MAX_MR_CHAT_UPLOADS,
  MR_CHAT_UPLOAD_HELP,
  mrChatClipboardFiles,
  readMrChatUpload,
  setMrChatUploads,
  useMrChatUploads,
} from "./uploads";
import {
  type PaintedMrFile,
  useMrChatCodeContext,
} from "./useMrChatCodeContext";
import {
  clearIncomingReviewChatSelection,
  getIncomingReviewChatSelection,
  rememberReviewChatSelection,
} from "./window-selection";

interface MrChatSidebarProps {
  context: MrChatContext;
  lens: RemoteLens;
  codeHostRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onCollapse?: () => void;
  selectionRequest?: MrChatSelectionRequest | null;
  onSelectionConsumed?: (id: string) => void;
  onOpenFile?: (reference: string) => void;
  reviewRequest?: string;
}

function comparisonFileContext(
  file: PaintedMrFile,
  comparison?: PrSnapshotComparison,
): MrChatFileContext | null {
  if (
    !comparison ||
    typeof comparison.baseSha !== "string" ||
    !FULL_OID_RE.test(comparison.baseSha) ||
    typeof comparison.headSha !== "string" ||
    !FULL_OID_RE.test(comparison.headSha) ||
    comparison.headSha.toLowerCase() !== file.headSha.toLowerCase() ||
    (comparison.oldPath !== null &&
      (typeof comparison.oldPath !== "string" || !comparison.oldPath)) ||
    (comparison.newPath !== null &&
      (typeof comparison.newPath !== "string" || !comparison.newPath)) ||
    (comparison.newPath ?? comparison.oldPath) !== file.lookupPath
  )
    return null;
  return {
    path: file.lookupPath,
    before: { path: comparison.oldPath, revision: comparison.baseSha },
    after: { path: comparison.newPath, revision: comparison.headSha },
  };
}

export function MrChatSidebar(props: MrChatSidebarProps) {
  return (
    <ScopedMrChat
      key={JSON.stringify([
        props.context.repoPath,
        mrChatKey(props.context.mr),
      ])}
      {...props}
    />
  );
}

function ScopedMrChat({
  context,
  lens,
  codeHostRef,
  enabled: interactive,
  onCollapse,
  selectionRequest,
  onSelectionConsumed,
  onOpenFile,
  reviewRequest,
}: MrChatSidebarProps) {
  const t = useT();
  const panelActive = usePanelActive();
  const review = useContext(ReviewComparisonContext);
  const comparisonKey = review.comparison
    ? JSON.stringify(review.comparison)
    : undefined;
  const panelEnabled = interactive && panelActive;
  const queryClient = useQueryClient();
  const settings = useSettings();
  const allSessions = useMrChatStore((state) => state.sessions);
  const hydrated = useMrChatStore((state) => state.hydrated);
  // Listing a transcript is scoped to the MR. Running the agent still
  // requires the saved checkout and active state through matchesMrChat.
  const mrKey = mrChatKey(context.mr);
  const sessions = allSessions.filter((entry) => mrChatKey(entry.mr) === mrKey);
  const ongoing = sessions.filter((entry) => matchesMrChat(entry, context));
  const [selectedId, setSelectedId] = useState<string | null | undefined>(() =>
    getIncomingReviewChatSelection(mrChatKey(context.mr)),
  );
  useEffect(() => {
    const identity = mrChatKey(context.mr);
    rememberReviewChatSelection(identity, selectedId);
    clearIncomingReviewChatSelection(identity);
  }, [context.mr, selectedId]);
  const selectedSession =
    selectedId === undefined
      ? (ongoing.at(-1) ?? sessions.at(-1))
      : sessions.find((entry) => entry.id === selectedId);
  const session =
    selectedSession && matchesMrChat(selectedSession, context)
      ? selectedSession
      : undefined;
  const history = session ? undefined : selectedSession;
  const enabled = panelEnabled && !history;
  const sessionId = session?.id;
  const queued = useMrChatStore((state) =>
    sessionId ? state.queued[sessionId] : undefined,
  );
  const busy = Boolean(session?.running || session?.cancelling);
  const runQueued = useEffectEvent(() => {
    if (sessionId) useMrChatStore.getState().sendQueued(sessionId, context);
  });
  useEffect(() => {
    if (enabled && queued && !busy && queued.headSha === context.headSha)
      runQueued();
  }, [enabled, queued, busy, context.headSha]);
  const [agentPick, setAgentPick] = useState<AgentKind | null>(null);
  const agent =
    selectedSession?.agent ?? agentPick ?? defaultAgentKind(settings.data);
  const defaults = agentDefaultsFor(settings.data, agent);
  const [startModel, setStartModel] = useState<{
    agent: AgentKind;
    value: string;
  } | null>(null);
  const [startEffort, setStartEffort] = useState<{
    agent: AgentKind;
    value: string;
  } | null>(null);
  const model =
    session?.model ??
    (startModel?.agent === agent ? startModel.value : defaults.model);
  const effort =
    session?.effort ??
    (startEffort?.agent === agent ? startEffort.value : defaults.effort);
  const [startPermission, setStartPermission] = useState<{
    agent: AgentKind;
    mode: AgentPermissionMode;
  } | null>(null);
  const [preparingContext, setPreparingContext] = useState(false);
  const [startApproval, setStartApproval] = useState<
    CodexApprovalMode | "checkout"
  >(DEFAULT_CODEX_CHAT_APPROVAL);
  const [answeringApproval, setAnsweringApproval] = useState<string | null>(
    null,
  );
  const permissionMode = session
    ? isAgentPermissionMode(agent, session.permissionMode)
      ? session.permissionMode
      : defaultAgentPermission(agent, session.readOnly)
    : startPermission?.agent === agent
      ? startPermission.mode
      : defaultAgentPermission(agent);
  const codexApproval = session ? session.codexApproval : startApproval;
  const approvalChoice =
    permissionMode === "full-access"
      ? "full-access"
      : (codexApproval ?? "checkout");
  const pendingApproval = session?.pendingApproval;
  const permissionOptions = agentPermissionOptions(agent).filter(
    (option) =>
      agent !== "codex" ||
      option.value !== "full-access" ||
      permissionMode === "full-access",
  );
  const conversationItems = Object.fromEntries<string>([
    ["new", "New chat"],
    ...sessions.map((entry): [string, string] => [
      entry.id,
      `${AGENT_LABELS[entry.agent]} · ${entry.purpose === "review" ? "AI Review" : (entry.turns[0]?.prompt.split("\n")[0] ?? "Chat")}${matchesMrChat(entry, context) ? (entry.running ? " · Working…" : " · Awaiting input") : " · History"}`,
    ]),
  ]);
  const liveCodex = agent === "codex" && permissionMode !== "full-access";
  const canSteer = Boolean(
    liveCodex && session?.steeringReady && !pendingApproval,
  );
  const permissionsLocked =
    !enabled ||
    !hydrated ||
    preparingContext ||
    Boolean(session?.running || session?.cancelling);
  const selectedApprovalContext = useLatestRef({
    sessionId,
    agent,
    enabled,
    headSha: context.headSha,
    mr: mrChatKey(context.mr),
    checkout: context.repoPath,
    permissionsLocked,
  });
  const changeApproval = async (choice: CodexApprovalChoice) => {
    const captured = selectedApprovalContext.current;
    if (captured.permissionsLocked || captured.agent !== "codex") return;
    if (choice === "full-access") {
      const agreed = await useConfirm.getState().ask({
        title: t("Enable Codex full access?"),
        body: t(
          "Codex can access files outside this checkout and use the network without asking. This applies only to this chat.",
        ),
        confirmLabel: t("Enable full access"),
        confirmVariant: "destructive",
      });
      const current = selectedApprovalContext.current;
      if (
        !agreed ||
        current.sessionId !== captured.sessionId ||
        current.agent !== captured.agent ||
        !current.enabled ||
        current.headSha !== captured.headSha ||
        current.mr !== captured.mr ||
        current.checkout !== captured.checkout ||
        !live.current ||
        current.permissionsLocked
      )
        return;
    }
    if (session) {
      useMrChatStore.getState().setCodexApproval(session.id, context, choice);
    } else {
      if (choice === "full-access" || permissionMode === "full-access") {
        setStartPermission({
          agent,
          mode:
            choice === "full-access" ? choice : defaultAgentPermission(agent),
        });
      }
      if (choice !== "full-access") setStartApproval(choice);
    }
  };
  const answerApproval = async (approved: boolean) => {
    if (
      !session ||
      !enabled ||
      !pendingApproval ||
      answeringApproval === pendingApproval.id
    )
      return;
    setAnsweringApproval(pendingApproval.id);
    try {
      await useMrChatStore
        .getState()
        .answerCodexApproval(session.id, context, pendingApproval.id, approved);
    } catch (error) {
      setAttachmentError(errorMessage(error));
    } finally {
      setAnsweringApproval((current) =>
        current === pendingApproval.id ? null : current,
      );
    }
  };
  const draftKey = (id: string) =>
    `${mrChatKey(context.mr)}|chat|${context.repoPath}|${id}`;
  const currentDraftKey = draftKey(session?.id ?? "new");
  const draft = useMrTextDraft(currentDraftKey);
  const uploads = useMrChatUploads(currentDraftKey);
  const [readingUploads, setReadingUploads] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadRead = useRef(0);
  const uploadHelpId = useId();
  const uploadScope = useLatestRef({ key: currentDraftKey, agent });
  const handledReview = useRef<string | null>(null);
  const [presetStatus, setPresetStatus] = useState("");
  const [attachments, setAttachments] = useState<MrChatAttachment[]>([]);
  const [loadingFile, setLoadingFile] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const completion = useMrChatCompletion({
    agent,
    repoPath: context.repoPath,
    enabled: enabled && hydrated,
    draftKey: currentDraftKey,
    value: draft.value,
    customCommands: settings.data?.customCommands ?? [],
    ignorePatterns: settings.data?.aiIgnorePatterns,
  });
  const lookupReason =
    completion.submissionLookup === "loading"
      ? t("Loading installed commands and skills…")
      : completion.submissionLookup === "failed"
        ? t("Could not load commands and skills. Your draft was kept.")
        : null;
  const insertedCaret = useRef<{
    key: string;
    text: string;
    caret: number;
  } | null>(null);
  useLayoutEffect(() => {
    const input = composerRef.current;
    const insertion = insertedCaret.current;
    insertedCaret.current = null;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    // Restore on commit, before the next key event can type at the old caret.
    if (
      insertion?.key === currentDraftKey &&
      insertion.text === draft.value &&
      input.value === draft.value
    ) {
      input.focus();
      input.setSelectionRange(insertion.caret, insertion.caret);
    }
  }, [draft.value, currentDraftKey]);
  const insertChoice = (choice: ComposerChoice) => {
    const input = composerRef.current;
    const picked = completion.pick(choice);
    if (!input || !picked || !enabled || !hydrated) return;
    if (input.value === picked.text) {
      input.focus();
      input.setSelectionRange(picked.caret, picked.caret);
    } else {
      insertedCaret.current = { key: currentDraftKey, ...picked };
      draft.set(picked.text);
    }
  };

  const live = useRef(true);
  const currentEnabled = useLatestRef(enabled);
  const currentHead = useLatestRef(context.headSha);
  const attachmentIdentity = JSON.stringify([context.headSha, comparisonKey]);
  const attachmentScope = useRef(attachmentIdentity);
  const fileRead = useRef(0);
  const handledSelection = useRef<string | null>(null);
  const headingId = useId();
  const permissionsId = useId();
  const permissionsHintId = useId();
  const permissionOption = permissionOptions.find(
    (option) => option.value === permissionMode,
  );
  const permissionsHint = `${permissionOption?.label ?? "Permissions"}: ${permissionOption?.description ?? ""} Working checkout: ${context.repoPath}`;
  const code = useMrChatCodeContext(codeHostRef, context.headSha, enabled);
  const activeAttachments =
    attachmentScope.current === attachmentIdentity
      ? attachments.filter(
          (attachment) => attachment.headSha === context.headSha,
        )
      : [];
  const currentForm = useLatestRef({
    text: draft.value,
    sessionId: session?.id ?? null,
    agent,
    model,
    effort,
    permissionMode,
    codexApproval,
    uploadIds: uploads.map((upload) => upload.id).join("|"),
    attachmentIds: activeAttachments
      .map((attachment) => attachment.id)
      .join("|"),
  });

  useEffect(() => {
    live.current = true;
    setLoadingFile(false);
    setPreparingContext(false);
    return () => {
      live.current = false;
      fileRead.current++;
      uploadRead.current++;
    };
  }, []);
  useEffect(() => {
    if (enabled) return;
    fileRead.current++;
    setLoadingFile(false);
    setPreparingContext(false);
  }, [enabled]);
  useEffect(() => {
    void useMrChatStore
      .getState()
      .hydrate()
      .catch((error) => {
        if (live.current) setLoadError(errorMessage(error));
      });
  }, []);
  useEffect(() => {
    if (attachmentScope.current === attachmentIdentity) return;
    attachmentScope.current = attachmentIdentity;
    fileRead.current++;
    setLoadingFile(false);
    setPreparingContext(false);
    setAttachments([]);
    setAttachmentError(null);
  }, [attachmentIdentity]);

  const focusComposer = () => composerRef.current?.focus();
  const chooseConversation = (id: string | null) => {
    setSelectedId(id);
    if (id === null) {
      setStartPermission(null);
      setStartApproval(DEFAULT_CODEX_CHAT_APPROVAL);
    }
    setAttachments([]);
    setAttachmentError(null);
    fileRead.current++;
    setLoadingFile(false);
    setPreparingContext(false);
  };
  const openReview = useEffectEvent((request: string) => {
    if (handledReview.current === request) return;
    const reviewAgent = defaultAgentKind(settings.data);
    const reviewDefaults = agentDefaultsFor(settings.data, reviewAgent);
    const review = useMrChatStore
      .getState()
      .openReview(
        context,
        reviewAgent,
        reviewDefaults.model,
        reviewDefaults.effort,
      );
    if (!review) return;
    handledReview.current = request;
    if (review.created) draft.setFor(draftKey(review.id), readMrReviewPrompt);
    if (session?.id !== review.id) chooseConversation(review.id);
    requestAnimationFrame(focusComposer);
  });
  useEffect(() => {
    if (panelEnabled && hydrated && reviewRequest) openReview(reviewRequest);
  }, [panelEnabled, hydrated, reviewRequest]);

  const newChat = () => {
    chooseConversation(null);
    requestAnimationFrame(focusComposer);
  };
  const attach = (attachment: MrChatAttachment) => {
    setAttachments((previous) => [
      ...previous.filter(
        (entry) =>
          !(
            entry.kind === attachment.kind &&
            entry.path === attachment.path &&
            entry.side === attachment.side &&
            entry.startLine === attachment.startLine &&
            entry.endLine === attachment.endLine
          ),
      ),
      attachment,
    ]);
    setAttachmentError(null);
  };
  const fromComparison = (file: PaintedMrFile): MrChatAttachment | null => {
    const options = prSnapshotComparisonOptions(
      context.repoPath,
      context.mr.number,
      file.headSha,
      file.lookupPath,
      lens,
      review.comparison,
    );
    const comparison = queryClient.getQueryData(options.queryKey);
    if (
      !comparison ||
      buildPrSnapshotContext(comparison, file.lookupPath, file.headSha).kind !==
        "ready"
    )
      return null;
    const side =
      file.side === "old" || comparison.newPath === null ? "old" : "new";
    const bytes = side === "old" ? comparison.before : comparison.after;
    const decoded = decodePrFullFile(bytes);
    const path = side === "old" ? comparison.oldPath : comparison.newPath;
    if (decoded.kind !== "text" || decoded.text === null || path === null)
      return null;
    return {
      id: crypto.randomUUID(),
      kind: "file",
      path,
      lookupPath: file.lookupPath,
      relatedPaths: [comparison.oldPath, comparison.newPath].filter(
        (path): path is string => path !== null,
      ),
      side,
      text: decoded.text,
      format: "code",
      headSha: file.headSha,
      revision: side === "old" ? comparison.baseSha : comparison.headSha,
    };
  };
  const attachFile = async () => {
    const file = code.readFile();
    if (!currentEnabled.current || !file || loadingFile || preparingContext)
      return;
    const token = ++fileRead.current;
    setLoadingFile(true);
    setAttachmentError(null);
    const stillCurrent = () =>
      live.current &&
      currentEnabled.current &&
      fileRead.current === token &&
      currentHead.current === file.headSha;
    try {
      let attachment = fromComparison(file);
      if (!attachment && file.side === "new") {
        const bytes = await queryClient.fetchQuery(
          prSnapshotFileOptions(
            context.repoPath,
            file.headSha,
            file.path,
            lens,
          ),
        );
        if (!stillCurrent()) return;
        const decoded = decodePrFullFile(bytes);
        if (decoded.kind === "text" && decoded.text !== null)
          attachment = {
            id: crypto.randomUUID(),
            kind: "file",
            path: file.path,
            lookupPath: file.lookupPath,
            relatedPaths: file.relatedPaths,
            side: "new",
            text: decoded.text,
            format: "code",
            revision: file.headSha,
            headSha: file.headSha,
          };
      }
      if (!attachment) {
        await queryClient.fetchQuery(
          prSnapshotComparisonOptions(
            context.repoPath,
            context.mr.number,
            file.headSha,
            file.lookupPath,
            lens,
            review.comparison,
          ),
        );
        attachment = fromComparison(file);
      }
      if (!stillCurrent()) return;
      if (!attachment) throw new Error("Full file source is unavailable.");
      attach(attachment);
    } catch (error) {
      if (!stillCurrent()) return;
      const patch = splitUnifiedDiff(context.diff ?? "").get(file.lookupPath);
      if (patch)
        attach({
          id: crypto.randomUUID(),
          kind: "file",
          path: file.path,
          lookupPath: file.lookupPath,
          relatedPaths: file.relatedPaths,
          side: file.side,
          text: patch,
          format: "diff",
          headSha: file.headSha,
        });
      else setAttachmentError(errorMessage(error));
    } finally {
      if (stillCurrent()) setLoadingFile(false);
    }
  };
  const verifySelection = (selection: MrChatAttachment) => {
    if (!context.headSha) return null;
    const lookupPath = selection.lookupPath ?? selection.path;
    const comparison = queryClient.getQueryData(
      prSnapshotComparisonOptions(
        context.repoPath,
        context.mr.number,
        context.headSha,
        lookupPath,
        lens,
        review.comparison,
      ).queryKey,
    );
    const source = queryClient.getQueryData(
      prSnapshotFileOptions(
        context.repoPath,
        context.headSha,
        selection.path,
        lens,
      ).queryKey,
    );
    const verified =
      (comparison &&
        verifiedMrSelection(
          selection,
          comparison,
          context.headSha,
          lookupPath,
        )) ||
      (source &&
        verifiedMrSourceSelection(
          selection,
          source,
          context.headSha,
          selection.path,
        ));
    return verified || null;
  };
  const attachSelection = () => {
    if (!code.selection) return;
    const verified = verifySelection(code.selection);
    if (verified) attach(verified);
    else
      setAttachmentError(
        "The selection does not match the current MR snapshot. Reload the file context and select its code again.",
      );
  };

  const applySelectionRequest = useEffectEvent(
    (request: MrChatSelectionRequest) => {
      if (
        mrChatKey(request.mr) !== mrChatKey(context.mr) ||
        normPath(request.repoPath) !== normPath(context.repoPath) ||
        request.headSha.toLowerCase() !== context.headSha?.toLowerCase()
      ) {
        setAttachmentError(
          "The selected code belongs to another MR snapshot. Select code in the current MR again.",
        );
      } else {
        const verified = verifySelection(request.selection);
        if (verified) {
          if (history) {
            // An explicit Add to chat targets this checkout, not the
            // historical transcript the user happened to be reading.
            chooseConversation(ongoing.at(-1)?.id ?? null);
            requestAnimationFrame(focusComposer);
          }
          attach(verified);
        } else
          setAttachmentError(
            "The selection does not match the current MR snapshot. Reload the file context and select its code again.",
          );
      }
      onSelectionConsumed?.(request.id);
    },
  );
  useEffect(() => {
    if (
      !panelEnabled ||
      !hydrated ||
      !selectionRequest ||
      handledSelection.current === selectionRequest.id
    )
      return;
    handledSelection.current = selectionRequest.id;
    applySelectionRequest(selectionRequest);
  }, [panelEnabled, hydrated, selectionRequest]);

  const currentFileContext = async (
    file: PaintedMrFile,
  ): Promise<MrChatFileContext> => {
    const { before, after } = file.metadata;
    if (
      file.view === "source" &&
      after &&
      after.revision.toLowerCase() === file.headSha.toLowerCase() &&
      (after.path === file.lookupPath || after.path === null)
    )
      return { path: file.lookupPath, before: null, after };
    if (
      before &&
      after &&
      after.revision.toLowerCase() === file.headSha.toLowerCase() &&
      (after.path ?? before.path) === file.lookupPath
    )
      return { path: file.lookupPath, before, after };
    const options = prSnapshotComparisonOptions(
      context.repoPath,
      context.mr.number,
      file.headSha,
      file.lookupPath,
      lens,
      review.comparison,
    );
    const cached = comparisonFileContext(
      file,
      queryClient.getQueryData(options.queryKey),
    );
    if (cached) return cached;
    const comparison = await queryClient.fetchQuery({
      ...options,
      staleTime: 0,
    });
    const metadata = comparisonFileContext(file, comparison);
    if (!metadata)
      throw new Error(
        "The current file versions could not be verified. Reload the file and try again.",
      );
    return metadata;
  };

  const attachUploads = async (files: File[]) => {
    if (!enabled || !hydrated || preparingContext || files.length === 0) return;
    const key = currentDraftKey;
    const token = ++uploadRead.current;
    const stillCurrent = () =>
      live.current &&
      currentEnabled.current &&
      uploadRead.current === token &&
      uploadScope.current.key === key &&
      uploadScope.current.agent === agent;
    setReadingUploads(true);
    setUploadError(null);
    const errors: string[] = [];
    try {
      for (const file of files.slice(0, MAX_MR_CHAT_UPLOADS)) {
        if (!stillCurrent()) return;
        if (getMrChatUploads(key).length >= MAX_MR_CHAT_UPLOADS) {
          errors.push("Only 3 attachments can be added to a message.");
          break;
        }
        try {
          const upload = await readMrChatUpload(file, agent);
          if (!stillCurrent()) return;
          if (!setMrChatUploads(key, [...getMrChatUploads(key), upload])) {
            errors.push(
              "Attachment limit reached. Remove an attachment before adding more.",
            );
            break;
          }
        } catch (error) {
          errors.push(errorMessage(error));
        }
      }
      if (files.length > MAX_MR_CHAT_UPLOADS && errors.length === 0)
        errors.push("Only 3 attachments can be added to a message.");
      if (stillCurrent() && errors.length) setUploadError(errors.join(" "));
    } finally {
      if (live.current && uploadRead.current === token)
        setReadingUploads(false);
    }
  };
  const pasteUploads = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = mrChatClipboardFiles(event.clipboardData);
    if (files.length === 0) return;
    // Preserve a standard clipboard text representation when files are also offered.
    if (!event.clipboardData.getData("text/plain")) event.preventDefault();
    void attachUploads(files);
  };
  const unsupportedUploads =
    agent !== "codex" && uploads.some((file) => file.kind === "image");

  const submit = async () => {
    const text = draft.value.trim();
    if (
      !enabled ||
      !hydrated ||
      !text ||
      queued ||
      readingUploads ||
      unsupportedUploads ||
      session?.cancelling ||
      pendingApproval ||
      (session?.running && liveCodex && !canSteer) ||
      loadingFile ||
      preparingContext ||
      completion.submissionLookup !== null
    )
      return;
    const message = completion.resolve(text);
    if (message === null) {
      draft.set("");
      completion.dismiss();
      focusComposer();
      return;
    }
    const steerRequested = session?.running === true && canSteer;
    const queueRequested = session?.running === true && !steerRequested;
    const file = code.readFile();
    if (!file && code.hasPaintedFile()) {
      setAttachmentError(
        "The viewed file is still updating. Wait for it to finish before sending.",
      );
      return;
    }
    const captured = currentForm.current;
    const token = ++fileRead.current;
    setAttachmentError(null);
    if (file || steerRequested) setPreparingContext(true);
    try {
      const metadata = file ? await currentFileContext(file) : null;
      if (
        !live.current ||
        !currentEnabled.current ||
        fileRead.current !== token
      )
        return;
      const painted = code.readFile();
      if (
        file &&
        (!painted ||
          currentHead.current?.toLowerCase() !== file.headSha.toLowerCase() ||
          painted.lookupPath !== file.lookupPath ||
          painted.view !== file.view ||
          painted.headSha.toLowerCase() !== file.headSha.toLowerCase())
      )
        throw new Error(
          "The viewed file changed while its context loaded. Send again to use the current file.",
        );
      const matchingDraft = () => {
        const latest = currentForm.current;
        return (
          live.current &&
          currentEnabled.current &&
          currentHead.current === context.headSha &&
          fileRead.current === token &&
          Object.keys(captured).every(
            (key) =>
              captured[key as keyof typeof captured] ===
              latest[key as keyof typeof latest],
          )
        );
      };
      if (!matchingDraft())
        throw new Error(
          "The draft changed while file context loaded. Send again when you are ready.",
        );
      const store = useMrChatStore.getState();
      if (session) {
        const liveSession = store.sessions.find(
          (entry) => entry.id === session.id,
        );
        if (steerRequested) {
          await store.steer(
            session.id,
            context,
            message,
            activeAttachments,
            metadata,
            uploads,
            matchingDraft,
          );
          // Acknowledgement must not erase text typed during submission.
          if (!matchingDraft()) return;
        } else if (queueRequested) {
          if (
            !store.queue(session.id, context, {
              prompt: message,
              headSha: context.headSha,
              attachments: activeAttachments,
              file: metadata,
              uploads,
            })
          )
            throw new Error(
              "This message could not be queued. Your draft was kept.",
            );
        } else {
          if (
            !liveSession ||
            liveSession.running ||
            liveSession.cancelling ||
            store.queued[session.id]
          )
            throw new Error(
              "Wait for the current chat response before sending again.",
            );
          store.send(
            session.id,
            context,
            message,
            activeAttachments,
            metadata,
            uploads,
          );
        }
      } else {
        const id = store.start(
          context,
          message,
          agent,
          model,
          effort,
          activeAttachments,
          permissionMode,
          metadata,
          uploads,
          startApproval,
        );
        if (!id) return;
        setSelectedId(id);
      }
      draft.set("");
      setAttachments([]);
      setMrChatUploads(currentDraftKey, []);
      if (!session) {
        // The first send remounts the conversation with its new session key.
        // Restore typing focus to the new editor so the next draft can start.
        requestAnimationFrame(() => {
          if (
            live.current &&
            currentEnabled.current &&
            document.activeElement === document.body
          )
            focusComposer();
        });
      } else {
        focusComposer();
      }
    } catch (error) {
      if (live.current && fileRead.current === token)
        setAttachmentError(errorMessage(error));
    } finally {
      if (live.current && fileRead.current === token)
        setPreparingContext(false);
    }
  };
  useHotkeyAction("mr-chat-focus", focusComposer, enabled);
  useHotkeyAction("mr-chat-new", newChat, panelEnabled);
  useHotkeyAction(
    "mr-chat-attach-file",
    () => void attachFile(),
    enabled && code.file !== null && !loadingFile,
  );
  useHotkeyAction(
    "mr-chat-attach-selection",
    attachSelection,
    enabled && code.selection !== null,
  );
  const pendingReason = pendingApproval
    ? t("Review the Codex approval request first.")
    : !enabled
      ? "Wait for the current MR to finish loading."
      : !hydrated
        ? "Wait for saved MR chats to load."
        : unsupportedUploads
          ? "Image attachments require Codex. Switch back or remove the images."
          : readingUploads
            ? "Reading attachments…"
            : preparingContext
              ? "Preparing the current file's paths and revisions…"
              : loadingFile
                ? "Wait for the file attachment to load."
                : queued
                  ? "One message is already queued."
                  : session?.cancelling
                    ? "The agent is stopping. You can keep editing your draft."
                    : busy && liveCodex && !canSteer
                      ? session?.steeringUnavailable
                        ? t(
                            "This Codex turn cannot accept live follow-ups. Your draft is kept.",
                          )
                        : t("Waiting for this Codex turn to accept follow-ups.")
                      : !draft.value.trim()
                        ? "Type a message about this MR."
                        : lookupReason;
  const hasFollowUpDraft = Boolean(draft.value.trim() || uploads.length);
  const showComposerStop = Boolean(
    session?.running &&
      (agent !== "codex" || session.cancelling || !hasFollowUpDraft),
  );
  const stopResponse = () => {
    if (session?.running && !session.cancelling)
      useMrChatStore.getState().cancel(session.id, context);
  };
  const busyHintId = useId();
  const queuePaused =
    queued &&
    (queued.headSha !== context.headSha ||
      (!busy && session?.turns.at(-1)?.status !== "done"));
  const restoreQueued = () => {
    if (!sessionId || preparingContext || loadingFile) return;
    const mergedUploads = [...(queued?.uploads ?? []), ...uploads];
    if (!setMrChatUploads(currentDraftKey, mergedUploads)) {
      setUploadError(
        "Remove draft attachments before restoring the queued message.",
      );
      return;
    }
    const message = useMrChatStore.getState().takeQueued(sessionId, context);
    if (!message) return;
    draft.set((text) =>
      text ? `${message.prompt}\n\n${text}` : message.prompt,
    );
    if (message.headSha === context.headSha)
      setAttachments((current) => [
        ...message.attachments.filter(
          (queuedAttachment) =>
            !current.some(
              (attachment) => attachment.id === queuedAttachment.id,
            ),
        ),
        ...current,
      ]);
    else
      setAttachmentError(
        "The MR changed. Reattach code from the current revision before sending.",
      );
    focusComposer();
  };

  const footer = (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="xs"
          variant="outline"
          aria-expanded={showContext}
          onClick={() => setShowContext((value) => !value)}
        >
          MR #{context.mr.number} · link at session start
        </Button>
        <DisabledReasonButton
          size="icon-xs"
          variant="ghost"
          aria-label="Attach current file"
          title="Attach current file"
          disabled={!enabled || !code.file || loadingFile}
          reason={
            loadingFile
              ? "Loading the file snapshot…"
              : "Open a file at the current MR head to attach it."
          }
          onClick={() => void attachFile()}
        >
          {loadingFile ? <Spinner className="size-3.5" /> : <FilePlusIcon />}
        </DisabledReasonButton>
        <DisabledReasonButton
          size="icon-xs"
          variant="ghost"
          aria-label="Attach selected code"
          title="Attach selected code"
          disabled={!enabled || !code.selection}
          reason="Select code on one side of the current MR file."
          onMouseDown={(event) => event.preventDefault()}
          onClick={attachSelection}
        >
          <SelectionIcon />
        </DisabledReasonButton>
      </div>
      {showContext && (
        <div className="max-h-40 overflow-auto border bg-muted/30 p-2 text-[11px] break-words whitespace-pre-wrap">
          <p className="text-muted-foreground">{context.url}</p>
          <p className="mt-1 text-muted-foreground">
            The link is sent when a CLI session starts. The viewed file's path
            and before/after revisions accompany each message. Code is included
            only when attached; AI exclusions apply.
          </p>
          <p className="mt-1 text-muted-foreground">{MR_CHAT_UPLOAD_HELP}</p>
        </div>
      )}
      <p id={uploadHelpId} className="sr-only">
        {MR_CHAT_UPLOAD_HELP}
      </p>
      {uploads.map((file) => (
        <div
          key={file.id}
          className="flex min-w-0 items-start gap-2 rounded-md border px-2 py-1 text-xs"
        >
          {file.kind === "image" && file.pngThumbnailSafe && (
            <img
              alt=""
              className="size-9 shrink-0 rounded-sm object-contain"
              src={`data:${file.mime};base64,${file.base64}`}
            />
          )}
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer truncate" title={file.name}>
              {file.name}
            </summary>
            {file.kind === "text" ? (
              <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-words">
                {file.text.slice(0, 1000)}
              </pre>
            ) : (
              <p className="mt-1 text-muted-foreground">
                {file.mime} · Codex image input
              </p>
            )}
          </details>
          <Button
            variant="ghost"
            size="icon-xs"
            className="rounded-sm"
            aria-label={`Remove ${file.name}`}
            onClick={() => {
              setMrChatUploads(
                currentDraftKey,
                getMrChatUploads(currentDraftKey).filter(
                  (upload) => upload.id !== file.id,
                ),
              );
              setUploadError(null);
              focusComposer();
            }}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ))}
      {readingUploads && (
        <p role="status" className="text-xs text-muted-foreground">
          Reading attachments…
        </p>
      )}
      {(uploadError || unsupportedUploads) && (
        <p role="alert" className="text-xs text-destructive">
          {uploadError ??
            "Image attachments require Codex. Switch back or remove the images."}
        </p>
      )}
      {activeAttachments.map((attachment) => (
        <div
          key={attachment.id}
          className="flex items-start gap-1 border px-2 py-1 text-[11px]"
        >
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer">
              <span className="inline-flex max-w-full items-center gap-1 align-middle">
                <PathText path={attachment.path} />
                <span className="shrink-0 text-muted-foreground">
                  {attachment.format === "diff"
                    ? "patch"
                    : attachment.kind === "selection"
                      ? `${attachment.side}:${attachment.startLine}–${attachment.endLine}`
                      : "full file"}
                </span>
              </span>
            </summary>
            <div className="mt-1 max-h-36 overflow-auto">
              <HighlightedCode
                path={
                  attachment.format === "diff"
                    ? "attachment.diff"
                    : attachment.path
                }
                content={attachment.text.slice(0, 8_000)}
              />
            </div>
            {attachment.text.length > 8_000 && (
              <p className="text-muted-foreground">
                Preview shortened; the attachment is included up to the context
                limit.
              </p>
            )}
          </details>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${attachment.path}`}
            title="Remove attachment"
            onClick={() =>
              setAttachments((previous) =>
                previous.filter((entry) => entry.id !== attachment.id),
              )
            }
          >
            <XIcon />
          </Button>
        </div>
      ))}
      {attachmentError && (
        <p role="alert" className="text-[11px] text-destructive">
          {attachmentError}
        </p>
      )}
      {session?.purpose === "review" && !session.running && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-auto text-xs font-medium">
            {t("Review prompt")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!enabled}
            onClick={() => {
              draft.set(readMrReviewPrompt());
              setPresetStatus("");
              focusComposer();
            }}
          >
            Use default
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!enabled || !draft.value.trim()}
            onClick={() =>
              setPresetStatus(
                saveMrReviewPrompt(draft.value)
                  ? "Default prompt saved."
                  : "Could not save the default prompt.",
              )
            }
          >
            Save as default
          </Button>
        </div>
      )}
      {session?.purpose === "review" && presetStatus && (
        <p role="status" className="text-xs text-muted-foreground">
          {presetStatus}
        </p>
      )}
      {queued && (
        <div className="flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-xs">
          <div className="min-w-0 flex-1">
            <p role="status" className="font-medium">
              {queuePaused ? "Queued message paused" : "Queued next message"}
            </p>
            <p className="truncate text-muted-foreground" title={queued.prompt}>
              {queued.prompt}
            </p>
            {!!queued.uploads?.length && (
              <p className="truncate text-muted-foreground">
                {queued.uploads.map((file) => file.name).join(", ")}
              </p>
            )}
            {queuePaused && (
              <p className="text-muted-foreground">
                {queued.headSha !== context.headSha
                  ? "The MR changed. Review your message before sending."
                  : "The previous turn did not finish successfully."}
              </p>
            )}
          </div>
          <DisabledReasonButton
            variant="ghost"
            size="xs"
            disabled={!enabled || preparingContext || loadingFile}
            reason="Wait for the current MR or file context to finish loading."
            onClick={restoreQueued}
          >
            {draft.value ? "Merge into draft" : "Edit queued"}
          </DisabledReasonButton>
        </div>
      )}
      {pendingApproval && (
        <section
          className="space-y-2 rounded-xl border bg-muted/30 p-2.5"
          aria-label={t("Codex approval request")}
        >
          <p role="status" className="text-xs font-medium">
            {t("Codex approval request")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(pendingApproval.action)}
          </p>
          <pre
            className="max-h-44 overflow-auto rounded-md bg-background p-2 text-xs break-words whitespace-pre-wrap"
            dir="ltr"
          >
            {pendingApproval.detail}
          </pre>
          <div className="flex justify-end gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={
                answeringApproval === pendingApproval.id ||
                session?.cancelling === true ||
                !enabled
              }
              onClick={() => void answerApproval(false)}
            >
              {t("Deny")}
            </Button>
            <Button
              size="xs"
              disabled={
                answeringApproval === pendingApproval.id ||
                session?.cancelling === true ||
                !enabled
              }
              onClick={() => void answerApproval(true)}
            >
              {t(
                pendingApproval.turnScope
                  ? "Allow for this reply"
                  : "Allow once",
              )}
            </Button>
          </div>
        </section>
      )}
      {busy && (
        <p id={busyHintId} className="text-xs text-muted-foreground">
          {session?.cancelling
            ? "Stopping… You can keep editing your next draft."
            : canSteer
              ? t("Send a follow-up to the active Codex turn.")
              : liveCodex
                ? session?.steeringUnavailable
                  ? t(
                      "This Codex turn cannot receive live follow-ups. You can send your draft after it finishes.",
                    )
                  : t("Codex is working. You can keep editing your draft.")
                : "Generating a response. Keep typing or queue your next message."}
        </p>
      )}
      <div className="relative flex flex-col gap-1.5 rounded-2xl border border-input bg-background p-2.5 shadow-sm focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40">
        {lookupReason && (
          <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <span role="status">{lookupReason}</span>
            {completion.submissionLookup === "failed" && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={completion.retryLookup}
              >
                {t("Retry lookup")}
              </Button>
            )}
          </div>
        )}
        <ComposerSuggestions menu={completion} onPick={insertChoice} />
        <textarea
          ref={composerRef}
          aria-autocomplete="list"
          aria-controls={completion.token ? completion.id : undefined}
          aria-activedescendant={
            completion.token && completion.choices.length
              ? `${completion.id}-${completion.active}`
              : undefined
          }
          aria-label="Message about this MR"
          aria-describedby={
            busy ? `${busyHintId} ${uploadHelpId}` : uploadHelpId
          }
          placeholder={
            busy
              ? "Write your next message…"
              : session?.purpose === "review" && !session.turns.length
                ? "Edit your review prompt…"
                : "Ask about this MR…"
          }
          value={draft.value}
          onPaste={pasteUploads}
          readOnly={!enabled || !hydrated}
          onChange={(event) => {
            const input = event.currentTarget;
            draft.set(input.value);
            if (!composing.current)
              completion.sync(
                input.value,
                input.selectionStart,
                input.selectionEnd,
              );
          }}
          onSelect={(event) => {
            if (composing.current) return;
            const input = event.currentTarget;
            completion.sync(
              input.value,
              input.selectionStart,
              input.selectionEnd,
            );
          }}
          onBlur={completion.dismiss}
          onCompositionStart={() => {
            composing.current = true;
            completion.dismiss();
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            const input = event.currentTarget;
            completion.sync(
              input.value,
              input.selectionStart,
              input.selectionEnd,
            );
          }}
          rows={1}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || composing.current) return;
            if (
              completion.token &&
              !hasChordModifier(event) &&
              !event.getModifierState("AltGraph") &&
              !event.shiftKey
            ) {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                completion.dismiss();
                return;
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                completion.move(event.key === "ArrowDown" ? 1 : -1);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                const choice = completion.choices[completion.active];
                if (choice) {
                  event.preventDefault();
                  insertChoice(choice);
                  return;
                }
                // Do not send a partial token while its menu is still loading.
                if (event.key === "Enter" && completion.loading) {
                  event.preventDefault();
                  return;
                }
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          className="max-h-40 min-h-10 w-full resize-none bg-transparent px-1 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
        />
        <div className="flex min-w-0 items-center gap-1">
          <input
            ref={uploadInput}
            type="file"
            multiple
            hidden
            aria-label="Choose files for MR chat"
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              void attachUploads(files);
            }}
          />
          <DisabledReasonButton
            size="icon-xs"
            variant="ghost"
            aria-label="Attach local files"
            aria-describedby={uploadHelpId}
            title="Attach local files"
            className="rounded-full"
            disabled={
              !enabled || !hydrated || preparingContext || readingUploads
            }
            reason="Wait for the draft and attachments to finish loading."
            onClick={() => uploadInput.current?.click()}
          >
            <PaperclipIcon aria-hidden />
          </DisabledReasonButton>
          {agent === "codex" && (
            <CodexApprovalPicker
              value={approvalChoice}
              readOnly={permissionMode === "read-only"}
              permissionDescription={permissionsHint}
              onReadOnlyChange={(readOnly) => {
                if (permissionsLocked || permissionMode === "full-access")
                  return;
                const mode = defaultAgentPermission(agent, readOnly);
                if (session)
                  useMrChatStore
                    .getState()
                    .setPermissionMode(session.id, context, mode);
                else setStartPermission({ agent, mode });
              }}
              disabled={permissionsLocked}
              onChange={(choice) => void changeApproval(choice)}
            />
          )}
          <div className="min-w-0 flex-1">
            <ModelPicker
              value={model}
              agent={agent}
              active={enabled}
              className="w-full max-w-none min-w-0 rounded-full"
              onChange={(value) => {
                if (session)
                  useMrChatStore
                    .getState()
                    .setModel(session.id, context, value);
                else setStartModel({ agent, value });
              }}
            />
          </div>
          <EffortPicker
            value={effort}
            className="min-w-0 shrink-0 rounded-full"
            onChange={(value) => {
              if (session)
                useMrChatStore.getState().setEffort(session.id, context, value);
              else setStartEffort({ agent, value });
            }}
          />
          {showComposerStop && (
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Stop response"
              title="Stop response"
              className="shrink-0 rounded-full"
              disabled={session?.cancelling === true}
              onClick={stopResponse}
            >
              <StopIcon aria-hidden />
            </Button>
          )}
          {(agent !== "codex" || !showComposerStop) && (
            <DisabledReasonButton
              size={preparingContext || (busy && !liveCodex) ? "sm" : "icon-sm"}
              aria-label={busy && !liveCodex ? "Queue message" : "Send message"}
              title={busy && !liveCodex ? "Queue message" : "Send message"}
              disabled={pendingReason !== null}
              reason={pendingReason}
              wrapperClassName="shrink-0"
              className="rounded-full"
              onClick={submit}
            >
              {preparingContext ? (
                <>
                  <Spinner className="size-3" /> Preparing…
                </>
              ) : busy && !liveCodex ? (
                "Queue"
              ) : (
                <ArrowUpIcon aria-hidden weight="bold" />
              )}
            </DisabledReasonButton>
          )}
        </div>
      </div>
    </div>
  );
  return (
    <aside
      aria-labelledby={headingId}
      className="ph-no-capture flex h-full min-h-0 w-full min-w-0 flex-col border-l bg-[var(--workbench-rail,var(--card))] font-sans"
    >
      <header className="review-workbench-chat-header shrink-0 border-b [&_[data-slot=select-trigger]]:rounded-sm">
        <h2 id={headingId} className="sr-only">
          {AGENT_LABELS[agent]} chat
        </h2>
        <div className="flex h-full min-w-0 items-center gap-1 px-2">
          <div className="shrink-0">
            {selectedSession ? (
              <span
                className="px-1 text-xs font-medium"
                title="Start a new chat to choose another harness"
              >
                {AGENT_LABELS[selectedSession.agent]}
              </span>
            ) : (
              <AgentPicker
                value={agent}
                onChange={(value) => {
                  setAgentPick(value);
                  setStartModel(null);
                  setStartEffort(null);
                  setStartPermission(null);
                  setStartApproval(DEFAULT_CODEX_CHAT_APPROVAL);
                }}
              />
            )}
          </div>
          {!history && agent !== "codex" && (
            <>
              <Label htmlFor={permissionsId} className="sr-only">
                Permissions
              </Label>
              <Select
                items={Object.fromEntries(
                  permissionOptions.map((option) => [
                    option.value,
                    option.label,
                  ]),
                )}
                value={permissionMode}
                disabled={permissionsLocked}
                onValueChange={(mode) => {
                  if (permissionsLocked || !isAgentPermissionMode(agent, mode))
                    return;
                  if (session)
                    useMrChatStore
                      .getState()
                      .setPermissionMode(session.id, context, mode);
                  else setStartPermission({ agent, mode });
                }}
              >
                <SelectTrigger
                  id={permissionsId}
                  size="sm"
                  aria-label="Permissions"
                  aria-describedby={permissionsHintId}
                  title={permissionsHint}
                  className="w-auto max-w-24 min-w-0 shrink-0 border-0 px-1 text-muted-foreground shadow-none hover:bg-muted dark:bg-transparent"
                >
                  <SelectValue
                    className="min-w-0 truncate"
                    onMouseEnter={clipTitleFromText}
                  />
                </SelectTrigger>
                <SelectContent
                  align="end"
                  alignItemWithTrigger={false}
                  className="w-auto min-w-(--anchor-width) max-w-[calc(100vw-2rem)]"
                >
                  <SelectGroup>
                    {permissionOptions.map((option) => (
                      <SelectItem
                        key={option.value}
                        value={option.value}
                        aria-description={option.description}
                      >
                        <SelectClipText>{option.label}</SelectClipText>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </>
          )}
          {sessions.length > 0 && (
            <Select
              items={conversationItems}
              value={selectedSession?.id ?? "new"}
              onValueChange={(value) => {
                if (value === "new") newChat();
                else chooseConversation(value);
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="MR chat history"
                title={conversationItems[selectedSession?.id ?? "new"]}
                className="min-w-0 flex-1 border-0 px-1 text-muted-foreground shadow-none hover:bg-muted dark:bg-transparent"
              >
                <SelectValue
                  className="min-w-0 truncate"
                  onMouseEnter={clipTitleFromText}
                />
              </SelectTrigger>
              <SelectContent
                align="end"
                alignItemWithTrigger={false}
                className="w-auto min-w-(--anchor-width) max-w-[calc(100vw-2rem)]"
              >
                <SelectGroup>
                  {Object.entries(conversationItems).map(([id, label]) => (
                    <SelectItem
                      key={id}
                      value={id}
                      onClick={() => {
                        if (id === "new" && !selectedSession) newChat();
                      }}
                    >
                      <SelectClipText>{label}</SelectClipText>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          {agent === "codex" && session?.running && !showComposerStop && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("Chat actions")}
                  />
                }
              >
                <DotsThreeIcon aria-hidden="true" weight="bold" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={stopResponse}>
                  <StopIcon aria-hidden="true" />
                  {t("Stop response")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {onCollapse && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Collapse MR chat"
              title="Collapse MR chat"
              className="ml-auto"
              onClick={onCollapse}
            >
              <CaretRightIcon />
            </Button>
          )}
          <span id={permissionsHintId} className="sr-only">
            {permissionsHint}
          </span>
        </div>
      </header>
      {!hydrated && !loadError ? (
        <div
          role="status"
          aria-label="Loading MR chats"
          className="space-y-2 p-3"
        >
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : null}
      {loadError && (
        <div role="alert" className="border-b p-3 text-[11px] text-destructive">
          {loadError}
          <Button
            size="xs"
            variant="ghost"
            onClick={() =>
              void useMrChatStore
                .getState()
                .hydrate()
                .then(() => setLoadError(null))
                .catch((error) => setLoadError(errorMessage(error)))
            }
          >
            Retry loading chats
          </Button>
        </div>
      )}
      {!selectedSession && (
        <p className="px-4 pt-4 text-xs leading-relaxed text-muted-foreground">
          Ask about this MR or request a change. Attach the file you are viewing
          or select code to add context.
        </p>
      )}
      <SessionConversationView
        key={selectedSession?.id ?? "new"}
        turns={selectedSession?.turns ?? []}
        baseDir={selectedSession?.repoPath ?? context.repoPath}
        resendable={!history}
        copyMessages
        // MR chats have no checkpoint commits; finished turns say Completed
        // independently of the CLI's permission to edit the checkout.
        readOnly
        // The MR file navigator targets the current checkout, not the one
        // that wrote a historical transcript.
        onOpenFile={history ? undefined : onOpenFile}
        onEditResend={(prompt) => {
          draft.set(prompt);
          focusComposer();
        }}
        footer={
          history ? (
            <div className="flex flex-col gap-2 text-xs">
              <p role="status">
                {history.state === "completed"
                  ? "This chat has ended."
                  : "Read-only here. Reopen this MR from the original checkout to continue."}
              </p>
              <code className="break-all text-muted-foreground">
                {history.repoPath}
              </code>
              {attachmentError && (
                <p role="alert" className="text-destructive">
                  {attachmentError}
                </p>
              )}
              <Button
                size="xs"
                className="self-start"
                disabled={!panelEnabled}
                onClick={newChat}
              >
                New chat in this checkout
              </Button>
            </div>
          ) : (
            footer
          )
        }
      />
    </aside>
  );
}
