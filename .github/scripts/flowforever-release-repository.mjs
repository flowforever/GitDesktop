// Repository name can change; the owner, repository ID, and legacy feed must not.
import assert from "node:assert/strict";

export const legacyRepository = "flowforever/GitDesktop";
const renamedRepository = "flowforever/GitEverything";
const repositoryId = "1460836179";

export function releaseRepository(env = process.env) {
  return env.GITHUB_REPOSITORY === renamedRepository ? renamedRepository : legacyRepository;
}

export function assertReleaseRepository(env = process.env) {
  assert.equal(env.GITHUB_REPOSITORY_ID, repositoryId, "Unexpected release repository ID");
  assert.equal(env.GITHUB_REPOSITORY, releaseRepository(env), "Unexpected release repository name");
}
