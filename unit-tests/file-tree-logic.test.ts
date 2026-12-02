import { test } from "node:test";
import assert from "node:assert/strict";
import type { GitStatusEntry } from "../src/lib/git.ts";
import { getFileTreeStatus } from "../src/lib/file-tree-logic.ts";

function status(overrides: Partial<GitStatusEntry> = {}): GitStatusEntry {
  return {
    path: "src/file.ts",
    index_status: ".",
    worktree_status: ".",
    kind: "tracked",
    original_path: null,
    ...overrides,
  };
}

test("file tree badges identify untracked and added files", () => {
  assert.deepEqual(getFileTreeStatus(status({ kind: "untracked" })), {
    label: "?",
    kind: "added",
    title: "Untracked file",
  });
  assert.deepEqual(getFileTreeStatus(status({ index_status: "A" })), {
    label: "A",
    kind: "added",
    title: "Added file",
  });
});

test("file tree badges identify modified and conflicted files but omit clean files", () => {
  assert.deepEqual(getFileTreeStatus(status({ worktree_status: "M" })), {
    label: "M",
    kind: "modified",
    title: "Modified file",
  });
  assert.deepEqual(getFileTreeStatus(status({ kind: "conflicted", worktree_status: "U" })), {
    label: "U",
    kind: "conflicted",
    title: "Conflicted file",
  });
  assert.equal(getFileTreeStatus(status()), null);
  assert.equal(getFileTreeStatus(undefined), null);
});