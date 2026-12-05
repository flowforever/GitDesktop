// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguagePreferenceRow } from "@/features/settings/LanguagePreferenceRow";
import { resolveLanguage } from "@/lib/i18n/locale";
import {
  applyLanguage,
  initLanguage,
  translate,
  useT,
} from "@/lib/i18n/runtime";
import { healLoadedSettings } from "@/lib/settings/heal";

const store = vi.hoisted(() => ({
  data: { uiLanguage: "en" },
  write: vi.fn(),
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({ data: store.data }),
  useSaveSettingsPatch: () => ({
    mutateAsync: store.write,
    isPending: false,
  }),
}));

function View() {
  const t = useT();
  return (
    <>
      <h1>{t("Settings")}</h1>
      <p>feature/Changes</p>
      <LanguagePreferenceRow />
    </>
  );
}

afterEach(() => {
  cleanup();
  applyLanguage("en");
  store.data.uiLanguage = "en";
  vi.clearAllMocks();
});

describe("interface language", () => {
  it("limits automatic Chinese to Simplified Chinese system locales", () => {
    for (const tag of ["zh", "zh-CN", "zh-Hans", "zh-Hans-CN", "zh-SG"]) {
      expect(resolveLanguage("system", tag)).toBe("zh-CN");
    }
    for (const tag of ["en-US", "fr-FR", "zh-Hant-TW", "zh-HK", ""]) {
      expect(resolveLanguage("system", tag)).toBe("en");
    }
    expect(resolveLanguage("en", "zh-CN")).toBe("en");
    expect(resolveLanguage("zh-CN", "fr-FR")).toBe("zh-CN");
    expect(healLoadedSettings({ uiLanguage: "zh-CN" }).uiLanguage).toBe(
      "zh-CN",
    );
    expect(
      healLoadedSettings(JSON.parse('{"uiLanguage":"de"}')).uiLanguage,
    ).toBe("system");
    expect(translate("zh-CN", "unset")).toBe("unset");
    expect(translate("zh-CN", "constructor")).toBe("constructor");
  });

  it("changes the mounted UI and lang only once the store commits", async () => {
    applyLanguage("en");
    let finish: () => void = () => undefined;
    store.write.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => {
            store.data.uiLanguage = "zh-CN";
            resolve(store.data);
          };
        }),
    );
    const user = userEvent.setup();
    render(<View />);
    await user.click(
      screen.getByRole("combobox", { name: "Interface language" }),
    );
    await user.click(await screen.findByRole("option", { name: "简体中文" }));
    expect(store.write).toHaveBeenCalledWith({ uiLanguage: "zh-CN" });
    expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
    await act(async () => finish());
    expect(screen.getByRole("heading", { name: "设置" })).toBeVisible();
    expect(screen.getByText("feature/Changes")).toBeVisible();
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(localStorage.getItem("gd-ui-language")).toBe("zh-CN");
  });

  it("responds to shared-origin window changes without reloading", () => {
    initLanguage();
    applyLanguage("en");
    render(<View />);
    act(() =>
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "gd-ui-language",
          newValue: "zh-CN",
        }),
      ),
    );
    expect(screen.getByRole("heading", { name: "设置" })).toBeVisible();
    expect(document.documentElement.lang).toBe("zh-CN");
  });

  it("does not change the UI when the settings write fails", async () => {
    applyLanguage("en");
    store.write.mockRejectedValueOnce(new Error("settings unavailable"));
    const user = userEvent.setup();
    render(<View />);
    await user.click(
      screen.getByRole("combobox", { name: "Interface language" }),
    );
    await user.click(await screen.findByRole("option", { name: "简体中文" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
    expect(
      await screen.findByText(
        "Could not save the interface language. Try again.",
      ),
    ).toBeVisible();
  });
});
