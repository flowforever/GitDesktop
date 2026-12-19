import {
  readReviewSymbols,
  resolveReviewDefinition,
} from "./review-definition-engine";
import type { ReviewDefinitionInput } from "./review-definition-types";

import { resolveReviewReferences } from "./review-reference-engine";

type SymbolRequest = { kind: "symbols"; path: string; text: string };

self.onmessage = ({
  data,
}: MessageEvent<ReviewDefinitionInput | SymbolRequest>) => {
  try {
    self.postMessage(
      "kind" in data
        ? { symbols: readReviewSymbols(data.path, data.text) }
        : {
            result:
              data.mode === "references"
                ? { read: [], ...resolveReviewReferences(data) }
                : resolveReviewDefinition(data),
          },
    );
  } catch {
    self.postMessage({ error: true });
  }
};
