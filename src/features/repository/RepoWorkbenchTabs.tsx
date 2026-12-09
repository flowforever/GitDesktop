import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretDownIcon,
  ChartLineUpIcon,
  ChatCircleTextIcon,
  CheckSquareIcon,
  ClockIcon,
  FilesIcon,
  FolderOpenIcon,
  GitDiffIcon,
  GitPullRequestIcon,
  GridFourIcon,
  KanbanIcon,
  LightningIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PulseIcon,
  PushPinIcon,
  ShieldWarningIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  TagIcon,
  TerminalIcon,
  TreeStructureIcon,
  WarningCircleIcon,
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
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BranchCiBadge } from "@/features/actions/BranchCiBadge";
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
import type { RepositoryActions } from "./RepositoryMenu";
import type { SyncTools } from "./SyncControls";

const CORE = [
  { tab: "changes", label: "Changes", icon: FilesIcon },
  { tab: "pulls", label: "Merge Requests", icon: GitPullRequestIcon },
  { tab: "worktrees", label: "Worktrees", icon: TreeStructureIcon },
] as const;

const GROUPS = [
  {
    label: "Code & history",
    tabs: [
      "history",
      "compare",
      "tags",
      "code-todos",
      "open-editor",
      "open-terminal",
    ],
  },
  {
    label: "Collaboration",
    tabs: ["issues", "discussions", "projects", "tasks"],
  },
  {
    label: "CI & operations",
    tabs: ["actions", "automations", "automation-history"],
  },
  { label: "Analysis & agents", tabs: ["agent", "findings", "insights"] },
] as const;
// Independent columns keep a short group (e.g. just Push) from filling
// the neighbouring group's height. New groups stay reachable in the right
// column unless explicitly assigned; the command catalogue is never copied.
const TOOLS_LEFT_COLUMN = new Set([
  "Sync",
  "Code & history",
  "Collaboration",
  "Tools & integrations",
  "Identity & references",
]);
const TOOL_ICONS: Partial<Record<string, typeof ClockIcon>> = {
  compare: GitDiffIcon,
  tags: TagIcon,
  "code-todos": ListChecksIcon,
  issues: WarningCircleIcon,
  discussions: ChatCircleTextIcon,
  projects: KanbanIcon,
  tasks: CheckSquareIcon,
  actions: PulseIcon,
  automations: LightningIcon,
  "automation-history": ClockIcon,
  agent: SparkleIcon,
  findings: ShieldWarningIcon,
  insights: ChartLineUpIcon,
};
const TOOL_ROW_CHROME =
  "[&_[data-slot=dropdown-menu-item]]:min-h-7 [&_[data-slot=dropdown-menu-item]]:rounded-md [&_[data-slot=dropdown-menu-item]]:py-1 [&_[data-slot=dropdown-menu-item]:not([data-variant=destructive]):focus]:bg-primary/10 [&_[data-slot=dropdown-menu-item]:not([data-variant=destructive]):focus]:text-primary";

type Pin = (typeof GROUPS)[number]["tabs"][number];
const LEGACY_PINS_KEY = "gitdesktop:repo-workbench-pins";
const PINS_KEY = "gitdesktop:repo-workbench-pins-v2";
export function readRepoWorkbenchPins(): Pin[] {
  try {
    const current = localStorage.getItem(PINS_KEY);
    const decoded: unknown = JSON.parse(
      current ?? localStorage.getItem(LEGACY_PINS_KEY) ?? "null",
    );
    if (Array.isArray(decoded)) {
      const valid = GROUPS.flatMap((g) => [...g.tabs] as string[]);
      return [
        ...new Set<Pin>([
          ...(current === null ? (["history"] as const) : []),
          ...decoded.filter(
            (s): s is Pin => typeof s === "string" && valid.includes(s),
          ),
        ]),
      ];
    }
  } catch {
    /* storage may be unavailable */
  }
  return ["history", "compare", "actions"];
}

type Tool = { tab: RepoTab; label: string; binding: string | null };
type Entry = {
  key: Pin;
  label: string;
  terms: string[];
  icon?: typeof ClockIcon;
  binding: string | null;
} & ({ tab: RepoTab; run?: never } | { tab?: never; run: () => void });

export function RepoWorkbenchTabs({
  repoPath,
  tab,
  tools,
  onSelect,
  showAutomation,
  taskRunning,
  repositoryActions,
  renderHeader,
}: {
  repoPath: string;
  tab: RepoTab;
  tools: Tool[];
  onSelect: (tab: RepoTab) => void;
  showAutomation: boolean;
  taskRunning: boolean;
  repositoryActions: RepositoryActions;
  renderHeader?: (
    tools: (sync: SyncTools) => ReactNode,
    navigation: ReactNode,
  ) => ReactNode;
}) {
  const t = useT();
  const { data: settings } = useSettings();
  const [pins, setPins] = useState(readRepoWorkbenchPins);
  const [findTool, setFindTool] = useState("");
  const [customize, setCustomize] = useState(false);
  const toolQuery = findTool.trim().toLowerCase();
  const editorPath = settings?.externalEditor?.trim();
  const editorName = settings?.externalEditorName?.trim() || t("editor");
  const entries = new Map<Pin, Entry>();
  for (const group of GROUPS) {
    for (const key of group.tabs) {
      const tool = tools.find((tool) => tool.tab === key);
      if (tool)
        entries.set(key, {
          ...tool,
          key,
          label: t(tool.label),
          terms: [tool.label],
        });
    }
  }
  entries.set("history", {
    key: "history",
    binding: null,
    tab: "history",
    label: t("View history"),
    icon: ClockIcon,
    terms: ["View history", "History", t("History")],
  });
  entries.set("open-editor", {
    key: "open-editor",
    binding: null,
    label: editorPath
      ? t("Open in {editor}").replace("{editor}", editorName)
      : t("Show in Explorer"),
    icon: editorPath ? PencilSimpleIcon : FolderOpenIcon,
    terms: ["Open in editor", t("Open in editor"), "Show in Explorer"],
    run: () => {
      const open = editorPath
        ? openWithProgram(editorPath, repoPath)
        : openWithDefault(repoPath);
      void open.catch((error: unknown) => toastError(error));
    },
  });
  entries.set("open-terminal", {
    key: "open-terminal",
    binding: null,
    label: t("Open in terminal"),
    icon: TerminalIcon,
    terms: ["Open in terminal"],
    run: () => {
      void openInTerminal(
        repoPath,
        settings?.terminal,
        settings?.terminalPath,
        settings?.terminalCommand,
      ).catch((error: unknown) => toastError(error));
    },
  });
  if (showAutomation) {
    entries.set("automations", {
      key: "automations",
      binding: null,
      label: t("Automations…"),
      terms: ["Automations"],
      run: repositoryActions.openAutomations,
    });
    entries.set("automation-history", {
      key: "automation-history",
      binding: null,
      label: t("Automation history…"),
      terms: ["Automation history"],
      run: repositoryActions.openAutomationHistory,
    });
  }
  const groups = GROUPS.map(({ label, tabs }) => ({
    label,
    entries: tabs.flatMap((key) => entries.get(key) ?? []),
  }));
  type MenuEntry =
    | Entry
    | RepositoryActions["groups"][number]["entries"][number];
  const menuGroups = new Map<string, MenuEntry[]>(
    groups.map(({ label, entries }) => [label, entries]),
  );
  for (const { label, entries } of repositoryActions.groups) {
    menuGroups.set(label, [...(menuGroups.get(label) ?? []), ...entries]);
  }
  const pinned = pins.flatMap((key) => entries.get(key) ?? []);
  const pinnedTabs = pinned.filter((entry) => entry.tab !== undefined);
  const pinnedActions = pinned.filter((entry) => entry.run !== undefined);
  const orderedPins = [...pinnedTabs, ...pinnedActions];
  const toolActive = [...entries.values()].some(
    (entry) => entry.tab === tab && !pins.includes(entry.key),
  );
  function updatePins(next: Pin[]) {
    setPins(next);
    try {
      localStorage.setItem(PINS_KEY, JSON.stringify(next));
    } catch {
      /* session-only */
    }
  }
  const toolsMenu = ({ pushBusy, pushAction, triggerRef }: SyncTools) => {
    const shared = [...menuGroups].flatMap(([label, rows]) => {
      const visibleRows = rows.filter((row) =>
        [row.label, ...(row.terms ?? [])].some((term) =>
          term.toLowerCase().includes(toolQuery),
        ),
      );
      return visibleRows.length
        ? [
            {
              label,
              content: visibleRows.map((row) => {
                const Icon = row.icon ?? TOOL_ICONS[row.key];
                const binding = "binding" in row ? row.binding : null;
                const reason = "reason" in row ? row.reason : undefined;
                const disabled =
                  reason !== undefined || ("disabled" in row && row.disabled);
                return (
                  <DropdownMenuItem
                    key={row.key}
                    disabled={disabled}
                    variant={
                      "destructive" in row && row.destructive
                        ? "destructive"
                        : "default"
                    }
                    onClick={() => {
                      if ("tab" in row && row.tab !== undefined)
                        onSelect(row.tab);
                      else row.run?.();
                    }}
                    aria-keyshortcuts={
                      binding === null
                        ? undefined
                        : bindingToAriaKeyshortcuts(binding)
                    }
                  >
                    {Icon ? (
                      <Icon
                        aria-hidden
                        weight={
                          "iconWeight" in row ? row.iconWeight : undefined
                        }
                      />
                    ) : (
                      <span aria-hidden="true" className="size-4 shrink-0" />
                    )}
                    <span className="min-w-0 break-words">
                      {row.label}
                      {reason && (
                        <span className="text-muted-foreground">
                          {" "}
                          ({reason})
                        </span>
                      )}
                    </span>
                    {binding !== null && (
                      <DropdownMenuShortcut aria-hidden>
                        {formatBinding(binding)}
                      </DropdownMenuShortcut>
                    )}
                  </DropdownMenuItem>
                );
              }),
            },
          ]
        : [];
    });
    const menuSections: { label: string; content: ReactNode }[] = [...shared];
    if (
      pushAction &&
      pushAction.terms.some((term) => term.toLowerCase().includes(toolQuery))
    ) {
      menuSections.unshift({ label: "Sync", content: pushAction.item });
    }
    const renderColumn = (
      sections: typeof menuSections,
      column: "left" | "right" | "search",
    ) => (
      <div data-repository-tools-column={column} className="min-w-0 px-3 py-2">
        {sections.map(({ label, content }) => (
          <DropdownMenuGroup
            key={label}
            className="min-w-0 pb-1.5 not-first:border-t not-first:pt-1.5"
          >
            <DropdownMenuLabel className="px-2 py-1 font-medium">
              {t(label)}
            </DropdownMenuLabel>
            {content}
          </DropdownMenuGroup>
        ))}
      </div>
    );
    return (
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) setFindTool("");
          repositoryActions.onToolsOpenChange(open);
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              ref={triggerRef}
              variant={toolActive ? "secondary" : "outline"}
              size="sm"
              className="shrink-0"
              aria-label={t("Repository tools")}
              aria-busy={pushBusy || undefined}
              title={pushBusy ? t("Push in progress") : undefined}
            />
          }
        >
          {pushBusy ? (
            <Spinner data-icon="inline-start" className="size-3.5" />
          ) : (
            <GridFourIcon data-icon="inline-start" />
          )}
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
          align="end"
          aria-label={t("Repository tools")}
          className="flex max-h-[min(38rem,72dvh,var(--available-height))] w-[min(47.5rem,var(--available-width))] min-w-0 flex-col overflow-hidden rounded-xl"
        >
          <div className="relative shrink-0 border-b px-3 py-2.5">
            <MagnifyingGlassIcon
              aria-hidden="true"
              className="pointer-events-none absolute start-5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="h-9 rounded-md ps-8"
              aria-label={t("Find a tool")}
              placeholder={t("Find a tool…")}
              value={findTool}
              onChange={(event) => setFindTool(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape" && event.key !== "ArrowDown")
                  event.stopPropagation();
              }}
            />
          </div>
          <div
            data-repository-tools-scroll
            className={cn(
              "@container/repository-tools min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain",
              TOOL_ROW_CHROME,
            )}
          >
            {toolQuery ? (
              menuSections.length ? (
                renderColumn(menuSections, "search")
              ) : (
                <p
                  role="status"
                  className="px-5 py-6 text-sm text-muted-foreground"
                >
                  {t("No matching tools")}
                </p>
              )
            ) : (
              <div className="grid content-start @min-[36rem]/repository-tools:grid-cols-2 @min-[36rem]/repository-tools:divide-x">
                {renderColumn(
                  menuSections.filter((group) =>
                    TOOLS_LEFT_COLUMN.has(group.label),
                  ),
                  "left",
                )}
                {renderColumn(
                  menuSections.filter(
                    (group) => !TOOLS_LEFT_COLUMN.has(group.label),
                  ),
                  "right",
                )}
              </div>
            )}
          </div>
          <DropdownMenuGroup className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5">
            <span
              aria-hidden="true"
              className="flex items-center gap-2 text-[11px] text-muted-foreground"
            >
              <kbd className="rounded border px-1">↑ ↓</kbd>
              <span>{t("Navigate")}</span>
              <kbd className="rounded border px-1">↵</kbd>
              <span>{t("Open")}</span>
            </span>
            <DropdownMenuItem
              aria-label={t("Customize Tabs")}
              className="shrink-0 rounded-md border bg-muted/50 px-2 py-1 font-medium"
              onClick={() => setCustomize(true)}
            >
              <SlidersHorizontalIcon aria-hidden="true" />
              {t("Customize…")}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };
  const navigation = (
    <>
      <div className="flex min-w-16 flex-1 items-center gap-1 overflow-x-auto">
        <Tabs
          value={tab}
          onValueChange={(next) => onSelect(next as RepoTab)}
          className="shrink-0"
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
            {pinnedTabs.map(({ tab: value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                className="shrink-0 gap-1.5 rounded-md bg-muted/40 px-2.5 py-1.5 data-active:bg-primary/10 data-active:text-primary"
              >
                {Icon && <Icon className="size-4" aria-hidden />}
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {pinnedActions.map(({ key, label, icon: Icon, run }) => (
          <Button
            key={key}
            variant="ghost"
            size="sm"
            className="shrink-0 rounded-md bg-muted/40"
            onClick={run}
          >
            {Icon && <Icon data-icon="inline-start" aria-hidden />}
            {label}
          </Button>
        ))}
      </div>
      <BranchCiBadge repoPath={repoPath} />
    </>
  );
  return (
    <>
      {renderHeader ? (
        renderHeader(toolsMenu, navigation)
      ) : (
        <div className="flex shrink-0 items-center gap-2 border-b bg-background px-3 py-1.5">
          {navigation}
          {toolsMenu({ pushBusy: false })}
        </div>
      )}
      <Dialog open={customize} onOpenChange={setCustomize}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-[42rem]">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12">
            <DialogTitle className="pr-8">
              {t("Customize repository tabs")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Pin views and actions to the toolbar. Unpinned tools stay in Tools.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
            <section className="rounded-lg border bg-muted/20 p-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <PushPinIcon aria-hidden className="size-4 text-primary" />
                {t("Pinned tools")}
              </h3>
              {orderedPins.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("No tools pinned. Choose a tool below to pin it.")}
                </p>
              ) : (
                <ol className="mt-2 space-y-1.5">
                  {orderedPins.map((item, i) => (
                    <li
                      key={item.key}
                      className="flex min-w-0 items-center gap-2 rounded-md border bg-background px-2.5 py-1 text-sm"
                    >
                      <span
                        aria-hidden
                        className="w-5 shrink-0 text-center text-xs text-muted-foreground tabular-nums"
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 break-words">
                        {item.label}
                      </span>
                      <div className="flex shrink-0 gap-1">
                        {[-1, 1].map((step) => {
                          const neighbor = orderedPins[i + step];
                          const peer =
                            (neighbor?.tab !== undefined) ===
                            (item.tab !== undefined)
                              ? neighbor
                              : undefined;
                          const Icon = step < 0 ? ArrowUpIcon : ArrowDownIcon;
                          const label = t(
                            step < 0 ? "Move {tab} up" : "Move {tab} down",
                          ).replace("{tab}", item.label);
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
                                const a = pins.indexOf(item.key);
                                const b = pins.indexOf(peer.key);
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
              {groups.map((group) => {
                const choices = group.entries;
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
                      const selected = pins.includes(item.key);
                      return (
                        <label
                          key={item.key}
                          className={cn(
                            "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-muted/70",
                            selected &&
                              "bg-primary/10 text-primary hover:bg-primary/15",
                          )}
                        >
                          <Checkbox
                            aria-label={item.label}
                            className="rounded-sm after:inset-0"
                            checked={selected}
                            onCheckedChange={(checked) =>
                              updatePins(
                                checked
                                  ? [...pins, item.key]
                                  : pins.filter((p) => p !== item.key),
                              )
                            }
                          />
                          <span className="min-w-0 flex-1 break-words">
                            {item.label}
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
    </>
  );
}
