export const DEFAULT_MR_REVIEW_PROMPT = [
  "Review the changes in this merge request for correctness, regressions, and missing tests.",
  "Prioritize actionable findings. For each one, give its severity, a file and line link, and why it matters.",
  "If you find no issues, say so and note any gaps in what you verified. Do not edit files or post comments.",
].join("\n\n");

const storageKey = "gitdesktop.mr-review-prompt";

export function readMrReviewPrompt(): string {
  try {
    return localStorage.getItem(storageKey)?.trim() || DEFAULT_MR_REVIEW_PROMPT;
  } catch {
    return DEFAULT_MR_REVIEW_PROMPT;
  }
}

export function saveMrReviewPrompt(prompt: string): boolean {
  const value = prompt.trim();
  if (!value) return false;
  try {
    localStorage.setItem(storageKey, value);
    return true;
  } catch {
    return false;
  }
}
