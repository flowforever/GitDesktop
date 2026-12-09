import { darkQuery } from "@/lib/use-is-dark";

export const COLOR_LIGHT_THEMES = [
  "light",
  "warm-paper",
  "mist-blue",
  "sage",
  "soft-lavender",
] as const;
// These are separate selectable themes, not a global background toggle.
const WHITE_WORKSPACE_BASE = {
  "light-white": "light",
  "warm-paper-white": "warm-paper",
  "mist-blue-white": "mist-blue",
  "sage-white": "sage",
  "soft-lavender-white": "soft-lavender",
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
};

type Palette = {
  bg: string;
  rail: string;
  border: string;
  fg: string;
  secondary: string;
  muted: string;
};

// Existing themes keep the base CSS and their existing accent/diff tokens.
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
  light: "#FFFFFF",
  dark: "#0A0A0A",
  slate: "#1C2128",
  "warm-paper": PALETTES["warm-paper"].bg,
  "mist-blue": PALETTES["mist-blue"].bg,
  sage: PALETTES.sage.bg,
  "soft-lavender": PALETTES["soft-lavender"].bg,
  "light-white": "linear-gradient(90deg, #FAFAFA 50%, #FFFFFF 50%)",
  "warm-paper-white": "linear-gradient(90deg, #F0E7D8 50%, #FFFFFF 50%)",
  "mist-blue-white": "linear-gradient(90deg, #E5EEF9 50%, #FFFFFF 50%)",
  "sage-white": "linear-gradient(90deg, #E7EFE3 50%, #FFFFFF 50%)",
  "soft-lavender-white": "linear-gradient(90deg, #EDE4F5 50%, #FFFFFF 50%)",
  "warm-graphite": PALETTES["warm-graphite"].bg,
  "deep-ocean": PALETTES["deep-ocean"].bg,
  "smoked-violet": PALETTES["smoked-violet"].bg,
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
  // Classic White already has a white canvas. Its explicit white preset
  // produces the same pixels without changing the default's navigation.
  root.toggleAttribute("data-white-workspace", white && base !== "light");
  const basePalette =
    base === "light" || base === "dark" || base === "slate"
      ? null
      : PALETTES[base];
  const palette =
    white && basePalette ? { ...basePalette, bg: "#FFFFFF" } : basePalette;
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
