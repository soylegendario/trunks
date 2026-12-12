import { test } from "node:test";
import assert from "node:assert/strict";
import { updateFileScrollPosition } from "../src/lib/file-view-logic.ts";

test("file scroll positions are retained independently for code and Markdown", () => {
  const markdown = updateFileScrollPosition({}, "markdown", { top: 240, left: 12 });
  const both = updateFileScrollPosition(markdown, "code", { top: 480, left: 24 });

  assert.deepEqual(both, {
    markdown: { top: 240, left: 12 },
    code: { top: 480, left: 24 },
  });
});

test("unchanged file scroll positions preserve the existing state", () => {
  const positions = { code: { top: 120, left: 8 } };
  assert.equal(updateFileScrollPosition(positions, "code", { top: 120, left: 8 }), positions);
});