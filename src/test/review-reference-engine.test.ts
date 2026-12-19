import { describe, expect, it } from "vitest";
import { resolveReviewReferences } from "@/features/pulls/definition/review-reference-engine";

const file = "packages/sdk/src/index.ts";
const lineText =
  "export function validateOrder(order: string) { return order; }";
const consumer = "apps/web/src/order.ts";
const admin = "apps/admin/src/order.ts";
const unrelated = "apps/other/src/order.ts";
const files = {
  [file]: lineText,
  "packages/sdk/tsconfig.json": "{}",
  "packages/sdk/package.json": '{"name":"@demo/sdk","types":"./src/index.ts"}',
  "apps/web/tsconfig.json":
    '{"compilerOptions":{"paths":{"@sdk":["../../packages/sdk/src/index.ts"]}}}',
  [consumer]:
    'import { validateOrder as validate } from "@sdk";\nvalidate("web");',
  "apps/admin/tsconfig.json": "{}",
  [admin]:
    'import { validateOrder } from "@demo/sdk";\nvalidateOrder("admin");',
  "apps/other/tsconfig.json": "{}",
  [unrelated]: "export function validateOrder() {}\nvalidateOrder();",
};
const request = {
  path: file,
  line: 1,
  column: lineText.indexOf("validateOrder"),
  lineText,
  paths: Object.keys(files),
  files,
};
describe("review snapshot references", () => {
  it("follows aliases and workspace packages across projects but excludes namesakes", () => {
    const result = resolveReviewReferences(request);
    expect(result.resolved).toBe(true);
    expect(result.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: consumer, line: 2, name: "validate" }),
        expect.objectContaining({
          path: admin,
          line: 2,
          name: "validateOrder",
        }),
      ]),
    );
    expect(result.targets.some(({ path }) => path === unrelated)).toBe(false);
  });

  it("does not use a result from a different revision or an incomplete snapshot silently", () => {
    expect(
      resolveReviewReferences({ ...request, lineText: "old source" }),
    ).toEqual({
      resolved: false,
      partial: false,
      targets: [],
    });
    const result = resolveReviewReferences({
      ...request,
      files: { ...files, [consumer]: null },
    });
    expect(result.partial).toBe(true);
    expect(result.targets.some(({ path }) => path === consumer)).toBe(false);
  });
});
