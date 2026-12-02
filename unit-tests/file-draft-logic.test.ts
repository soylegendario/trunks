import { test } from "node:test";
import assert from "node:assert/strict";
import { fileTabId } from "../src/lib/center-tab-logic.ts";
import {
  acceptExternalFileVersion,
  createFileDraft,
  editFileDraft,
  hasDirtyFileDrafts,
  isFileDraftConflicted,
  isFileDraftDirty,
  markFileDraftSaved,
  observeExternalFile,
  rebaseFileDraftOntoExternal,
  removeFileDraft,
  setFileDraft,
} from "../src/lib/file-draft-logic.ts";

test("drafts are keyed independently by stable file-tab identity", () => {
  const firstId = fileTabId("/repo", "file", false, "src/a.ts");
  const secondId = fileTabId("/repo", "file", false, "src/b.ts");
  const firstDraft = editFileDraft(createFileDraft("a", "rev-a"), "edited a");
  const secondDraft = editFileDraft(createFileDraft("b", "rev-b"), "edited b");

  const drafts = setFileDraft(setFileDraft({}, firstId, firstDraft), secondId, secondDraft);

  assert.equal(drafts[firstId], firstDraft);
  assert.equal(drafts[secondId], secondDraft);
  assert.deepEqual(removeFileDraft(drafts, firstId), { [secondId]: secondDraft });
});

test("dirty draft detection includes unresolved external conflicts", () => {
  const clean = createFileDraft("original", "rev-1");
  const conflicted = observeExternalFile(
    editFileDraft(clean, "local edit"),
    "external edit",
    "rev-2"
  );

  assert.equal(hasDirtyFileDrafts({ clean }), false);
  assert.equal(hasDirtyFileDrafts({ clean, conflicted }), true);
});

test("draft dirty state follows edits and successful saves", () => {
  const clean = createFileDraft("original", "rev-1");
  const edited = editFileDraft(clean, "changed");

  assert.equal(isFileDraftDirty(clean), false);
  assert.equal(isFileDraftDirty(edited), true);
  assert.equal(isFileDraftDirty(editFileDraft(edited, "original")), false);
  assert.deepEqual(markFileDraftSaved(edited, "rev-2"), {
    baseContent: "changed",
    content: "changed",
    baseRevision: "rev-2",
  });
});

test("edits made while a save is in flight remain dirty against the saved revision", () => {
  const submitted = editFileDraft(createFileDraft("original", "rev-1"), "submitted");
  const saved = markFileDraftSaved(submitted, "rev-2");
  const latest = editFileDraft(saved, "typed while saving");

  assert.equal(latest.baseContent, "submitted");
  assert.equal(latest.baseRevision, "rev-2");
  assert.equal(latest.content, "typed while saving");
  assert.equal(isFileDraftDirty(latest), true);
});

test("external updates refresh clean drafts without creating conflicts", () => {
  const draft = createFileDraft("original", "rev-1");

  assert.deepEqual(observeExternalFile(draft, "external", "rev-2"), {
    baseContent: "external",
    content: "external",
    baseRevision: "rev-2",
  });
});

test("external updates preserve dirty drafts and expose explicit resolutions", () => {
  const edited = editFileDraft(createFileDraft("original", "rev-1"), "local edit");
  const conflicted = observeExternalFile(edited, "external edit", "rev-2");

  assert.equal(conflicted.content, "local edit");
  assert.equal(isFileDraftDirty(conflicted), true);
  assert.equal(isFileDraftConflicted(conflicted), true);
  assert.deepEqual(acceptExternalFileVersion(conflicted), {
    baseContent: "external edit",
    content: "external edit",
    baseRevision: "rev-2",
  });
  assert.deepEqual(rebaseFileDraftOntoExternal(conflicted), {
    baseContent: "external edit",
    content: "local edit",
    baseRevision: "rev-2",
  });
});

test("a matching external version clears conflict without overwriting a different draft", () => {
  const edited = editFileDraft(createFileDraft("original", "rev-1"), "local edit");
  const conflicted = observeExternalFile(edited, "external edit", "rev-2");
  const returnedToBase = observeExternalFile(conflicted, "original", "rev-1");

  assert.equal(returnedToBase.content, "local edit");
  assert.equal(isFileDraftConflicted(returnedToBase), false);
  assert.equal(isFileDraftDirty(returnedToBase), true);
});