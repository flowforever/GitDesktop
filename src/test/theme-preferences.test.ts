// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commitTheme,
  DARK_THEMES,
  initTheme,
  LIGHT_THEMES,
  nextTheme,
  selectTheme,
  THEME_ORDER,
  type ThemePreferences,
} from "@/lib/theme";

const scheme = vi.hoisted(() => ({
  matches: false,
  listener: null as null | (() => void),
  addEventListener(_event: string, listener: () => void) {
    scheme.listener = listener;
  },
}));
vi.mock("@/lib/use-is-dark", () => ({ darkQuery: scheme }));

const defaults: ThemePreferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
};

function osDark(value: boolean) {
  scheme.matches = value;
  scheme.listener?.();
}

describe("GitEverything themes", () => {
  beforeEach(() => {
    scheme.matches = false;
    scheme.listener = null;
    localStorage.clear();
  });
  afterEach(() => {
    commitTheme(defaults);
    localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("lists five light and five dark palettes, with System separate", () => {
    expect(LIGHT_THEMES).toHaveLength(5);
    expect(DARK_THEMES).toHaveLength(5);
    expect(new Set(THEME_ORDER).size).toBe(11);
    expect(nextTheme("smoked-violet")).toBe("system");
  });

  it("changes only the chosen family and does not overwrite either on Follow system", () => {
    const light = selectTheme(defaults, "warm-paper");
    const dark = selectTheme(light, "deep-ocean");
    const follow = selectTheme(dark, "system");
    expect(follow).toEqual({
      theme: "system",
      lightTheme: "warm-paper",
      darkTheme: "deep-ocean",
    });
    expect(selectTheme(follow, "sage")).toEqual({
      theme: "sage",
      lightTheme: "sage",
      darkTheme: "deep-ocean",
    });
  });

  it("follows the OS using each remembered palette on startup and on changes", () => {
    initTheme();
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("light");
    osDark(true);
    expect(root.dataset.theme).toBe("dark");
    commitTheme({
      theme: "system",
      lightTheme: "warm-paper",
      darkTheme: "deep-ocean",
    });
    expect(root.dataset.theme).toBe("deep-ocean");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.getPropertyValue("--background")).toBe("#102234");
    expect(root.style.getPropertyValue("--border")).toBe("#304C66");
    expect(root.style.getPropertyValue("--primary")).toBe("");
    osDark(false);
    expect(root.dataset.theme).toBe("warm-paper");
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.style.getPropertyValue("--background")).toBe("#F8F3EA");
    initTheme();
    osDark(true);
    expect(root.dataset.theme).toBe("deep-ocean");
  });

  it("preserves legacy Slate and removes custom tokens when returning to a built-in", () => {
    localStorage.setItem("gd-theme", "slate");
    initTheme();
    const root = document.documentElement;
    expect(root.classList.contains("slate")).toBe(true);
    expect(root.classList.contains("dark")).toBe(true);
    commitTheme(selectTheme(defaults, "sage"));
    expect(root.classList.contains("slate")).toBe(false);
    expect(root.style.getPropertyValue("--background")).toBe("#F1F5EE");
    commitTheme(selectTheme(defaults, "light"));
    expect(root.style.getPropertyValue("--background")).toBe("");
  });

  it("keeps explicit themes pinned and heals an invalid cached family", () => {
    localStorage.setItem(
      "gd-theme",
      JSON.stringify({
        theme: "system",
        lightTheme: "deep-ocean",
        darkTheme: "warm-paper",
      }),
    );
    initTheme();
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    commitTheme(selectTheme(defaults, "mist-blue"));
    osDark(false);
    osDark(true);
    expect(document.documentElement.dataset.theme).toBe("mist-blue");
  });
});
