import { describe, expect, it } from "vitest";
import { resolveReviewDefinition } from "@/features/pulls/definition/review-definition-engine";

function resolve(
  path: string,
  text: string,
  symbol: string,
  repository: Record<string, string>,
) {
  const files = { [path]: text } as Record<string, string>;
  const tracked = { ...repository, [path]: text };
  const lines = text.split("\n");
  const line = lines.length;
  const lineText = lines[line - 1];
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = resolveReviewDefinition({
      path,
      line,
      lineText,
      column: lineText.indexOf(symbol),
      files,
      paths: Object.keys(tracked),
    });
    if (!result.read.length) return result.targets;
    for (const name of result.read) files[name] = tracked[name];
  }
  throw new Error("did not settle");
}

describe("MR snapshot definition resolver", () => {
  it("finds same-file functions for JavaScript", () => {
    const text = "function sum() { return 1; }\nsum();";
    expect(resolve("src/main.js", text, "sum", {})).toEqual([
      { path: "src/main.js", line: 1, column: 9, name: "sum" },
    ]);
  });

  it("walks TSX through a re-export and the tracked alias config", () => {
    const text =
      'import { Total } from "@/ui";\nexport const page = <Total />;';
    expect(
      resolve("src/page.tsx", text, "Total", {
        "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
        "src/ui/index.ts": 'export { Total } from "./total";',
        "src/ui/total.tsx": "export function Total() { return <strong/>; }",
      }),
    ).toEqual([
      { path: "src/ui/total.tsx", line: 1, column: 16, name: "Total" },
    ]);
  });

  it("resolves a JSX component from a tracked JS re-export", () => {
    const text = 'import { Pane } from "./ui";\nexport const view = <Pane />;';
    expect(
      resolve("src/view.jsx", text, "Pane", {
        "src/ui.js": 'export { Pane } from "./pane.jsx";',
        "src/pane.jsx": "export function Pane() { return <div/>; }",
      })[0],
    ).toMatchObject({ path: "src/pane.jsx", line: 1, name: "Pane" });
  });

  it("does not reuse text or line positions from a different commit", () => {
    const path = "src/index.ts";
    const old = "function total() { return 1; }\ntotal();";
    const next = "\nfunction total() { return 2; }\ntotal();";
    expect(resolve(path, old, "total", {})[0]?.line).toBe(1);
    expect(resolve(path, next, "total", {})[0]?.line).toBe(2);
    expect(
      resolveReviewDefinition({
        path,
        line: 2,
        column: 0,
        lineText: "total();",
        files: { [path]: next },
        paths: [path],
      }),
    ).toEqual({ read: [], targets: [] });
  });

  it("does not search outside tracked source when a dependency is missing", () => {
    const text = 'import { foo } from "untracked-dependency";\nfoo();';
    expect(resolve("src/index.ts", text, "foo", {})).toEqual([]);
  });
});

describe("same-snapshot workspace packages", () => {
  const path = "apps/web/src/index.ts";
  const consumer = 'import { total } from "@demo/utils/math";\ntotal();';
  const manifest =
    '{"name":"@demo/utils","exports":{"./math":"./src/math.ts"}}';
  const repository = {
    "packages/utils/package.json": manifest,
    "packages/utils/src/math.ts": "export function total() { return 1; }",
  };

  it("opens unchanged subpath exports at the selected revision", () => {
    expect(resolve(path, consumer, "total", repository)).toEqual([
      {
        path: "packages/utils/src/math.ts",
        line: 1,
        column: 16,
        name: "total",
      },
    ]);
    expect(
      resolve(path, consumer, "total", {
        ...repository,
        "packages/utils/src/math.ts": "\nexport function total() { return 2; }",
      })[0]?.line,
    ).toBe(2);
  });

  it("does not pick an arbitrary duplicate package", () => {
    expect(
      resolve(path, consumer, "total", {
        ...repository,
        "packages/other/package.json": manifest,
        "packages/other/src/math.ts": "export function total() { return 3; }",
      }),
    ).toEqual([]);
  });
});

describe("static package import provenance", () => {
  const path = "src/main.ts";
  function unresolved(text: string, symbol: string) {
    const lines = text.split("\n");
    const lineText = lines[lines.length - 1];
    return resolveReviewDefinition({
      path,
      line: lines.length,
      column: lineText.lastIndexOf(symbol),
      lineText,
      paths: [path],
      files: { [path]: text },
    }).unresolvedPackageImport;
  }

  it("binds aliased and namespace calls to the exact import specifier", () => {
    expect(
      unresolved(
        'import { calculate as run } from "@demo/sdk/math";\nrun();',
        "run",
      ),
    ).toEqual({ packageName: "@demo/sdk", specifier: "@demo/sdk/math" });
    expect(
      unresolved(
        'import * as math from "@demo/sdk/math";\nmath.calculate();',
        "calculate",
      ),
    ).toEqual({ packageName: "@demo/sdk", specifier: "@demo/sdk/math" });
  });

  it("does not infer a package from an unrelated property, string or relative import", () => {
    expect(
      unresolved('import { run } from "sdk";\nother.run();', "run"),
    ).toBeUndefined();
    expect(
      unresolved('import { run } from "sdk";\n"run";', "run"),
    ).toBeUndefined();
    expect(
      unresolved('import { run } from "./local";\nrun();', "run"),
    ).toBeUndefined();
  });
});
