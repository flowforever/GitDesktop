import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { Fragment, useId } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Kbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useApplyTheme, useSettings } from "@/lib/settings/queries";
import {
  COLOR_LIGHT_THEMES,
  DARK_THEMES,
  THEME_LABELS,
  THEME_ORDER,
  THEME_SWATCHES,
  type ThemeSetting,
  WHITE_WORKSPACE_THEMES,
} from "@/lib/theme";
import {
  formatZoom,
  ZOOM_DEFAULT,
  ZOOM_HARD_MAX,
  ZOOM_MIN,
} from "@/lib/zoom/steps";
import { useZoom } from "@/lib/zoom/use-zoom";
import { resetZoom, stepZoom } from "@/lib/zoom/zoom";
import { LanguagePreferenceRow } from "./LanguagePreferenceRow";
import { SettingsGroup, SettingsHeading, SettingsRow } from "./SettingsLayout";

// The buttons sit in plain wrapper spans, so ButtonGroup's data-slot border
// collapse never engages: each child after the first overlaps its neighbour's
// border instead, and the focused one rises so its ring stays on top.
const GROUP_FOLLOWER = "relative -ml-px focus-within:z-10";

/**
 * Settings → Appearance. The theme picker is an apply-on-change preference owned
 * by this control (not the bulk Save bar), mirroring `diffViewMode`: it persists
 * and applies the class immediately, so picking a theme previews it live.
 */
export function AppearanceSection() {
  const t = useT();
  const settings = useSettings();
  const applyTheme = useApplyTheme();
  const labelId = useId();
  const theme = settings.data?.theme ?? "system";

  function selectTheme(next: ThemeSetting) {
    if (settings.data) applyTheme(settings.data, next);
  }

  return (
    <section className="space-y-4">
      <SettingsHeading
        title={t("Appearance")}
        description={t(
          "Set the theme, interface language, and zoom for the entire app.",
        )}
        badge={t("Applies immediately")}
      />
      <SettingsGroup title={t("Theme")}>
        <SettingsRow
          control={
            <div className="w-68">
              <Select
                items={THEME_ORDER.map((value) => ({
                  value,
                  label: t(THEME_LABELS[value]),
                }))}
                value={theme}
                onValueChange={(value) => selectTheme(value as ThemeSetting)}
              >
                <SelectTrigger
                  aria-labelledby={labelId}
                  className="w-full rounded-lg"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">
                    {t(THEME_LABELS.system)}
                  </SelectItem>
                  {[
                    { label: "Light themes", themes: COLOR_LIGHT_THEMES },
                    {
                      label: "Light themes with white workspace",
                      themes: WHITE_WORKSPACE_THEMES,
                    },
                    { label: "Dark themes", themes: DARK_THEMES },
                  ].map(({ label, themes }) => (
                    <SelectGroup key={label} className="border-t">
                      <SelectLabel>{t(label)}</SelectLabel>
                      {themes.map((id) => (
                        <SelectItem key={id} value={id}>
                          <span
                            aria-hidden
                            className="size-3.5 shrink-0 rounded-sm border border-foreground/25"
                            style={{ background: THEME_SWATCHES[id] }}
                          />
                          {t(THEME_LABELS[id])}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        >
          <span id={labelId} className="text-sm font-medium text-foreground">
            {t("Theme")}
          </span>
          <p className="text-xs text-muted-foreground">
            {t("Follow system uses your last selected light and dark themes.")}
          </p>
          {theme === "system" && (
            <p className="text-xs text-muted-foreground">
              {t("Light: {light} · Dark: {dark}")
                .replace(
                  "{light}",
                  t(THEME_LABELS[settings.data?.lightTheme ?? "light"]),
                )
                .replace(
                  "{dark}",
                  t(THEME_LABELS[settings.data?.darkTheme ?? "dark"]),
                )}
            </p>
          )}
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title={t("Interface")}>
        <LanguagePreferenceRow />
        <InterfaceZoomRow />
      </SettingsGroup>
    </section>
  );
}

/**
 * Apply-on-change like the theme: it drives the zoom controller with the
 * "settings" source, which shows no zoom toast, and renders the APPLIED level
 * (a saved level the display can't fit reads as its clamped value). Reset
 * stays live while either level is off 100%, as Ctrl+0 does.
 */
function InterfaceZoomRow() {
  const t = useT();
  const { level, max, saved } = useZoom();
  const labelId = useId();
  const atMin = level <= ZOOM_MIN;
  const atMax = level >= max;
  const atDefault = level === ZOOM_DEFAULT && saved === ZOOM_DEFAULT;
  const maxReason =
    max < ZOOM_HARD_MAX
      ? "Maximum zoom for this display"
      : `Maximum zoom (${formatZoom(ZOOM_HARD_MAX)})`;

  return (
    <SettingsRow
      control={
        <div className="flex items-center gap-2">
          <ButtonGroup aria-labelledby={labelId}>
            <DisabledReasonButton
              variant="outline"
              size="icon"
              aria-label={t("Zoom out")}
              wrapperClassName="relative focus-within:z-10"
              disabled={atMin}
              reason={`Minimum zoom (${formatZoom(ZOOM_MIN)})`}
              onClick={() => stepZoom(-1, "settings")}
            >
              <MinusIcon />
            </DisabledReasonButton>
            <ButtonGroupText
              role="status"
              className={`${GROUP_FOLLOWER} min-w-16 justify-center tabular-nums`}
            >
              <span className="sr-only">Zoom </span>
              {formatZoom(level)}
            </ButtonGroupText>
            <DisabledReasonButton
              variant="outline"
              size="icon"
              aria-label={t("Zoom in")}
              wrapperClassName={GROUP_FOLLOWER}
              disabled={atMax}
              reason={maxReason}
              onClick={() => stepZoom(1, "settings")}
            >
              <PlusIcon />
            </DisabledReasonButton>
          </ButtonGroup>
          <DisabledReasonButton
            variant="outline"
            aria-label={t("Reset zoom")}
            disabled={atDefault}
            reason={`Already at ${formatZoom(ZOOM_DEFAULT)}`}
            onClick={() => resetZoom("settings")}
          >
            {t("Reset")}
          </DisabledReasonButton>
        </div>
      }
    >
      <span id={labelId} className="text-sm font-medium text-foreground">
        {t("Interface zoom")}
      </span>
      <ZoomHint />
    </SettingsRow>
  );
}

/** One Kbd per whole chord, so a line can break only between chords; an
 *  unbound action's chord drops out of the sentence. */
function ZoomHint() {
  const t = useT();
  const bindings = useEffectiveBindings();
  const steps = (["app-zoom-in", "app-zoom-out"] as const).flatMap((id) => {
    const binding = bindings.get(id);
    return binding ? [{ id, binding }] : [];
  });
  const reset = bindings.get("app-zoom-reset");
  const scroll = (
    <span className="whitespace-nowrap">{formatBinding("mod")}+scroll</span>
  );

  return (
    <p className="text-xs text-muted-foreground">
      {t("Scales the whole app, diffs included.")}{" "}
      {steps.length > 0 ? (
        <>
          {steps.map(({ id, binding }, i) => (
            <Fragment key={id}>
              {i > 0 ? " / " : null}
              <Kbd>{formatBinding(binding)}</Kbd>
            </Fragment>
          ))}{" "}
          or {scroll}
        </>
      ) : (
        <>{scroll} zooms</>
      )}
      {reset ? (
        <>
          ; <Kbd>{formatBinding(reset)}</Kbd> resets.
        </>
      ) : (
        "."
      )}
    </p>
  );
}
