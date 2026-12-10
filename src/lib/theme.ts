import { darkQuery } from "@/lib/use-is-dark";

export const COLOR_LIGHT_THEMES = [
  "light",
  "warm-paper",
  "mist-blue",
  "sage",
  "soft-lavender",
  "teal",
  "indigo",
  "amber",
  "rose",
  "ink-gray",
] as const;
// These are separate selectable themes, not a global background toggle.
const WHITE_WORKSPACE_BASE = {
  "light-white": "light",
  "warm-paper-white": "warm-paper",
  "mist-blue-white": "mist-blue",
  "sage-white": "sage",
  "soft-lavender-white": "soft-lavender",
  "teal-white": "teal",
  "indigo-white": "indigo",
  "amber-white": "amber",
  "rose-white": "rose",
  "ink-gray-white": "ink-gray",
} as const satisfies Record<string, (typeof COLOR_LIGHT_THEMES)[number]>;
type WhiteWorkspaceTheme = keyof typeof WHITE_WORKSPACE_BASE;
export const WHITE_WORKSPACE_THEMES = Object.keys(
  WHITE_WORKSPACE_BASE,
) as WhiteWorkspaceTheme[];
export const LIGHT_THEMES = [
  ...COLOR_LIGHT_THEMES,
  ...WHITE_WORKSPACE_THEMES,
] as const;

export const DARK_THEMES = [
  "dark",
  "slate",
  "warm-graphite",
  "deep-ocean",
  "smoked-violet",
  "teal-dark",
  "indigo-dark",
  "amber-dark",
  "rose-dark",
  "ink-gray-dark",
] as const;
export const THEME_ORDER = ["system", ...LIGHT_THEMES, ...DARK_THEMES] as const;

export type LightTheme = (typeof LIGHT_THEMES)[number];
export type DarkTheme = (typeof DARK_THEMES)[number];
export type ThemeSetting = (typeof THEME_ORDER)[number];
type BasePalette = (typeof COLOR_LIGHT_THEMES)[number] | DarkTheme;
type PaletteTheme = LightTheme | DarkTheme;
export type ThemePreferences = {
  theme: ThemeSetting;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
};

export const THEME_LABELS: Record<ThemeSetting, string> = {
  system: "Follow system",
  light: "Classic White",
  "warm-paper": "Warm Paper",
  "mist-blue": "Mist Blue",
  sage: "Sage",
  "soft-lavender": "Soft Lavender",
  "light-white": "Classic White · White workspace",
  "warm-paper-white": "Warm Paper · White workspace",
  "mist-blue-white": "Mist Blue · White workspace",
  "sage-white": "Sage · White workspace",
  "soft-lavender-white": "Soft Lavender · White workspace",
  dark: "Classic Black",
  slate: "Slate",
  "warm-graphite": "Warm Graphite",
  "deep-ocean": "Deep Ocean",
  "smoked-violet": "Smoked Violet",
  teal: "Teal",
  "teal-white": "Teal · White workspace",
  "teal-dark": "Teal Dark",
  indigo: "Indigo",
  "indigo-white": "Indigo · White workspace",
  "indigo-dark": "Indigo Dark",
  amber: "Amber",
  "amber-white": "Amber · White workspace",
  "amber-dark": "Amber Dark",
  rose: "Rose",
  "rose-white": "Rose · White workspace",
  "rose-dark": "Rose Dark",
  "ink-gray": "Ink Gray",
  "ink-gray-white": "Ink Gray · White workspace",
  "ink-gray-dark": "Ink Gray Dark",
};

type Palette = {
  bg: string;
  rail: string;
  border: string;
  fg: string;
  secondary: string;
  muted: string;
};

// The first light group shares Classic White's surfaces. Keep semantic
// success, destructive and diff colors out of the accent overrides.
const LIGHT_ACCENTS = {
  "warm-paper": { primary: "#86501E", soft: "#F7ECE0", ring: "#97602E" },
  "mist-blue": { primary: "#225D95", soft: "#E4EFFA", ring: "#376DA1" },
  sage: { primary: "#35634A", soft: "#E7F1E9", ring: "#49785B" },
  "soft-lavender": { primary: "#6D4691", soft: "#F0E8F7", ring: "#8053A2" },
  teal: { primary: "#087367", soft: "#E5F4EF", ring: "#087367" },
  indigo: { primary: "#4846B3", soft: "#EDEBFC", ring: "#4846B3" },
  amber: { primary: "#855700", soft: "#FCF0D2", ring: "#855700" },
  rose: { primary: "#9A315D", soft: "#FBE9F2", ring: "#9A315D" },
  "ink-gray": { primary: "#45515E", soft: "#EAF0F4", ring: "#45515E" },
} as const satisfies Record<
  Exclude<(typeof COLOR_LIGHT_THEMES)[number], "light">,
  { primary: string; soft: string; ring: string }
>;

const NEW_VARIANT_ACCENTS = {
  "teal-white": { ...LIGHT_ACCENTS["teal"], foreground: "#FFFFFF" },
  "teal-dark": {
    primary: "#6CD7C0",
    soft: "#29453F",
    ring: "#6CD7C0",
    foreground: "#13181D",
  },
  "indigo-white": { ...LIGHT_ACCENTS["indigo"], foreground: "#FFFFFF" },
  "indigo-dark": {
    primary: "#B2AEFF",
    soft: "#383B61",
    ring: "#B2AEFF",
    foreground: "#13181D",
  },
  "amber-white": { ...LIGHT_ACCENTS["amber"], foreground: "#FFFFFF" },
  "amber-dark": {
    primary: "#FFC971",
    soft: "#4B3A24",
    ring: "#FFC971",
    foreground: "#13181D",
  },
  "rose-white": { ...LIGHT_ACCENTS["rose"], foreground: "#FFFFFF" },
  "rose-dark": {
    primary: "#FF9AC8",
    soft: "#4B3746",
    ring: "#FF9AC8",
    foreground: "#13181D",
  },
  "ink-gray-white": { ...LIGHT_ACCENTS["ink-gray"], foreground: "#FFFFFF" },
  "ink-gray-dark": {
    primary: "#C0CEDD",
    soft: "#384149",
    ring: "#C0CEDD",
    foreground: "#13181D",
  },
} as const;

const PAPER_RED_RAIL: Palette = {
  bg: "#FFFFFF",
  rail: "#FAEDF0",
  border: "#ECD4DB",
  fg: "#291F24",
  secondary: "#66535B",
  muted: "#F5E4E9",
};

function whiteAccentSwatch(accent: string) {
  return `linear-gradient(90deg, #FFFFFF 56%, ${accent} 56%)`;
}

// The tinted rails and dark themes retain their existing colors.
const PALETTES: Record<
  Exclude<BasePalette, "light" | "dark" | "slate">,
  Palette
> = {
  "warm-paper": {
    bg: "#F8F3EA",
    rail: "#F0E7D8",
    border: "#DBCDBA",
    fg: "#2C2621",
    secondary: "#655A4F",
    muted: "#EDE1D0",
  },
  "mist-blue": {
    bg: "#EFF5FC",
    rail: "#E5EEF9",
    border: "#C8D7E9",
    fg: "#1D2938",
    secondary: "#495E77",
    muted: "#DEEAF8",
  },
  sage: {
    bg: "#F1F5EE",
    rail: "#E7EFE3",
    border: "#CBD9C7",
    fg: "#242E23",
    secondary: "#4B604B",
    muted: "#E0ECDD",
  },
  "soft-lavender": {
    bg: "#F6F1FA",
    rail: "#EDE4F5",
    border: "#D8CBE4",
    fg: "#2A2336",
    secondary: "#605171",
    muted: "#EAE0F3",
  },
  teal: {
    bg: "#FFFFFF",
    rail: "#E8F3EF",
    border: "#C2D7CD",
    fg: "#192129",
    secondary: "#596470",
    muted: "#E5F4EF",
  },
  "teal-dark": {
    bg: "#142724",
    rail: "#1C3430",
    border: "#3A5850",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#29453F",
  },
  indigo: {
    bg: "#FFFFFF",
    rail: "#ECEEFB",
    border: "#CCD2ED",
    fg: "#192129",
    secondary: "#596470",
    muted: "#EDEBFC",
  },
  "indigo-dark": {
    bg: "#20223B",
    rail: "#2B2E4E",
    border: "#4A4D70",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#383B61",
  },
  amber: {
    bg: "#FFFFFF",
    rail: "#F7F0DD",
    border: "#DDD2B8",
    fg: "#192129",
    secondary: "#596470",
    muted: "#FCF0D2",
  },
  "amber-dark": {
    bg: "#2C2317",
    rail: "#3B2E1C",
    border: "#635039",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#4B3A24",
  },
  rose: {
    bg: "#FFFFFF",
    rail: "#F7EAF1",
    border: "#E4CCD9",
    fg: "#192129",
    secondary: "#596470",
    muted: "#FBE9F2",
  },
  "rose-dark": {
    bg: "#2D2028",
    rail: "#3B2936",
    border: "#62505C",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#4B3746",
  },
  "ink-gray": {
    bg: "#FFFFFF",
    rail: "#EDEFF2",
    border: "#D2D8DE",
    fg: "#192129",
    secondary: "#596470",
    muted: "#EAF0F4",
  },
  "ink-gray-dark": {
    bg: "#202428",
    rail: "#2B3137",
    border: "#4C5965",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#384149",
  },
  "warm-graphite": {
    bg: "#251F1D",
    rail: "#302724",
    border: "#51413A",
    fg: "#F2E8E1",
    secondary: "#C8B3A6",
    muted: "#3A2E2A",
  },
  "deep-ocean": {
    bg: "#102234",
    rail: "#172E43",
    border: "#304C66",
    fg: "#EDF4FB",
    secondary: "#ACBED1",
    muted: "#213B54",
  },
  "smoked-violet": {
    bg: "#251D2E",
    rail: "#30243C",
    border: "#533E61",
    fg: "#F1E8FA",
    secondary: "#C7B3D5",
    muted: "#3B2D48",
  },
};

export const THEME_SWATCHES: Record<PaletteTheme, string> = {
  light: whiteAccentSwatch("#B2243A"),
  dark: "#0A0A0A",
  slate: "#1C2128",
  "warm-paper": whiteAccentSwatch(LIGHT_ACCENTS["warm-paper"].primary),
  "mist-blue": whiteAccentSwatch(LIGHT_ACCENTS["mist-blue"].primary),
  sage: whiteAccentSwatch(LIGHT_ACCENTS.sage.primary),
  "soft-lavender": whiteAccentSwatch(LIGHT_ACCENTS["soft-lavender"].primary),
  "light-white": `linear-gradient(90deg, ${PAPER_RED_RAIL.rail} 50%, #FFFFFF 50%)`,
  "warm-paper-white": "linear-gradient(90deg, #F0E7D8 50%, #FFFFFF 50%)",
  "mist-blue-white": "linear-gradient(90deg, #E5EEF9 50%, #FFFFFF 50%)",
  "sage-white": "linear-gradient(90deg, #E7EFE3 50%, #FFFFFF 50%)",
  "soft-lavender-white": "linear-gradient(90deg, #EDE4F5 50%, #FFFFFF 50%)",
  "warm-graphite": PALETTES["warm-graphite"].bg,
  "deep-ocean": PALETTES["deep-ocean"].bg,
  "smoked-violet": PALETTES["smoked-violet"].bg,
  teal: whiteAccentSwatch(LIGHT_ACCENTS["teal"].primary),
  "teal-white": `linear-gradient(90deg, ${PALETTES["teal"].rail} 50%, #FFFFFF 50%)`,
  "teal-dark": `linear-gradient(90deg, ${PALETTES["teal-dark"].bg} 56%, ${NEW_VARIANT_ACCENTS["teal-dark"].primary} 56%)`,
  indigo: whiteAccentSwatch(LIGHT_ACCENTS["indigo"].primary),
  "indigo-white": `linear-gradient(90deg, ${PALETTES["indigo"].rail} 50%, #FFFFFF 50%)`,
  "indigo-dark": `linear-gradient(90deg, ${PALETTES["indigo-dark"].bg} 56%, ${NEW_VARIANT_ACCENTS["indigo-dark"].primary} 56%)`,
  amber: whiteAccentSwatch(LIGHT_ACCENTS["amber"].primary),
  "amber-white": `linear-gradient(90deg, ${PALETTES["amber"].rail} 50%, #FFFFFF 50%)`,
  "amber-dark": `linear-gradient(90deg, ${PALETTES["amber-dark"].bg} 56%, ${NEW_VARIANT_ACCENTS["amber-dark"].primary} 56%)`,
  rose: whiteAccentSwatch(LIGHT_ACCENTS["rose"].primary),
  "rose-white": `linear-gradient(90deg, ${PALETTES["rose"].rail} 50%, #FFFFFF 50%)`,
  "rose-dark": `linear-gradient(90deg, ${PALETTES["rose-dark"].bg} 56%, ${NEW_VARIANT_ACCENTS["rose-dark"].primary} 56%)`,
  "ink-gray": whiteAccentSwatch(LIGHT_ACCENTS["ink-gray"].primary),
  "ink-gray-white": `linear-gradient(90deg, ${PALETTES["ink-gray"].rail} 50%, #FFFFFF 50%)`,
  "ink-gray-dark": `linear-gradient(90deg, ${PALETTES["ink-gray-dark"].bg} 56%, ${NEW_VARIANT_ACCENTS["ink-gray-dark"].primary} 56%)`,
};

export function nextTheme(current: ThemeSetting): ThemeSetting {
  return THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
}
function isLight(value: unknown): value is LightTheme {
  return (LIGHT_THEMES as readonly unknown[]).includes(value);
}
function isDark(value: unknown): value is DarkTheme {
  return (DARK_THEMES as readonly unknown[]).includes(value);
}
export function selectTheme(
  current: ThemePreferences,
  theme: ThemeSetting,
): ThemePreferences {
  return {
    theme,
    lightTheme: isLight(theme) ? theme : current.lightTheme,
    darkTheme: isDark(theme) ? theme : current.darkTheme,
  };
}

const LS_KEY = "gd-theme";
const DEFAULTS: ThemePreferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
};
let active = DEFAULTS;

function fromMirror(raw: string | null): ThemePreferences {
  // Previous versions stored an unquoted ID, not a JSON object.
  if (isLight(raw) || isDark(raw)) return selectTheme(DEFAULTS, raw);
  if (!raw) return DEFAULTS;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULTS;
    const prefs = value as Partial<ThemePreferences>;
    const theme =
      isLight(prefs.theme) || isDark(prefs.theme) ? prefs.theme : "system";
    return selectTheme(
      {
        theme,
        lightTheme: isLight(prefs.lightTheme) ? prefs.lightTheme : "light",
        darkTheme: isDark(prefs.darkTheme) ? prefs.darkTheme : "dark",
      },
      theme,
    );
  } catch {
    return DEFAULTS;
  }
}

const SURFACE_TOKENS = {
  "--workbench-base": "bg",
  "--workbench-rail": "rail",
  "--workbench-raised": "muted",
  "--background": "bg",
  "--foreground": "fg",
  "--card": "bg",
  "--card-foreground": "fg",
  "--popover": "rail",
  "--popover-foreground": "fg",
  "--secondary": "muted",
  "--secondary-foreground": "fg",
  "--muted": "muted",
  "--muted-foreground": "secondary",
  "--accent-foreground": "fg",
  "--border": "border",
  "--input": "border",
  "--sidebar": "rail",
  "--sidebar-foreground": "fg",
  "--sidebar-accent-foreground": "fg",
  "--sidebar-border": "border",
} satisfies Record<string, keyof Palette>;

function apply(): void {
  const resolved =
    active.theme === "system"
      ? darkQuery.matches
        ? active.darkTheme
        : active.lightTheme
      : active.theme;
  const root = document.documentElement;
  root.classList.toggle("dark", isDark(resolved));
  root.classList.toggle("slate", resolved === "slate");
  root.dataset.theme = resolved;
  if (import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1") {
    root.dataset.appBrand = "giteverything";
  } else {
    delete root.dataset.appBrand;
  }
  const white = Object.hasOwn(WHITE_WORKSPACE_BASE, resolved);
  const base = white
    ? WHITE_WORKSPACE_BASE[resolved as WhiteWorkspaceTheme]
    : (resolved as BasePalette);
  root.toggleAttribute("data-white-workspace", white);
  const coloredLight = !white && isLight(resolved);
  const palette = white
    ? base === "light"
      ? PAPER_RED_RAIL
      : base === "dark" || base === "slate"
        ? null
        : { ...PALETTES[base], bg: "#FFFFFF" }
    : coloredLight || base === "dark" || base === "slate" || base === "light"
      ? null
      : PALETTES[base];
  const accent = Object.hasOwn(NEW_VARIANT_ACCENTS, resolved)
    ? NEW_VARIANT_ACCENTS[resolved as keyof typeof NEW_VARIANT_ACCENTS]
    : Object.hasOwn(LIGHT_ACCENTS, resolved)
      ? {
          ...LIGHT_ACCENTS[resolved as keyof typeof LIGHT_ACCENTS],
          foreground: "#FFFFFF",
        }
      : null;
  const accentTokens = {
    "--primary": accent?.primary,
    "--primary-foreground": accent?.foreground,
    "--accent": accent?.soft,
    "--ring": accent?.ring,
    "--sidebar-primary": accent?.primary,
    "--sidebar-primary-foreground": accent?.foreground,
    "--sidebar-accent": accent?.soft,
    "--sidebar-ring": accent?.ring,
  };
  for (const [token, value] of Object.entries(accentTokens)) {
    if (value) root.style.setProperty(token, value);
    else root.style.removeProperty(token);
  }
  for (const [token, name] of Object.entries(SURFACE_TOKENS)) {
    if (palette) root.style.setProperty(token, palette[name]);
    else root.style.removeProperty(token);
  }
}

/** Apply the persisted preference and mirror all three choices before next paint. */
export function commitTheme(preferences: ThemePreferences): void {
  active = selectTheme(preferences, preferences.theme);
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(active));
  } catch {
    // Even without the mirror, the settings store remains authoritative.
  }
  apply();
}

export function initTheme(): void {
  try {
    active = fromMirror(localStorage.getItem(LS_KEY));
  } catch {
    active = DEFAULTS;
  }
  apply();
  darkQuery.addEventListener("change", apply);
}
