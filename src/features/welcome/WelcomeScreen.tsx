import {
  BookOpenIcon,
  CompassIcon,
  DotsThreeIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GearIcon,
  GitForkIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { appDisplayName } from "@/lib/app-display-name";
import { formatBinding } from "@/lib/hotkeys/binding";
import { dispatchAction, useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useSaveSettings, useSettings } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { RecentRepoList } from "./RecentRepoList";
import { RecentWorktreesPanel } from "./RecentWorktreesPanel";
import { RepositoryAutoScan } from "./RepositoryAutoScan";
import "./repositories-workbench.css";

const ACTIONS = [
  {
    id: "add-local-repository",
    label: "Open repository",
    icon: FolderOpenIcon,
    variant: "default",
  },
  {
    id: "clone-repository",
    label: "Clone",
    icon: GitForkIcon,
    variant: "outline",
  },
  {
    id: "new-repository",
    label: "Create",
    icon: FolderPlusIcon,
    variant: "outline",
  },
] as const;

export function WelcomeScreen() {
  const t = useT();
  const openSettings = useUiStore((s) => s.openSettings);
  const openHelp = useUiStore((s) => s.openHelp);
  const openExplore = useUiStore((s) => s.openExplore);
  const settings = useSettings();
  const saveSettings = useSaveSettings();
  const bindings = useEffectiveBindings();

  function dismissNudge() {
    if (settings.data) {
      saveSettings.mutate({ ...settings.data, seenGuideNudge: true });
    }
  }

  return (
    <div className="repositories-workbench flex min-h-0 flex-1 flex-col">
      <ScrollArea className="repositories-outer min-h-0 flex-1 overflow-hidden">
        <main className="repositories-frame">
          <header className="repositories-header">
            <div>
              <h1>{t("Repositories")}</h1>
              <p>Open a local repository or pick up where you left off.</p>
            </div>
            <div
              className="repositories-actions"
              role="group"
              aria-label="Repository actions"
            >
              {ACTIONS.map(({ id, label, icon: Icon, variant }) => {
                const binding = bindings.get(id);
                return (
                  <Button
                    key={id}
                    variant={variant}
                    size="sm"
                    className="repositories-action"
                    title={
                      binding ? `${label} (${formatBinding(binding)})` : label
                    }
                    onClick={() => dispatchAction(id)}
                  >
                    <Icon aria-hidden />
                    {label}
                  </Button>
                );
              })}
              <RepositoryAutoScan />
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="More repository actions"
                    />
                  }
                >
                  <DotsThreeIcon aria-hidden weight="bold" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={openExplore}>
                    <CompassIcon aria-hidden />
                    {t("Explore repositories")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => openSettings()}>
                    <GearIcon aria-hidden />
                    {t("Settings")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={openHelp}>
                    <BookOpenIcon aria-hidden />
                    {t("User guide")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          {settings.data && !settings.data.seenGuideNudge && (
            <div className="repositories-guide">
              <span>
                Get familiar with {appDisplayName} in the built-in guide.
              </span>
              <Button size="xs" variant="ghost" onClick={dismissNudge}>
                Dismiss
              </Button>
              <Button
                size="xs"
                onClick={() => {
                  dismissNudge();
                  openHelp();
                }}
              >
                Open guide
              </Button>
            </div>
          )}
          <div className="repositories-layout" aria-busy={settings.isPending}>
            {!settings.isPending && <RecentRepoList />}
            <aside
              className="repositories-side"
              aria-label={t("Worktree shortcuts")}
            >
              <RecentWorktreesPanel />
              <p className="repositories-drop-note">
                <FolderOpenIcon aria-hidden className="size-3.5" />
                Drop a repository folder to open it.
              </p>
            </aside>
          </div>
        </main>
      </ScrollArea>
    </div>
  );
}
