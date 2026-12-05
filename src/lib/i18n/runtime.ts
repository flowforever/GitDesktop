import { useSyncExternalStore } from "react";
import {
  isLanguagePreference,
  type LanguagePreference,
  resolveLanguage,
  type UiLanguage,
} from "./locale";
import { zhCN } from "./zh-CN";

const MIRROR_KEY = "gd-ui-language";
const subscribers = new Set<() => void>();
let preference: LanguagePreference = "system";
let language: UiLanguage = "en";
let initialized = false;

function systemLanguage(): string {
  return navigator.languages?.[0] ?? navigator.language ?? "en";
}

function apply(next: LanguagePreference) {
  preference = next;
  const resolved = resolveLanguage(next, systemLanguage());
  document.documentElement.lang = resolved;
  if (language === resolved) return;
  language = resolved;
  for (const callback of subscribers) callback();
}

/** The durable preference lives in AppSettings; mirror only a committed value. */
export function applyLanguage(next: LanguagePreference): void {
  apply(next);
  try {
    localStorage.setItem(MIRROR_KEY, next);
  } catch {
    // A restricted webview can still use the application settings store.
  }
}

export function initLanguage(): void {
  if (initialized) return;
  initialized = true;
  try {
    const mirror: unknown = localStorage.getItem(MIRROR_KEY);
    if (isLanguagePreference(mirror)) preference = mirror;
  } catch {
    // No mirror, use the OS locale until settings load.
  }
  apply(preference);
  window.addEventListener("languagechange", () => apply(preference));
  window.addEventListener("storage", (event) => {
    if (event.key === MIRROR_KEY && isLanguagePreference(event.newValue)) {
      apply(event.newValue);
    }
  });
}

function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  return () => subscribers.delete(callback);
}
const snapshot = () => language;

export type Translate = (english: string) => string;
type Dictionary = Partial<Record<string, string>>;
const source: Readonly<Dictionary> = Object.freeze(
  Object.assign(Object.create(null), zhCN),
);
export function translate(language: UiLanguage, english: string): string {
  return language === "zh-CN" ? (source[english] ?? english) : english;
}

export function useLanguage(): UiLanguage {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Translate app-owned copy only. Never pass a filename, message, branch name,
 * code, generated response or provider-supplied string here. */
export function useT(): Translate {
  return useLanguage() === "zh-CN" ? zh : en;
}
const en: Translate = (english) => english;
const zh: Translate = (english) => translate("zh-CN", english);
