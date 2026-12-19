import { describe, expect, it } from "vitest";
import {
  lockedRegistryVersion,
  registryVersionTagNames,
} from "@/features/pulls/definition/registry-source-tags";

const name = "@team/sdk";
const path = `node_modules/${name}`;
const entry = {
  resolved: "https://registry.example/sdk/-/sdk-2.4.1-rc.1.tgz",
  version: "2.4.1-rc.1",
};
const lock = (packages: Record<string, unknown>) =>
  JSON.stringify({ packages });

describe("registry source tag candidates", () => {
  it("uses the exact prerelease and supports a scoped workspace tag", () => {
    expect(lockedRegistryVersion(lock({ [path]: entry }), name)).toBe(
      "2.4.1-rc.1",
    );
    expect(registryVersionTagNames(name, entry.version)).toEqual([
      "@team/sdk@2.4.1-rc.1",
      "v2.4.1-rc.1",
      "2.4.1-rc.1",
    ]);
  });

  it("leaves conflicting versions, npm aliases and Git refs unresolved", () => {
    expect(
      lockedRegistryVersion(
        lock({
          [path]: entry,
          [`node_modules/consumer/${path}`]: { ...entry, version: "3.0.0" },
        }),
        name,
      ),
    ).toBeNull();
    expect(
      lockedRegistryVersion(
        lock({ [path]: { ...entry, name: "other" } }),
        name,
      ),
    ).toBeNull();
    expect(
      lockedRegistryVersion(
        lock({
          [path]: {
            ...entry,
            resolved: "git+https://example.org/team/sdk#tag",
          },
        }),
        name,
      ),
    ).toBeNull();
    expect(registryVersionTagNames(name, "2.4.1~1")).toEqual([]);
  });
});
