import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateReleaseVersion,
  determineBump,
  parseVersion,
  replaceCargoLockVersion,
  verifyTag,
} from "../scripts/auto-version.ts";

test("the first tag establishes the current version as baseline", () => {
  assert.deepEqual(calculateReleaseVersion("0.1.0", null, []), {
    version: "0.1.0",
    baseline: true,
    skip: false,
  });
});

test("feat bumps minor and resets patch", () => {
  assert.equal(calculateReleaseVersion("0.1.4", "v0.1.4", ["feat: add x (#1)"]).version, "0.2.0");
});

test("fix, perf and refactor bump patch", () => {
  for (const type of ["fix", "perf", "refactor"]) {
    assert.equal(calculateReleaseVersion("0.2.0", "v0.2.0", [`${type}(ui): y (#2)`]).version, "0.2.1");
  }
});

test("a breaking marker bumps major", () => {
  assert.equal(calculateReleaseVersion("0.2.1", "v0.2.1", ["feat!: drop z"]).version, "1.0.0");
  assert.equal(
    calculateReleaseVersion("1.2.3", "v1.2.3", ["fix: y\n\nBREAKING CHANGE: config renamed"]).version,
    "2.0.0",
  );
});

test("the highest bump among commits wins", () => {
  assert.equal(determineBump(["fix: a", "feat: b", "docs: c"]), "minor");
});

test("docs, chore, test, ci and non-conventional commits do not release", () => {
  const result = calculateReleaseVersion("0.2.0", "v0.2.0", [
    "docs: a",
    "chore(release): v0.2.0",
    "test: b",
    "ci: c",
    "Merge branch 'main'",
  ]);
  assert.equal(result.skip, true);
});

test("manifest and latest tag versions must match", () => {
  assert.throws(() => calculateReleaseVersion("1.2.0", "v1.1.0", ["feat: a"]), /does not match/);
});

test("semantic versions must use three numeric components", () => {
  assert.deepEqual(parseVersion("1.2.3"), { major: 1, minor: 2, patch: 3, value: "1.2.3" });
  assert.equal(parseVersion("v1.2.3"), null);
  assert.equal(parseVersion("1.2"), null);
});

test("Cargo.lock only changes the trunks package version", () => {
  const lock = '[[package]]\nname = "other"\nversion = "0.1.0"\n\n[[package]]\nname = "trunks"\nversion = "0.1.0"\n';
  assert.equal(
    replaceCargoLockVersion(lock, "0.2.0"),
    '[[package]]\nname = "other"\nversion = "0.1.0"\n\n[[package]]\nname = "trunks"\nversion = "0.2.0"\n',
  );
});

test("a Cargo.lock without the trunks package is rejected", () => {
  assert.throws(() => replaceCargoLockVersion('[[package]]\nname = "other"\nversion = "1.0.0"\n', "0.2.0"), /Cargo.lock/);
});

test("a release tag equal to the manifest version is accepted", () => {
  assert.equal(verifyTag("v1.2.3", "1.2.3"), "1.2.3");
});

test("a release tag that differs from the manifest version is rejected", () => {
  assert.throws(() => verifyTag("v1.2.4", "1.2.3"), /does not match/);
});

test("malformed release tags are rejected", () => {
  for (const tag of ["1.2.3", "v1.2", "v1.2.3-rc1", "v01.2.3", "release-1.2.3", ""]) {
    assert.throws(() => verifyTag(tag, "1.2.3"), /Invalid release tag/, tag);
  }
});
