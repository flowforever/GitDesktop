import { createContext } from "react";
import type { ExpectedGitLabComparison } from "@/lib/git/types";

/** Preserve the old comparison for mounted file views while a refresh stages
 * the next one. A retained view can still display its existing cached reads. */
export const ReviewComparisonContext = createContext<{
  comparison?: ExpectedGitLabComparison;
  held: boolean;
}>({ held: false });
