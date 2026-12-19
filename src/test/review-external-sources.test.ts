import { describe, expect, it, vi } from "vitest";
import {
  dependencySourceIdentity,
  pinnedGitDependencies,
  readRegisteredGitPackageSources,
} from "@/features/pulls/definition/review-external-sources";

import { installTransport } from "@/lib/transport";

const sha = "a".repeat(40);
describe("external package source provenance", () => {
  it("canonicalizes equivalent remotes without carrying credentials, and isolates clones of different forks", () => {
    expect(dependencySourceIdentity("git@github.com:Team/SDK.git")).toBe(
      dependencySourceIdentity("git+https://user:pass@github.com/team/sdk"),
    );
    expect(dependencySourceIdentity("https://github.com/Fork/sdk")).not.toBe(
      dependencySourceIdentity("https://github.com/Team/sdk"),
    );
  });

  it("requires the exact lockfile Git object, not an npm version, same name, tag or ambiguous pair", () => {
    const resolved = `git+ssh://git@github.com/team/sdk.git#${sha}`;
    const packages = {
      "node_modules/@team/sdk": { resolved },
      "node_modules/registry": {
        version: "2.4.1",
        resolved: "https://registry.npmjs.org/x/-/x-2.4.1.tgz",
      },
      "node_modules/tag": {
        resolved: "git+https://github.com/team/tag.git#v1",
      },
      "node_modules/ambiguous": { resolved },
      "node_modules/feature/node_modules/ambiguous": {
        resolved: resolved.replace(sha, "b".repeat(40)),
      },
    };
    expect(pinnedGitDependencies(JSON.stringify({ packages }))).toEqual([
      { name: "@team/sdk", remote: "github.com/team/sdk", commit: sha },
    ]);
  });
  it("reads only registered matching clones and tries another copy if the pin is missing", async () => {
    const invoke = vi.fn(
      async (command: string, args?: Record<string, unknown>) => {
        const path = String(args?.repoPath);
        if (command === "git_remote_url") {
          if (path === "/local/unrelated")
            return "git@github.com:Other/sdk.git";
          return "git@github.com:team/sdk.git";
        }
        if (command === "git_code_snapshot_listing") {
          if (path === "/local/shallow") throw new Error("Object not local");
          expect(path).toBe("/local/full");
          expect(args?.revision).toBe(sha);
          return {
            revision: sha,
            paths: [{ path: "index.ts", undecodable: false }],
          };
        }
        if (command === "git_code_snapshot_file") {
          expect(path).toBe("/local/full");
          expect(args?.revision).toBe(sha);
          return {
            base64: btoa(
              args?.filePath === "package.json"
                ? '{"name":"@team/sdk","types":"./index.ts"}'
                : "export const sdk = 1;",
            ),
          };
        }
        throw new Error(command);
      },
    );
    installTransport({
      invoke: <T>(command: string, args?: Record<string, unknown>) =>
        invoke(command, args) as Promise<T>,
    });
    const files = await readRegisteredGitPackageSources({
      lockfile: JSON.stringify({
        packages: {
          "node_modules/@team/sdk": {
            resolved: `git+ssh://git@github.com/team/sdk.git#${sha}`,
          },
        },
      }),
      repoPaths: [
        "/local/unrelated",
        "/local/shallow",
        "/local/full",
        "/local/full",
      ],
      decode: (data) => (data?.base64 ? atob(data.base64) : null),
      current: () => true,
    });
    expect(files["node_modules/@team/sdk/index.ts"]).toBe(
      "export const sdk = 1;",
    );
    expect(
      invoke.mock.calls.filter(([cmd]) => cmd === "git_remote_url"),
    ).toHaveLength(3);
    expect(
      invoke.mock.calls.some(
        ([cmd, args]) =>
          cmd !== "git_remote_url" && args?.repoPath === "/local/unrelated",
      ),
    ).toBe(false);
  });
});
