import { test } from "node:test";
import assert from "node:assert/strict";
import type { GitStatusEntry } from "../src/lib/git.ts";
import { getFileTreeDirectoryStatuses, getFileTreeStatus } from "../src/lib/file-tree-logic.ts";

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

test("file tree statuses propagate to every ancestor directory", () => {
  const directories = getFileTreeDirectoryStatuses([
    status({ path: "src/components/nested/new.ts", kind: "untracked" }),
    status({ path: "src/components/other.ts", worktree_status: "M" }),
  ]);

  assert.equal(directories.get("src/components/nested")?.kind, "added");
  assert.equal(directories.get("src/components")?.kind, "modified");
  assert.equal(directories.get("src")?.kind, "modified");
  assert.equal(directories.has("src/component"), false);
});

test("file tree directory status uses a stable priority for mixed states", () => {
  const mixedStatuses = [
    status({ path: "src/added.ts", kind: "untracked" }),
    status({ path: "src/modified.ts", worktree_status: "M" }),
  ];
  assert.equal(getFileTreeDirectoryStatuses(mixedStatuses).get("src")?.kind, "modified");

  const directories = getFileTreeDirectoryStatuses([
    ...mixedStatuses,
    status({ path: "src/conflicted.ts", kind: "conflicted", worktree_status: "U" }),
  ]);

  assert.equal(directories.get("src")?.kind, "conflicted");
  assert.equal(getFileTreeDirectoryStatuses([status({ path: "root.ts", worktree_status: "M" })]).size, 0);
});