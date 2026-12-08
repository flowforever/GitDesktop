import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretDownIcon,
  ClockIcon,
  FilesIcon,
  FolderOpenIcon,
  GitPullRequestIcon,
  GridFourIcon,
  PencilSimpleIcon,
  PushPinIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BranchCiBadge } from "@/features/actions/BranchCiBadge";
import { useAutomationHistoryDialog } from "@/features/automations/AutomationHistoryDialog";
import { RepoAutomationsDialog } from "@/features/automations/RepoAutomationsDialog";
import {
  openInTerminal,
  openWithDefault,
  openWithProgram,
} from "@/lib/git/api";
import {
  bindingToAriaKeyshortcuts,
  formatBinding,
} from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import type { RepoTab } from "@/lib/stores/ui";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

const CORE = [
  { tab: "changes", label: "Changes", icon: FilesIcon },
  { tab: "history", label: "History", icon: ClockIcon },
  { tab: "pulls", label: "Merge Requests", icon: GitPullRequestIcon },
  { tab: "worktrees", label: "Worktrees", icon: TreeStructureIcon },
] as const;

const GROUPS = [
  { label: "Code & history", tabs: ["compare", "tags", "code-todos"] },
  {
    label: "Collaboration",
    tabs: ["issues", "discussions", "projects", "tasks"],
  },
  { label: "CI & operations", tabs: ["actions"] },
  { label: "Analysis & agents", tabs: ["agent", "findings", "insights"] },
] as const;
const PINS_KEY = "gitdesktop:repo-workbench-pins";
export function readRepoWorkbenchPins(): RepoTab[] {
  try {
    const decoded: unknown = JSON.parse(
      localStorage.getItem(PINS_KEY) ?? "null",
    );
    if (Array.isArray(decoded)) {
      const valid = GROUPS.flatMap((g) => [...g.tabs] as string[]);
      return [
        ...new Set(
          decoded.filter(
            (s): s is RepoTab => typeof s === "string" && valid.includes(s),
          ),
        ),
      ];
    }
  } catch {
    /* storage may be unavailable */
  }
  return ["compare", "actions"];
}

type Tool = { tab: RepoTab; label: string; binding: string | null };
export function RepoWorkbenchTabs({
  repoPath,
  tab,
  tools,
  onSelect,
  sidebarToggle,
  showAutomation,
  taskRunning,
}: {
  repoPath: string;
  tab: RepoTab;
  tools: Tool[];
  onSelect: (tab: RepoTab) => void;
  sidebarToggle?: ReactNode;
  showAutomation: boolean;
  taskRunning: boolean;
}) {
  const t = useT();
  const { data: settings } = useSettings();
  const [pins, setPins] = useState(readRepoWorkbenchPins);
  const [findTool, setFindTool] = useState("");
  const [customize, setCustomize] = useState(false);
  const [automations, setAutomations] = useState(false);
  const openHistory = useAutomationHistoryDialog((s) => s.open);
  const pinned = pins.flatMap((p) => tools.filter((t) => t.tab === p));
  const toolActive = tools.some((t) => t.tab === tab) && !pins.includes(tab);
  const toolQuery = findTool.trim().toLowerCase();
  const matchesTool = (label: string) =>
    label.toLowerCase().includes(toolQuery) ||
    t(label).toLowerCase().includes(toolQuery);
  const visibleTools = tools.filter((tool) => matchesTool(tool.label));
  const editorPath = settings?.externalEditor?.trim();
  const editorName = settings?.externalEditorName?.trim() || t("editor");
  const editorLabel = t("Open in {editor}").replace("{editor}", editorName);
  const checkoutActions = [
    {
      key: "open-editor",
      label: editorPath ? editorLabel : t("Show in Explorer"),
      icon: editorPath ? PencilSimpleIcon : FolderOpenIcon,
      matches:
        matchesTool(editorPath ? "Open in editor" : "Show in Explorer") ||
        (editorPath && editorLabel.toLowerCase().includes(toolQuery)),
      run: () => {
        const open = editorPath
          ? openWithProgram(editorPath, repoPath)
          : openWithDefault(repoPath);
        void open.catch((error: unknown) => toastError(error));
      },
    },
    {
      key: "open-terminal",
      label: t("Open in terminal"),
      icon: TerminalIcon,
      matches: matchesTool("Open in terminal"),
      run: () => {
        void openInTerminal(
          repoPath,
          settings?.terminal,
          settings?.terminalPath,
          settings?.terminalCommand,
        ).catch((error: unknown) => toastError(error));
      },
    },
    {
      key: "view-history",
      label: t("View history"),
      icon: ClockIcon,
      matches: matchesTool("View history"),
      run: () => onSelect("history"),
    },
  ].filter((action) => action.matches);
  const findsAutomation = "automations".includes(toolQuery);
  const findsHistory = "automation history".includes(toolQuery);
  function updatePins(next: RepoTab[]) {
    setPins(next);
    try {
      localStorage.setItem(PINS_KEY, JSON.stringify(next));
    } catch {
      /* session-only */
    }
  }
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-background px-3 py-1.5">
      <Tabs
        value={tab}
        onValueChange={(next) => onSelect(next as RepoTab)}
        className="min-w-0"
      >
        <TabsList className="h-auto w-max max-w-full gap-1 overflow-x-auto rounded-none bg-transparent p-0">
          {CORE.map(({ tab: value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="shrink-0 gap-1.5 rounded-md px-2.5 py-1.5 data-active:bg-primary/10 data-active:text-primary"
            >
              <Icon className="size-4" aria-hidden />
              {t(label)}
            </TabsTrigger>
          ))}
          {pinned.map(({ tab: value, label }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="shrink-0 rounded-md bg-muted/40 px-2.5 py-1.5 data-active:bg-primary/10 data-active:text-primary"
            >
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) setFindTool("");
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              variant={toolActive ? "secondary" : "outline"}
              size="sm"
              className="shrink-0"
              aria-label={t("Repository tools")}
            />
          }
        >
          <GridFourIcon data-icon="inline-start" />
          {t("Tools")}
          <CaretDownIcon data-icon="inline-end" />
          {taskRunning && tab !== "tasks" && (
            <span
              className="size-1.5 rounded-full bg-primary"
              aria-label={t("Task running")}
            />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[min(30rem,var(--available-width))] p-2"
        >
          <p className="px-1 pb-1 text-xs font-semibold">
            {t("Repository tools")}
          </p>
          <Input
            className="mb-2 h-8 rounded-md"
            aria-label={t("Find a tool")}
            placeholder={t("Find a tool…")}
            value={findTool}
            onChange={(event) => setFindTool(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" && event.key !== "ArrowDown")
                event.stopPropagation();
            }}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {GROUPS.map((group) => {
              const rows = visibleTools.filter((t) =>
                (group.tabs as readonly string[]).includes(t.tab),
              );
              const actions =
                group.label === "Code & history" ? checkoutActions : [];
              if (
                !rows.length &&
                !actions.length &&
                !(
                  showAutomation &&
                  group.label === "CI & operations" &&
                  (findsAutomation || findsHistory)
                )
              )
                return null;
              return (
                <DropdownMenuGroup
                  key={group.label}
                  className="min-w-0 rounded-md border p-1"
                >
                  <DropdownMenuLabel>{t(group.label)}</DropdownMenuLabel>
                  {rows.map(({ tab: target, label, binding }) => (
                    <DropdownMenuItem
                      key={target}
                      onClick={() => onSelect(target)}
                      aria-keyshortcuts={
                        binding === null
                          ? undefined
                          : bindingToAriaKeyshortcuts(binding)
                      }
                    >
                      {t(label)}
                      {binding !== null && (
                        <DropdownMenuShortcut aria-hidden>
                          {formatBinding(binding)}
                        </DropdownMenuShortcut>
                      )}
                    </DropdownMenuItem>
                  ))}
                  {actions.map(({ key, label, icon: Icon, run }) => (
                    <DropdownMenuItem key={key} onClick={run}>
                      <Icon aria-hidden />
                      {label}
                    </DropdownMenuItem>
                  ))}
                  {showAutomation && group.label === "CI & operations" && (
                    <>
                      {findsAutomation && (
                        <DropdownMenuItem onClick={() => setAutomations(true)}>
                          Automations…
                        </DropdownMenuItem>
                      )}
                      {findsHistory && (
                        <DropdownMenuItem onClick={() => openHistory(repoPath)}>
                          Automation history…
                        </DropdownMenuItem>
                      )}
                    </>
                  )}
                </DropdownMenuGroup>
              );
            })}
          </div>
          <DropdownMenuGroup className="mt-2 border-t pt-1">
            <DropdownMenuItem onClick={() => setCustomize(true)}>
              <SlidersHorizontalIcon />
              {t("Customize Tabs")}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <BranchCiBadge repoPath={repoPath} />
      <div className="flex-1" />
      {sidebarToggle}
      <Dialog open={customize} onOpenChange={setCustomize}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[42rem]">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
            <DialogTitle className="pr-8">
              {t("Customize repository tabs")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Pin common views to the toolbar. Unpinned views stay in Tools.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
            <section className="rounded-lg border bg-muted/20 p-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <PushPinIcon aria-hidden className="size-4 text-primary" />
                {t("Pinned tabs")}
              </h3>
              {pinned.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("No extra tabs pinned. Choose a view below to pin it.")}
                </p>
              ) : (
                <ol className="mt-2 space-y-1.5">
                  {pinned.map((item, i) => (
                    <li
                      key={item.tab}
                      className="flex min-w-0 items-center gap-2 rounded-md border bg-background px-2.5 py-1 text-sm"
                    >
                      <span
                        aria-hidden
                        className="w-5 shrink-0 text-center text-xs text-muted-foreground tabular-nums"
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 break-words">
                        {t(item.label)}
                      </span>
                      <div className="flex shrink-0 gap-1">
                        {[-1, 1].map((step) => {
                          const peer = pinned[i + step];
                          const Icon = step < 0 ? ArrowUpIcon : ArrowDownIcon;
                          const label = t(
                            step < 0 ? "Move {tab} up" : "Move {tab} down",
                          ).replace("{tab}", t(item.label));
                          return (
                            <Button
                              key={step}
                              size="icon-sm"
                              variant="ghost"
                              className="rounded-md"
                              disabled={!peer}
                              aria-label={label}
                              title={label}
                              onClick={() => {
                                if (!peer) return;
                                const a = pins.indexOf(item.tab);
                                const b = pins.indexOf(peer.tab);
                                const next = [...pins];
                                [next[a], next[b]] = [next[b], next[a]];
                                updatePins(next);
                              }}
                            >
                              <Icon aria-hidden className="size-4" />
                            </Button>
                          );
                        })}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <div className="grid gap-3 sm:grid-cols-2">
              {GROUPS.map((group) => {
                const choices = tools.filter((item) =>
                  (group.tabs as readonly string[]).includes(item.tab),
                );
                if (choices.length === 0) return null;
                return (
                  <fieldset
                    key={group.label}
                    className="min-w-0 rounded-lg border bg-card px-2 pt-1 pb-2"
                  >
                    <legend className="px-1.5 text-xs font-medium text-muted-foreground">
                      {t(group.label)}
                    </legend>
                    {choices.map((item) => {
                      const selected = pins.includes(item.tab);
                      return (
                        <label
                          key={item.tab}
                          className={cn(
                            "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-muted/70",
                            selected &&
                              "bg-primary/10 text-primary hover:bg-primary/15",
                          )}
                        >
                          <Checkbox
                            aria-label={t(item.label)}
                            className="rounded-sm after:inset-0"
                            checked={selected}
                            onCheckedChange={(checked) =>
                              updatePins(
                                checked
                                  ? [...pins, item.tab]
                                  : pins.filter((p) => p !== item.tab),
                              )
                            }
                          />
                          <span className="min-w-0 flex-1 break-words">
                            {t(item.label)}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                );
              })}
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-background px-5 py-3">
            <p className="text-xs text-muted-foreground">
              {t("Changes are saved automatically.")}
            </p>
            <Button className="shrink-0" onClick={() => setCustomize(false)}>
              {t("Done")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {showAutomation && automations && (
        <RepoAutomationsDialog
          repoPath={repoPath}
          open={automations}
          onOpenChange={setAutomations}
        />
      )}
    </div>
  );
}
