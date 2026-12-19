import { expect, it, vi } from "vitest";
import { loadPackageSource } from "@/features/pulls/definition/load-package-source";
import { installTransport } from "@/lib/transport";

const commit = "a".repeat(40);
const revision = {
  commit,
  repoPath: "/registered/source",
  repoName: "source",
  ref: "v1.2.3",
  basis: "manual" as const,
  packageDirectory: "packages/sdk/",
};

it("reads only lazy tracked imports from the chosen immutable package", async () => {
  let active = true;
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>) => {
      if (command === "git_code_snapshot_listing") {
        return {
          revision: commit,
          paths: [
            "packages/sdk/package.json",
            "packages/sdk/src/index.ts",
            "packages/private/index.ts",
            "packages/sdk/node_modules/other/index.ts",
            "packages/sdk/secret.txt",
          ].map((path) => ({ path, undecodable: false })),
        };
      }
      expect(command).toBe("git_code_snapshot_file");
      expect(args).toMatchObject({
        repoPath: revision.repoPath,
        revision: commit,
        filePath: "packages/sdk/src/index.ts",
      });
      return { base64: "c291cmNl" };
    },
  );
  installTransport({
    invoke: async <T>(command: string, args?: Record<string, unknown>) =>
      (await invoke(command, args)) as T,
  });
  const source = await loadPackageSource(
    revision,
    "@demo/sdk",
    () => active,
    (file) => atob(file?.base64 ?? ""),
  );
  expect(source?.origins.size).toBe(2);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(await source?.read("node_modules/@demo/sdk/src/index.ts")).toBe(
    "source",
  );
  expect(
    await source?.read("node_modules/@demo/sdk/../../private/index.ts"),
  ).toBeNull();
  active = false;
  expect(await source?.read("node_modules/@demo/sdk/src/index.ts")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
});
