# Pierre Diffs and Lightweight File Editor — Implementation Plan

> The owner-approved, staged implementation roadmap. The native write API is in Task 3; Task 4 adds the bounded file-tab editor.

**Goal:** Evolve Trunks' read-only diff and file inspection into a shared `@pierre/diffs` surface, followed by a bounded native write API and an optional lightweight editor for existing text files.

**Architecture:** The shared Svelte adapter (`PierreCodeSurface.svelte`) parses unified Git patches with `parsePatchFiles` and renders their metadata through vanilla `FileDiff`; it also renders worktree file contents through vanilla `File`. Diff tabs remain read-only. Eligible file tabs can enter Pierre edit mode, with Rust as the sole write boundary and optimistic revision checks; drafts live in page/tab state.

**Tech Stack:** Svelte 5, TypeScript, `@pierre/diffs`, Tauri 2, Rust, Node test runner (`npm run test:unit`), Cargo tests.

**Spec:** [`docs/superpowers/specs/2026-12-01-pierre-diffs-editor-design.md`](../specs/2026-12-01-pierre-diffs-editor-design.md)

## Global Constraints

- **Scope gate:** The owner approved the bounded editor scope on 2026-12-02, and `docs/intent.md`/`docs/spec.md` record it. Task 3 implemented the safe Rust API; Task 4 adds UI editing controls and in-memory drafts. Tasks 1–2 remain read-only deliveries.
- Worktree, staged, and commit diffs are always read-only. Only a file tab for an existing worktree file may be editable; never edit a diff or commit snapshot.
- Keep Trunks a lightweight workspace, not an IDE: no LSP, advanced completion, refactoring, debugging, file creation/rename/delete, or Electron/Monaco migration.
- Keep drafts in memory, keyed by file-tab identity. They survive tab switches and viewer unmounts, but not a forced close or restart; confirm before discarding a dirty draft or normally closing the application.
- Rust is the only write boundary. Accept only existing, regular, UTF-8 text files within the existing size limit; revalidate worktree containment and symlink components, compare the expected revision, and preserve file permissions during replacement. Ownership, ACLs, and extended attributes are not guaranteed to survive.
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

- [x] Update `docs/intent.md` and `docs/spec.md` to describe the narrowly bounded, optional editing capability and its safety/privacy limits.
- [x] Obtain explicit product-owner approval of those scope changes before implementing any write command or enabling editor mode; the request to implement Task 3 on 2026-12-02 confirms approval.
- [x] Approval granted; proceed with Task 3. Editor mode remains deferred to Task 4.

---

### Task 3: Add versioned reads and safe Rust writes

**Files:**
- Modify: `src-tauri/src/git.rs`, `src-tauri/src/lib.rs`, `src/lib/git.ts`
- Add Rust tests in the existing Git test module

**Deliverable:** The native API identifies editable text safely and supports an optimistic, atomic save for an existing worktree file. The product-scope gate is approved; this task does not expose editing in the UI.

**Contracts (revision representation is `sha256:<lowercase-hex>` over the original bytes):**
- `git_read_file(worktree_path, file_path) -> { content, revision, editable }`
- `git_write_file(worktree_path, file_path, content, expected_revision) -> { revision }`
- A target differing at the final revision check returns a conflict without replacing the observed newer contents; a racing external writer is not protected by a cross-process compare-and-swap.

- [x] **Step 1: Versioned reads.** Return a revision tied to the original bytes and mark content editable only when it is valid UTF-8 text within current limits; replacement-decoded content must not be saveable.
- [x] **Step 2: Safe write command.** Revalidate canonical worktree containment, path components/symlinks, regular-file status, size and UTF-8; compare `expected_revision`; stage beside the target, preserve permissions, then replace with `std::fs::rename`. Its same-filesystem behavior still requires Windows/Linux validation before claiming cross-platform acceptance.
- [x] **Step 3: Register and wrap the command.** Register `git_write_file` in Tauri and expose typed read/write contracts through `src/lib/git.ts`.
- [x] **Step 4: Test and validate.** Added Rust tests for successful saves, stale revisions, traversal, symlink escapes, missing/non-regular files, invalid UTF-8, size limits, and rejection without modifying the target. `cargo test --manifest-path src-tauri/Cargo.toml` passed all 118 tests with Git 2.39.5; `npm run check` passed. Windows/Linux atomicity validation remains pending.
- [x] **Exit criteria:** Rust is the only writer; invalid or stale writes are rejected without partial writes; tests cover positive and negative cases on macOS.
  - Windows/Linux and network-filesystem replacement semantics remain unverified; do not claim cross-platform acceptance until those platforms are tested.

---

### Task 4: Enable lightweight editing in file tabs

**Files:**
- Modify: `src/lib/components/PierreCodeSurface.svelte`, `src/lib/components/FileViewer.svelte`, `src/routes/+page.svelte`
- Add draft logic under `src/lib/` and unit tests under `unit-tests/`

**Deliverable:** Eligible file tabs can be edited and explicitly saved. Drafts survive tab switches/unmounts in the running process; diffs remain read-only.

- [x] **Step 1: Model drafts in page/tab state.** Key each draft by file-tab identity and retain base content, edited content, and base revision; derive dirty state without storing drafts on disk.
- [x] **Step 2: Connect the editor.** Load Pierre's editing API on demand only for eligible file tabs. Keep worktree, staged, and commit diff tabs read-only. Preserve Markdown preview/split modes and keep the current draft when switching modes.
- [x] **Step 3: Save and handle conflicts.** Save explicitly through the Rust command. Polling must not replace a dirty draft; detect external changes and present explicit actions to use the external version or keep/rebase the draft before a subsequent save.
- [x] **Step 4: Protect tab and application closure.** Confirm before closing a dirty file tab or normally closing the application and allow cancellation; switching tabs/worktrees and viewer unmounts retain the in-memory draft. Recovery after a forced close/restart is not supported.
- [x] **Step 5: Test and validate.** Added unit tests for draft identity, dirty/clean transitions, external-version changes, save completion, and close-guard state; the GUI tab-switch, polling, save, conflict, and cancellation flows still need manual exercise. `npm run check`, `npm run build`, `npm run test:unit` (157), `cargo check`, `cargo test` (118, with Git 2.39.5), `git diff --check`, and `PATH=/usr/bin:$PATH npm run tauri build -- --bundles app` passed. The macOS app bundle is 11.71 MiB and the Pierre worker is 11,012 kB.
- [x] **Exit criteria:** Eligible existing text files can be edited and explicitly saved; drafts persist across in-session navigation; stale writes surface conflicts; closing a dirty tab/app is guarded; every diff surface remains read-only.

---

## Final acceptance

- [ ] All four tasks that pass the product-scope gate meet their exit criteria; if the gate is not approved, only read-only Tasks 1–2 may be delivered.
- [x] Run `npm run check && npm run build`, `npm run test:unit`, and `cargo test --manifest-path src-tauri/Cargo.toml` for the completed implementation.
- [ ] Complete manual checks for Pierre rendering, Tauri workers, Markdown modes, tab/draft lifecycle, conflict handling, and read-only diffs.
- [ ] Update `AGENTS.md` status and add a `README.md` Changelog entry only when a user-facing capability is actually incorporated, following repository guidelines.

## Follow-up: Reuse the open diff tab

**Goal:** Opening a worktree or commit diff reuses the selected worktree's existing diff tab, preserving its identity and pane; regular file tabs and other worktrees remain independent.

- [x] Add a pure diff-tab selector with coverage for file/commit diff reuse, regular-file exclusion, and worktree isolation.
- [x] Update both file-diff and commit-diff opening paths to replace the existing tab's content and activate it.
- [x] Verify with `npm run check` (0 errors/warnings), `npm run test:unit` (164 tests), and `npm run build` (successful; Vite chunk-size and SvelteKit fallback warnings remain).
- [x] Record the behavior in the design spec, project status, and README changelog.

## Follow-up: Prevent accidental modal dismissal

**Goal:** Clicking outside an open dialog does not close it or discard entered values; explicit close/cancel controls and Escape retain their existing behavior.

- [x] Remove backdrop-click dismissal from Add Project, Create Worktree, Settings, Remove Project, and Remove Worktree dialogs.
- [x] Verify with `npm run check`, `npm run test:unit`, `npm run build`, and `git diff --check`.
- [x] Record the behavior in project status and the README changelog.

## Follow-up: Preserve file scroll and highlight selections

**Goal:** A file tab restores its code and Markdown preview scroll offsets when revisited in the same app session, while selected text is visibly highlighted in Pierre edit mode.

- [x] Keep code and Markdown scroll offsets separately in page memory keyed by file-tab identity; clear them when a tab closes or its diff content is replaced.
- [x] Restore offsets for source files, diffs, and Markdown preview/split views, and add visible selection styling to Pierre's file surface.
- [x] Verify with `npm run check` (0 errors/warnings), `npm run test:unit` (166 tests), and `npm run build` (successful; Vite chunk-size and SvelteKit fallback warnings remain).
- [ ] Manually verify tab-switch restoration for source and Markdown views, independent split offsets, and visible selection while editing.
- [x] Record the behavior in the design spec, project status, and README changelog.

## Follow-up: Keep file tabs with the primary terminal

**Goal:** Ephemeral shells have no tab-bar entry or close button, `exit` closes their pane, and files/diffs activate in the pane of their associated persistent terminal with theme-neutral active styling.

- [x] Add a pure layout operation and tests for activating an existing file tab in the persistent terminal's pane, retaining ephemeral shells and collapsing only an empty source pane.
- [x] Route file, worktree diff, and commit diff opening through the primary-terminal pane; hide ephemeral tab chrome and show `+` only for panes containing persistent terminals.
- [x] Update the terminal-split and editor design specs, manual acceptance checklist, project status, and README changelog.
- [x] Verify with `npm run check`, `npm run test:unit`, and `npm run build`.
- [ ] Complete the manual acceptance checks in `2026-11-28-terminal-splits-manual-pass.md`.

## Follow-up: Show folder icons in Git status

**Goal:** Directory rows in the Git status view use the same open/closed folder icons as the Files tree.

- [x] Add matching folder icons to staged and unstaged directory rows without changing Git status colors or expand/collapse behavior.
- [x] Record the user-facing change in `AGENTS.md` and the README changelog.
- [x] Verify with `npm run check` (0 errors/warnings), `npm run build`, and `npm run test:unit` (168 tests); the build reports only the existing large-chunk warning.

## Follow-up: Create worktrees from remote-only branches

**Goal:** Selecting a remote-tracking branch without a local counterpart creates a local branch that tracks it in the new worktree, without changing the branch checked out in the primary or other worktrees.

- [x] Resolve remote branch names using configured remotes and create the local tracking branch as part of `git worktree add`; use a local counterpart if one already exists.
- [x] Add integration coverage for the attached branch, upstream, and unchanged primary/sibling worktrees.
- [x] Update `docs/spec.md`, `AGENTS.md`, and the README changelog.
- [x] Verify with the focused integration test, `cargo check`, `cargo test` (120), `npm run check` (0 warnings), `npm run build`, and `npm run test:unit` (168); only the existing large-chunk build warning remains.
