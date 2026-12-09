// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COLOR_LIGHT_THEMES,
  commitTheme,
  DARK_THEMES,
  initTheme,
  LIGHT_THEMES,
  nextTheme,
  selectTheme,
  THEME_ORDER,
  type ThemePreferences,
  WHITE_WORKSPACE_THEMES,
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

  it("lists five light, five independent white workspace and five dark presets", () => {
    expect(COLOR_LIGHT_THEMES).toHaveLength(5);
    expect(WHITE_WORKSPACE_THEMES).toHaveLength(5);
    expect(LIGHT_THEMES).toHaveLength(10);
    expect(DARK_THEMES).toHaveLength(5);
    expect(new Set(THEME_ORDER).size).toBe(16);
    expect(nextTheme("smoked-violet")).toBe("system");
  });

  it("tints the real repository rail, not the full-width MR list", () => {
    const appCss = readFileSync("src/App.css", "utf8");
    const repoView = readFileSync(
      "src/features/repository/RepositoryView.tsx",
      "utf8",
    );
    expect(appCss).toContain("[data-repository-split-rail]");
    expect(appCss).not.toContain(".repo-workbench-split > aside");
    expect(repoView).toContain(
      "const canResize = !detailOnly && !fullPanel && !listOnly && !sidebarCollapsed;",
    );
    expect(repoView).toContain(
      'data-repository-split-rail={canResize ? "" : undefined}',
    );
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
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe("#86501E");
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
    expect(root.style.getPropertyValue("--background")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe("#35634A");
    commitTheme(selectTheme(defaults, "light"));
    expect(root.style.getPropertyValue("--background")).toBe("");
  });

  it("shares Classic White surfaces and changes only first-group accent tokens", () => {
    const root = document.documentElement;
    const accents = ["", "#86501E", "#225D95", "#35634A", "#6D4691"];
    for (const [i, theme] of COLOR_LIGHT_THEMES.entries()) {
      commitTheme(selectTheme(defaults, theme));
      for (const token of [
        "--workbench-base",
        "--background",
        "--sidebar",
        "--border",
        "--destructive",
        "--success",
      ]) {
        expect(root.style.getPropertyValue(token), `${theme} ${token}`).toBe(
          "",
        );
      }
      expect(root.style.getPropertyValue("--primary")).toBe(accents[i]);
      expect(root.style.getPropertyValue("--sidebar-primary")).toBe(accents[i]);
      expect(root.hasAttribute("data-white-workspace")).toBe(false);
    }
  });

  it("uses white canvases and distinct tinted rails in the second light group", () => {
    const root = document.documentElement;
    const rails = ["#FAEDF0", "#F0E7D8", "#E5EEF9", "#E7EFE3", "#EDE4F5"];
    for (const [i, theme] of WHITE_WORKSPACE_THEMES.entries()) {
      commitTheme(selectTheme(defaults, "mist-blue"));
      commitTheme(selectTheme(defaults, theme));
      expect(root.dataset.theme).toBe(theme);
      expect(root.style.getPropertyValue("--sidebar")).toBe(rails[i]);
      expect(root.style.getPropertyValue("--workbench-base")).toBe("#FFFFFF");
      expect(root.style.getPropertyValue("--primary")).toBe("");
      expect(root.hasAttribute("data-white-workspace")).toBe(true);
    }
    commitTheme({
      theme: "system",
      lightTheme: "mist-blue-white",
      darkTheme: "deep-ocean",
    });
    initTheme();
    expect(root.dataset.theme).toBe("mist-blue-white");
    expect(root.style.getPropertyValue("--workbench-base")).toBe("#FFFFFF");
    osDark(true);
    expect(root.dataset.theme).toBe("deep-ocean");
    expect(root.style.getPropertyValue("--workbench-base")).toBe("#102234");
    expect(root.hasAttribute("data-white-workspace")).toBe(false);
    osDark(false);
    expect(root.dataset.theme).toBe("mist-blue-white");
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
