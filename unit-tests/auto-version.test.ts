import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateReleaseVersion, parseVersion } from "../scripts/auto-version.ts";

test("the first tag establishes the current version as baseline", () => {
  assert.deepEqual(calculateReleaseVersion(0, "0.1.0", null), {
    version: "0.1.0",
    baseline: true,
  });
});

test("a major selected before the first tag starts at zero minor and patch", () => {
  assert.deepEqual(calculateReleaseVersion(1, "0.1.0", null), {
    version: "1.0.0",
    baseline: false,
  });
});

test("a merge with the same major increments minor and resets patch", () => {
  assert.deepEqual(calculateReleaseVersion(0, "0.1.0", "v0.1.0"), {
    version: "0.2.0",
    baseline: false,
  });
});

test("a configured major increase starts at zero minor and patch", () => {
  assert.deepEqual(calculateReleaseVersion(1, "0.1.0", "v0.1.0"), {
    version: "1.0.0",
    baseline: false,
  });
});

test("a major lower than the latest tag is rejected", () => {
  assert.throws(() => calculateReleaseVersion(0, "1.2.0", "v1.2.0"), /cannot be lower/);
});

test("manifest and latest tag versions must match", () => {
  assert.throws(() => calculateReleaseVersion(1, "1.2.0", "v1.1.0"), /does not match/);
});

test("semantic versions must use three numeric components", () => {
  assert.deepEqual(parseVersion("1.2.3"), { major: 1, minor: 2, patch: 3, value: "1.2.3" });
  assert.equal(parseVersion("v1.2.3"), null);
  assert.equal(parseVersion("1.2"), null);
});