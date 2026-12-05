import { WarningIcon } from "@phosphor-icons/react";
import { useSelector } from "@tanstack/react-store";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type ReactNode, useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PRIVACY_POLICY_URL, resetAnalyticsId } from "@/lib/analytics";
import { useAutomations } from "@/lib/automations/queries";
import { anyAutomationEnabled } from "@/lib/automations/types";
import { withForm } from "@/lib/form";
import { useT } from "@/lib/i18n/runtime";
import type { AUTO_FETCH_INTERVALS } from "@/lib/settings/api";
import { SettingsGroup, SettingsHeading, SettingsRow } from "./SettingsLayout";
import { settingsFormOpts } from "./settings-form";

function ToggleRow({
  label,
  children,
  checked,
  onCheckedChange,
  onBlur,
}: {
  label: string;
  children: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onBlur: () => void;
}) {
  const id = useId();
  return (
    <SettingsRow
      control={
        <Switch
          id={id}
          aria-describedby={id + "-hint"}
          checked={checked}
          onCheckedChange={onCheckedChange}
          onBlur={onBlur}
        />
      }
    >
      <label
        htmlFor={id}
        className="block cursor-pointer text-sm font-medium text-foreground"
      >
        {label}
      </label>
      <div id={id + "-hint"}>{children}</div>
    </SettingsRow>
  );
}

/** Record-typed against AUTO_FETCH_INTERVALS, which `loadSettings` also heals
 *  against, so an added cadence can't reach one without the other. */
const FETCH_INTERVAL_OPTIONS: Record<
  (typeof AUTO_FETCH_INTERVALS)[number],
  string
> = {
  "5": "Every 5 minutes",
  "10": "Every 10 minutes",
  "15": "Every 15 minutes",
  "30": "Every 30 minutes",
  "60": "Every hour",
};

export const GeneralSection = withForm({
  ...settingsFormOpts,
  render: function GeneralSectionRender({ form }) {
    const t = useT();
    const autoFetchOn = useSelector(form.store, (s) => s.values.autoFetch);
    // Keyed off the DRAFT value so the consequence shows before Save commits it, and
    // stands as the standing explanation once hiding AI is saved on.
    const hideAiOn = useSelector(form.store, (s) => s.values.hideAi);
    const automations = useAutomations();
    const automationsPaused =
      hideAiOn &&
      Boolean(automations.data && anyAutomationEnabled(automations.data));
    return (
      <section className="space-y-5">
        <SettingsHeading
          title={t("General")}
          description={t("Control app behavior, Git defaults, and privacy.")}
        />
        <SettingsGroup title={t("App behavior")}>
          <form.AppField name="closeToTray">
            {(field) => (
              <ToggleRow
                label={t("Keep running in the tray when the window is closed")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Closing the window keeps background work running. Use the tray
                  icon to reopen GitEverything or choose Quit.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="openClipboardMergeRequests">
            {(field) => (
              <ToggleRow
                label={t("Open GitLab MR links from the clipboard")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Checks the clipboard on startup and when the window regains
                  focus. Only opens direct merge request links from your
                  connected GitLab hosts. Your OS may ask for clipboard access.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="hideAi">
            {(field) => (
              <ToggleRow
                label={t("Hide AI features")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Hides the AI commit-message and pull-request helpers, the AI
                  review panel, the AI-related settings sections, and finished
                  AI activity in the dock and notification inbox, mutes AI
                  desktop notifications, and pauses your automations. Your
                  provider, API keys, and rules are kept — automations run again
                  once you turn AI features back on.
                </p>
                {automationsPaused && (
                  <p
                    role="status"
                    className="flex items-start gap-1.5 text-xs text-warning"
                  >
                    <WarningIcon className="size-4 shrink-0" />
                    <span>
                      You have automations turned on — they won't run while AI
                      features are hidden.
                    </span>
                  </p>
                )}
              </ToggleRow>
            )}
          </form.AppField>
        </SettingsGroup>
        <SettingsGroup title={t("Git defaults")}>
          <form.AppField name="autoFetch">
            {(field) => (
              <ToggleRow
                label={t("Automatically fetch from your remotes")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Periodically runs a background{" "}
                  <span className="font-mono">git fetch</span> while the window
                  is focused, so the behind-count and incoming commits stay
                  current. It never pulls, merges, or changes files — pulling
                  and pushing stay manual.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          {autoFetchOn && (
            <SettingsRow
              control={
                <div className="w-40 [&_[data-slot=select-trigger]]:rounded-lg">
                  <form.AppField name="autoFetchInterval">
                    {(field) => (
                      <field.SelectField
                        label={
                          <span className="sr-only">{t("Fetch interval")}</span>
                        }
                        items={FETCH_INTERVAL_OPTIONS}
                      />
                    )}
                  </form.AppField>
                </div>
              }
            >
              <span
                aria-hidden="true"
                className="text-sm font-medium text-foreground"
              >
                {t("Fetch interval")}
              </span>
            </SettingsRow>
          )}
          <form.AppField name="autoStashOnPull">
            {(field) => (
              <ToggleRow
                label={t(
                  "Automatically stash and reapply on pull, merge, rebase, and branch updates",
                )}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  When a pull, merge, rebase, or branch update would overwrite
                  uncommitted changes, stash them, run it, then reapply.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="reapplyStashOnSwitch">
            {(field) => (
              <ToggleRow
                label={t("Reapply stashed changes after switching branches")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Applies when you choose Stash and switch.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="createPrsAsDraft">
            {(field) => (
              <ToggleRow
                label={t("Create pull requests as drafts")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  New pull requests start as drafts. Automated first reviews
                  then wait until a PR is marked ready for review (unless review
                  of drafts is enabled). You can still change the draft toggle
                  per pull request.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
        </SettingsGroup>
        <SettingsGroup title={t("Privacy")}>
          <form.AppField name="fetchLinkPreviews">
            {(field) => (
              <ToggleRow
                label={t("Fetch link previews")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Shows a page's title, description, and image when you hover or
                  focus a web link in a rendered description, comment, or
                  release note. The link's destination always shows; turning
                  this off skips contacting the linked site.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="analyticsEnabled">
            {(field) => (
              <ToggleRow
                label={t("Send anonymous usage data")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Sends anonymous, content-free usage events to PostHog (EU
                  region) to help improve the app. Error reports and console
                  output are excluded. Takes effect after saving.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
          <form.AppField name="recordReplay">
            {(field) => (
              <ToggleRow
                label={t("Allow masked session recordings")}
                checked={field.state.value}
                onCheckedChange={field.handleChange}
                onBlur={field.handleBlur}
              >
                <p className="text-xs text-muted-foreground">
                  Off by default. Records your interactions to help diagnose
                  issues — all text is masked and diffs, file content, and
                  editors are blocked, so recordings never reveal what you're
                  working on. Requires usage data above.
                </p>
              </ToggleRow>
            )}
          </form.AppField>
        </SettingsGroup>
        <div className="flex items-center gap-4 pt-1">
          {PRIVACY_POLICY_URL && (
            <button
              type="button"
              className="cursor-pointer text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              onClick={() => openUrl(PRIVACY_POLICY_URL)}
            >
              Privacy policy
            </button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={async () => {
              await resetAnalyticsId();
              toast.success("Analytics identity reset", {
                description:
                  "Future events use a new anonymous id, unlinkable from past ones.",
              });
            }}
          >
            Reset analytics identity
          </Button>
        </div>
      </section>
    );
  },
});
