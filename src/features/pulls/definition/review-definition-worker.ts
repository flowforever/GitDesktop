import { resolveReviewDefinition } from "./review-definition-engine";
import type { ReviewDefinitionInput } from "./review-definition-types";

self.onmessage = ({ data }: MessageEvent<ReviewDefinitionInput>) => {
  try {
    self.postMessage({ result: resolveReviewDefinition(data) });
  } catch {
    self.postMessage({ error: true });
  }
};
