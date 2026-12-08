import {
  CaretDownIcon,
  ClockIcon,
  FilesIcon,
  FolderOpenIcon,
  GitPullRequestIcon,
  GridFourIcon,
  PencilSimpleIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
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
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Customize repository tabs</DialogTitle>
            <DialogDescription>
              Pin common views to the toolbar. Unpinned views stay in Tools.
            </DialogDescription>
          </DialogHeader>
          <section className="space-y-1">
            <h3 className="text-xs font-semibold">Pinned tabs</h3>
            {pinned.map((item, i) => (
              <div
                key={item.tab}
                className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
              >
                <span className="flex-1">{t(item.label)}</span>
                {[-1, 1].map((step) => {
                  const peer = pinned[i + step];
                  return (
                    <Button
                      key={step}
                      size="xs"
                      variant="ghost"
                      disabled={!peer}
                      aria-label={`Move ${t(item.label)} ${step < 0 ? "left" : "right"}`}
                      onClick={() => {
                        if (!peer) return;
                        const a = pins.indexOf(item.tab),
                          b = pins.indexOf(peer.tab);
                        const next = [...pins];
                        [next[a], next[b]] = [next[b], next[a]];
                        updatePins(next);
                      }}
                    >
                      {step < 0 ? "↑" : "↓"}
                    </Button>
                  );
                })}
              </div>
            ))}
          </section>
          <div className="grid gap-2 sm:grid-cols-2">
            {GROUPS.map((group) => (
              <fieldset key={group.label} className="rounded-md border p-2">
                <legend className="px-1 text-xs text-muted-foreground">
                  {t(group.label)}
                </legend>
                {tools
                  .filter((t) =>
                    (group.tabs as readonly string[]).includes(t.tab),
                  )
                  .map((item) => (
                    <label
                      key={item.tab}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-sm p-1.5 text-xs",
                        pins.includes(item.tab) && "bg-primary/10",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={pins.includes(item.tab)}
                        onChange={(e) =>
                          updatePins(
                            e.currentTarget.checked
                              ? [...pins, item.tab]
                              : pins.filter((p) => p !== item.tab),
                          )
                        }
                      />
                      {t(item.label)}
                    </label>
                  ))}
              </fieldset>
            ))}
          </div>
          <Button
            className="justify-self-end"
            onClick={() => setCustomize(false)}
          >
            {t("Done")}
          </Button>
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
