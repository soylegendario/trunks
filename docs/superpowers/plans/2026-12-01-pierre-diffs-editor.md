# Pierre Diffs and Lightweight File Editor — Implementation Plan

> This is a future implementation roadmap. It is not approval to add editing to the current product scope.

**Goal:** Evolve Trunks' read-only diff and file inspection into a shared `@pierre/diffs` surface, then—only after the product-scope gate—an optional lightweight editor for existing text files.

**Architecture:** The shared Svelte adapter (`PierreCodeSurface.svelte`) parses unified Git patches with `parsePatchFiles` and renders their metadata through vanilla `FileDiff`; it also renders worktree file contents through vanilla `File`. Diff tabs and file tabs remain read-only in the delivered phases. Any future editing is available only in file tabs, with Rust as the sole write boundary and optimistic revision checks; draft state would live in page/tab state.

**Tech Stack:** Svelte 5, TypeScript, `@pierre/diffs`, Tauri 2, Rust, Node test runner (`npm run test:unit`), Cargo tests.

**Spec:** [`docs/superpowers/specs/2026-12-01-pierre-diffs-editor-design.md`](../specs/2026-12-01-pierre-diffs-editor-design.md)

## Global Constraints

- **Scope gate:** Editing is outside the currently approved read-only scope in `docs/intent.md` and `docs/spec.md`. Before starting Task 3 or any work that enables file writes, update those documents in line with `AGENTS.md` and obtain product-owner approval. Tasks 1–2 must not enable editing.
- Worktree, staged, and commit diffs are always read-only. Only a file tab for an existing worktree file may be editable; never edit a diff or commit snapshot.
- Keep Trunks a lightweight workspace, not an IDE: no LSP, advanced completion, refactoring, debugging, file creation/rename/delete, or Electron/Monaco migration.
- Keep drafts in memory, keyed by file-tab identity. They survive tab switches and viewer unmounts, but not a forced close or restart; warn before discarding a dirty draft.
- Rust is the only write boundary. Accept only existing, regular, UTF-8 text files within the existing size limit; revalidate worktree containment and symlink components, compare the expected revision, and use an atomic replacement while preserving required metadata.
- External changes must surface as conflicts; polling must never silently replace a dirty draft or overwrite a newer file.
- Preserve Markdown code, preview, and split modes. Do not mark replacement-decoded invalid UTF-8 as editable.
- Review the exact `@pierre/diffs` version and license in `DEPENDENCY-LICENSE-REVIEW.md`; verify worker loading/bundling in the Tauri build before accepting the dependency.
- Keep the existing Git patch contracts unless the spec and an implementation finding require a documented change. Commit only when explicitly requested.

## Review Focus

- Unified patches from worktree and commit views render correctly, including empty and truncated states, without gaining edit controls.
- File rendering preserves Markdown modes, loading/errors, unsupported-content behavior, and the current file-size boundary.
- Switching away from a dirty file tab and back restores its exact draft; external changes are visible as conflicts and never silently win.
- Save rejects traversal, symlink escapes, non-regular/missing files, oversized or non-UTF-8 content, and stale revisions; a failed write leaves no partial file.
- Tauri production packaging resolves Pierre workers and themes on supported platforms.

---

### Task 1: Integrate Pierre into read-only diff viewers

**Files:**
- Create: `src/lib/components/PierreCodeSurface.svelte`
- Modify: `src/lib/components/DiffViewer.svelte`, `src/lib/components/CommitDiffViewer.svelte`, `package.json`, `package-lock.json`, `DEPENDENCY-LICENSE-REVIEW.md`
- Add/update tests under `unit-tests/` where meaningful

**Deliverable:** Worktree and commit patches render through the shared adapter using Pierre's unified-patch support. Existing load/error/empty/truncated behavior remains intact, and every diff remains read-only.

- [x] **Step 1: Dependency and integration review.** Confirm the candidate version, license, browser support, package size, Svelte/DOM integration API, and worker requirements. Record the decision in `DEPENDENCY-LICENSE-REVIEW.md`; do not install until the review is acceptable.
- [x] **Step 2: Implement the shared read-only adapter.** Parse the existing Git unified patch with `parsePatchFiles`, render each resulting file diff with vanilla `FileDiff`, and add lifecycle-safe mount/update/dispose handling, theme conventions, and worker-pool reuse. Do not expose edit options.
- [x] **Step 3: Migrate diff surfaces.** Update `DiffViewer.svelte` and `CommitDiffViewer.svelte`; preserve commit loading-once behavior and all status messages, including `truncated`.
- [ ] **Step 4: Validate.** Run `npm run check`, `npm run build`, and `npm run test:unit`. Verify the production Tauri build can load/bundle workers and manually inspect worktree, staged, commit, empty, and truncated diffs. Confirm no edit affordance exists.
  - Automated checks passed: `npm run check` (0 warnings), `npm run build`, `npm run test:unit` (150 tests), and macOS `npm run tauri build -- --bundles app`; the worker is 11,012 kB uncompressed and the app bundle is 11.63 MiB. Manual GUI inspection of the listed diff cases is still pending, so phase acceptance is not yet fully closed.
- [ ] **Exit criteria:** Both diff viewers use the shared Pierre adapter, all diffs remain read-only, existing status behavior is preserved, and dependency/license/worker review is recorded.

---

### Task 2: Add syntax-highlighted file inspection and preserve Markdown

**Files:**
- Modify: `src/lib/components/PierreCodeSurface.svelte`, `src/lib/components/FileViewer.svelte`
- Add/update tests under `unit-tests/` where meaningful

**Deliverable:** Supported text files use Pierre's `File` surface for read-only inspection; file tabs and Markdown preview remain behaviorally compatible. This task does not enable editing.

- [x] **Step 1: Extend the adapter for files.** Add a file-rendering mode with safe update/teardown behavior, theme alignment, and unsupported-content handling; keep edit APIs and controls disabled.
- [x] **Step 2: Integrate `FileViewer`.** Preserve the existing loading/error states, read-size limit, polling semantics, and Markdown `Código`, `Vista previa`, and split modes.
- [ ] **Step 3: Validate.** Run `npm run check`, `npm run build`, and `npm run test:unit`. Manually verify common source files, Markdown modes, empty text, unsupported/binary content, and updates. Recheck Tauri worker packaging.
  - Automated checks passed: `npm run check` (0 warnings), `npm run build`, `npm run test:unit` (150 tests), and macOS `npm run tauri build -- --bundles app`; the worker remains 11,012 kB uncompressed and the `.app` bundle is 11.63 MiB. Manual GUI inspection of source files, Markdown modes, empty/error content, and polling updates remains pending.
- [ ] **Exit criteria:** File tabs gain the agreed syntax-highlighted read-only view, Markdown modes are unchanged, and no editor/write API is exposed. Automated checks and Tauri packaging pass; close acceptance after the pending manual UI review.

---

### Gate before Task 3: approve the product-scope change

- [ ] Update `docs/intent.md` and `docs/spec.md` to describe the narrowly bounded, optional editing capability and its safety/privacy limits.
- [ ] Obtain explicit product-owner approval of those scope changes before implementing any write command or enabling editor mode.
- [ ] If approval is not granted, stop after Tasks 1–2; do not implement Tasks 3–4.

---

### Task 3: Add versioned reads and safe Rust writes

**Files:**
- Modify: `src-tauri/src/git.rs`, `src-tauri/src/lib.rs`, `src/lib/git.ts`
- Add Rust tests in the existing Git test module

**Deliverable:** The native API identifies editable text safely and supports an optimistic, atomic save for an existing worktree file. This task is blocked until the scope gate is approved.

**Proposed contracts (final revision representation is chosen and documented during implementation):**
- `git_read_file(worktree_path, file_path) -> { content, revision, editable }`
- `git_write_file(worktree_path, file_path, content, expected_revision) -> { revision }`
- A revision mismatch returns a conflict and never overwrites the newer contents.

- [ ] **Step 1: Versioned reads.** Return a revision tied to the original bytes and mark content editable only when it is valid UTF-8 text within current limits; replacement-decoded content must not be saveable.
- [ ] **Step 2: Safe write command.** Revalidate canonical worktree containment, path components/symlinks, regular-file status, size and UTF-8; compare `expected_revision`; write via a same-filesystem atomic replacement and preserve required file metadata. Define useful conflict/error results.
- [ ] **Step 3: Register and wrap the command.** Register `git_write_file` in Tauri and expose typed read/write contracts through `src/lib/git.ts`.
- [ ] **Step 4: Test and validate.** Add Rust tests for successful saves, stale revisions, traversal, symlink escapes, missing/non-regular files, invalid UTF-8, size limits, and atomic-failure behavior. Run `cargo test --manifest-path src-tauri/Cargo.toml` and `npm run check`.
- [ ] **Exit criteria:** Rust is the only writer; invalid or stale writes are rejected without partial writes; tests cover positive and negative cases.

---

### Task 4: Enable lightweight editing in file tabs

**Files:**
- Modify: `src/lib/components/PierreCodeSurface.svelte`, `src/lib/components/FileViewer.svelte`, `src/routes/+page.svelte`, `src/lib/git.ts`
- Add draft logic under `src/lib/` and unit tests under `unit-tests/`

**Deliverable:** Eligible file tabs can be edited and explicitly saved. Drafts survive tab switches/unmounts in the running process; diffs remain read-only.

- [ ] **Step 1: Model drafts in page/tab state.** Key each draft by file-tab identity and retain base content, edited content, and base revision; derive dirty state without storing drafts on disk.
- [ ] **Step 2: Connect the editor.** Load Pierre's editing API on demand only for eligible file tabs. Keep worktree, staged, and commit diff tabs read-only. Preserve Markdown preview/split modes and define how they interact with a dirty draft.
- [ ] **Step 3: Save and handle conflicts.** Save explicitly through the Rust command. Polling must not replace a dirty draft; detect external changes and present a conflict resolution path that never silently overwrites either version.
- [ ] **Step 4: Protect tab and application closure.** Warn before closing a dirty file tab or normally closing the application and allow cancellation; switching tabs/worktrees and viewer unmounts must retain the in-memory draft. Do not claim recovery after a forced close/restart.
- [ ] **Step 5: Test and validate.** Add unit tests for draft identity, dirty/clean transitions, tab-switch restoration, polling, tab/app close cancellation, save success, and external conflict. Run `npm run check`, `npm run build`, `npm run test:unit`, and `cargo test --manifest-path src-tauri/Cargo.toml`; manually exercise the full editing flow.
- [ ] **Exit criteria:** Eligible existing text files save safely; drafts persist across in-session navigation; stale writes conflict; closing a dirty tab is guarded; every diff surface remains read-only.

---

## Final acceptance

- [ ] All four tasks that pass the product-scope gate meet their exit criteria; if the gate is not approved, only read-only Tasks 1–2 may be delivered.
- [ ] Run `npm run check && npm run build`, `npm run test:unit`, and `cargo test --manifest-path src-tauri/Cargo.toml` for the completed implementation.
- [ ] Complete manual checks for Pierre rendering, Tauri workers, Markdown modes, tab/draft lifecycle, conflict handling, and read-only diffs.
- [ ] Update `AGENTS.md` status and add a `README.md` Changelog entry only when a user-facing capability is actually incorporated, following repository guidelines.