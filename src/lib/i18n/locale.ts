export const LANGUAGE_PREFERENCES = ["system", "en", "zh-CN"] as const;
export type LanguagePreference = (typeof LANGUAGE_PREFERENCES)[number];
export type UiLanguage = Exclude<LanguagePreference, "system">;

export function isLanguagePreference(
  value: unknown,
): value is LanguagePreference {
  return LANGUAGE_PREFERENCES.some((item) => item === value);
}

/** Only Simplified Chinese is offered. An unsupported system locale falls back
 * to English; users can still choose Simplified Chinese explicitly. */
export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguage: string,
): UiLanguage {
  if (preference !== "system") return preference;
  return /^zh(?:$|-(?:hans(?:-|$)|cn(?:-|$)|sg(?:-|$)))/i.test(systemLanguage)
    ? "zh-CN"
    : "en";
}
