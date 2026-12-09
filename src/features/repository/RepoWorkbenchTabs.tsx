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
      run: () => setAutomations(true),
    });
    entries.set("automation-history", {
      key: "automation-history",
      binding: null,
      label: t("Automation history…"),
      terms: ["Automation history"],
      run: () => openHistory(repoPath),
    });
  }
  const groups = GROUPS.map(({ label, tabs }) => ({
    label,
    entries: tabs.flatMap((key) => entries.get(key) ?? []),
  }));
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
  return (
    <div className="gd-workspace-toolbar flex shrink-0 items-center gap-2 border-b bg-background px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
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
            {groups.map((group) => {
              const rows = group.entries.filter(({ label, terms }) =>
                [label, ...terms].some((term) =>
                  term.toLowerCase().includes(toolQuery),
                ),
              );
              if (!rows.length) return null;
              return (
                <DropdownMenuGroup
                  key={group.label}
                  className="min-w-0 rounded-md border p-1"
                >
                  <DropdownMenuLabel>{t(group.label)}</DropdownMenuLabel>
                  {rows.map(
                    ({ key, tab: target, label, binding, icon: Icon, run }) => (
                      <DropdownMenuItem
                        key={key}
                        onClick={() => {
                          if (target !== undefined) onSelect(target);
                          else run?.();
                        }}
                        aria-keyshortcuts={
                          binding === null
                            ? undefined
                            : bindingToAriaKeyshortcuts(binding)
                        }
                      >
                        {Icon && <Icon aria-hidden />}
                        {label}
                        {binding !== null && (
                          <DropdownMenuShortcut aria-hidden>
                            {formatBinding(binding)}
                          </DropdownMenuShortcut>
                        )}
                      </DropdownMenuItem>
                    ),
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
