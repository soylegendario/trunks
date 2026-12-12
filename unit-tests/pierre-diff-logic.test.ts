import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseUnifiedPatch } from "../src/lib/pierre-diff-logic.ts";

describe("pierre-diff-logic", () => {
  it("parses every file in a unified Git patch", () => {
    const patch = [
      "diff --git a/src/first.ts b/src/first.ts",
      "index 1111111..2222222 100644",
      "--- a/src/first.ts",
      "+++ b/src/first.ts",
      "@@ -1 +1 @@",
      "-const value = 1;",
      "+const value = 2;",
      "diff --git a/src/second.rs b/src/second.rs",
      "index 3333333..4444444 100644",
      "--- a/src/second.rs",
      "+++ b/src/second.rs",
      "@@ -1 +1 @@",
      "-let value = 1;",
      "+let value = 2;",
      "",
    ].join("\n");

    const files = parseUnifiedPatch(patch);

    assert.deepEqual(files.map((file) => file.name), ["src/first.ts", "src/second.rs"]);
    assert.equal(files[0].hunks.length, 1);
    assert.equal(files[1].hunks.length, 1);
  });

  it("returns no files for an empty patch", () => {
    assert.deepEqual(parseUnifiedPatch(""), []);
  });
});