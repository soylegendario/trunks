# `@pierre/diffs` Integration and Lightweight File Editor — Design

Date: 2026-12-01 · Status: Task 4 UI editing implemented (2026-12-02); manual GUI acceptance and Windows/Linux validation pending

## Intent and status

Improve Trunks' current read-only diff and file inspection with syntax-aware rendering through `@pierre/diffs`, then provide a deliberately small editor for existing text files. The product owner approved the bounded editor scope by requesting implementation of the third delivery on 2026-12-02; the three read-only/native-contract deliveries and the fourth UI editing delivery are now implemented.

The product owner selected the target of an optional, lightweight editor, a shared Pierre surface, in-memory drafts, and editing only in file tabs. `docs/intent.md` and `docs/spec.md` explicitly permit that limited scope while preserving read-only diffs and excluding IDE capabilities. Eligible file tabs now expose Pierre editing and explicit safe save; drafts remain process-local, and the GUI acceptance checklist is still pending.

## Context: current implementation

- `src/lib/components/DiffViewer.svelte` renders Git's unified patch through `PierreCodeSurface.svelte`, using `parsePatchFiles` and vanilla `FileDiff`; all worktree diffs remain read-only and use the existing Git API.
- `src/lib/components/CommitDiffViewer.svelte` loads a commit diff once and preserves its loading, error, and `truncated` states.
- `src/lib/components/FileViewer.svelte` reads through `gitReadFile`, polls for updates every 2.5 seconds, and uses the shared Pierre surface for source rendering; Markdown retains code, preview, and split modes.
- `src-tauri/src/git.rs::git_read_file` bounds file size, rejects detected binary data, and validates paths. Its current lossy UTF-8 decoding means returned text cannot be presumed safe to write back as the original bytes.
- `src/routes/+page.svelte` mounts the central viewer for the active tab. Local component state alone therefore cannot retain a draft when a viewer is unmounted by tab navigation.
- `src/lib/git.ts` wraps Tauri invocations; `src-tauri/src/lib.rs` registers native commands. Existing theme conventions are in `theme.svelte.ts` and `theme-logic.ts`.

## Goals

- Render existing unified Git patches with Pierre through a shared Svelte surface, without reconstructing the two file versions.
- Use Pierre's file rendering for supported text files and add syntax highlighting while retaining the existing Markdown modes.
- Keep every diff surface read-only: worktree unstaged/staged diffs and commit diffs are never editable.
- Within the approved product scope, edit only existing, eligible worktree files from their file tabs and save explicitly through Rust.
- Retain unsaved drafts in memory across tab/worktree navigation and component unmounts; make dirty state and external conflicts visible.
- Preserve Trunks as a local-first terminal workspace and keep the existing Tauri/Svelte/Rust architecture.

## Non-goals

- Editing patches, staged diffs, or commit snapshots; applying a patch to a file.
- Creating, renaming, or deleting files; Git staging, committing, or Git merge-conflict resolution.
- LSP, advanced completion, refactoring, debugging, or a general-purpose IDE experience.
- Persisting drafts to disk or recovering them after a forced close or application restart.
- Migrating to Electron or adopting Monaco.

## Product-scope gate

The work is divided so the initial rendering improvements remain read-only:

1. Pierre diff rendering and file syntax highlighting were delivered read-only, subject to dependency/license and Tauri-worker checks.
2. The product owner approved the limited editor scope and `docs/intent.md`/`docs/spec.md` now define eligible files and safety boundaries. The gate for the Rust write API is satisfied.
3. The third delivery added versioned reads and safe native writes; the fourth connects eligible file tabs to that API using in-memory drafts and explicit conflict handling. Diffs remain read-only.

The execution sequence and phase-level verification are in [`docs/superpowers/plans/2026-12-01-pierre-diffs-editor.md`](../plans/2026-12-01-pierre-diffs-editor.md).

## User experience and surface rules

| Surface | Proposed rendering | Editing |
|---|---|---|
| Worktree diff, including staged/unstaged views | Parse the existing unified patch with `parsePatchFiles` and render its file metadata through vanilla `FileDiff` | Always read-only |
| Commit diff | Parse the existing unified patch with `parsePatchFiles` and render its file metadata through vanilla `FileDiff`, retaining existing loading/error/truncated states | Always read-only |
| File tab | Pierre `File` for eligible text; existing states and unsupported-content behavior remain | Implemented in Task 4; edit mode is available only when Rust reports the file editable |
| Markdown file tab | Keep the current code, preview, and split choices | Any editing is limited to the source buffer in the file tab; preview/split must reflect the current in-memory buffer without discarding it |

When opening a worktree or commit diff, reuse the existing diff tab for the selected worktree if one is already open, replacing its content while preserving its tab identity and pane. Regular file tabs are unaffected, and each worktree keeps its own diff tab because layouts are worktree-scoped.

When a file tab loses focus, retain its code and Markdown preview scroll offsets in page memory keyed by tab identity, restoring them when that tab becomes active again. Keep code and Markdown offsets independent in split mode; do not persist them across application restarts. Text selection in Pierre's file editor must have a visible highlight.

When a file, worktree diff, or commit diff is opened, activate it in the pane of its associated persistent terminal, even if an ephemeral shell currently has focus. Active tab highlighting uses neutral colors rather than the selected theme accent.

Editing APIs should load only when an eligible file tab enters edit mode. A binary file, invalid UTF-8 content, oversized file, unsupported file, or failed eligibility check remains non-editable. A read-only view may continue to display replacement-decoded text if that matches current behavior, but it must never be treated as the original bytes for saving.

Provide an explicit Save action and a clear dirty indicator. A failed or conflicting save leaves the user's draft intact. On conflict, the user may explicitly switch to the external version or keep the draft by rebasing it onto the observed external revision; keeping the draft does not write it, and a separate Save is still required. Closing a dirty file tab or normally closing the application offers a chance to cancel; a forced close or crash can lose in-memory drafts and must not be described as recoverable.

## Architecture

The shared Svelte adapter, `PierreCodeSurface.svelte`, mounts, updates, themes, and disposes Pierre's DOM-based surface. For patches, it uses the vanilla JavaScript API: parse the existing unified patch with `parsePatchFiles` and render the resulting file metadata with `FileDiff`. `PatchDiff` is the React component API and is not used by this Svelte integration. The first read-only delivery migrated `DiffViewer.svelte`; `CommitDiffViewer.svelte` continues to use it and retains its own loading/error/truncated states. The second read-only delivery uses vanilla `File` for file contents, and `FileViewer.svelte` delegates source rendering while keeping its current data-loading semantics and Markdown modes.

Pierre's custom CSS-variable theme reads Trunks' `--accent-primary` so syntax accents follow the selected color theme. The current app uses a dark surface for every accent variant, so the renderer fixes its syntax theme to a dark palette.

The page/tab layer owns draft and scroll state because inactive viewers are unmounted; scroll offsets are process-local and keyed by file-tab identity. Rust remains the only component allowed to write worktree files; the UI passes an opaque expected revision with each save and never writes through Node or a browser filesystem API.

```mermaid
graph LR
  Tabs[Central tabs] --> FileViewer[FileViewer]
  Tabs --> DiffViewer[DiffViewer]
  Tabs --> CommitViewer[CommitDiffViewer]
  FileViewer --> Surface[Shared Pierre surface]
  DiffViewer --> Surface
  CommitViewer --> Surface
  Surface --> File[File, optional edit mode]
  Surface --> Parse[parsePatchFiles]
  Parse --> Patch[FileDiff, read-only]
  Page[Page-level draft state] <--> FileViewer
  FileViewer --> Read[git_read_file]
  Read --> Rust[src-tauri git.rs]
  FileViewer --> Write[git_write_file with expected revision]
  Write --> Rust
  DiffViewer --> GitDiff[git_get_diff]
  CommitViewer --> CommitDiff[git_get_commit_diff]
```

## Draft lifecycle and external changes

- Key drafts by central file-tab identity so a viewer can be unmounted/remounted without losing its contents. A draft contains at least the original base content, edited content, and base revision; dirty state is derived from these values.
- Keep drafts only in process memory. Switching tabs or worktrees does not discard them. Closing a dirty tab or normally closing the app requires a discard confirmation; cancel leaves the draft unchanged.
- Polling may update a clean file view. It must not replace a dirty editor buffer.
- If the observed file revision changes while a draft is dirty, retain the draft and expose a conflict. The user must explicitly accept the external version or rebase the local draft onto the observed revision; neither choice writes the file. A subsequent explicit Save uses that revision, and Rust rejects any further stale write.
- After a successful save, replace the draft's base content/revision with the saved version and mark it clean. A save error preserves the user's current text.
- If the same file is open in multiple tabs, each tab's draft remains distinct; optimistic revision checks prevent an older tab from silently overwriting a save from another tab.

## Native data contracts

These are the contracts implemented in Task 3. The revision is `sha256:<lowercase-hex>` over the exact original bytes and is opaque to the UI.

```text
git_read_file(worktree_path, file_path)
  -> { content, revision, editable }

git_write_file(worktree_path, file_path, content, expected_revision)
  -> { revision }
```

- `editable` is false unless the target is an existing regular file within the configured size limit, its path is safely contained in the selected worktree, and its original bytes are valid UTF-8 text.
- The revision represents the original bytes, not replacement-decoded display text. A target that differs at the final revision check returns a conflict without replacing the observed newer content.
- Rust revalidates the path and filesystem state at write time: worktree containment, path components and symlinks, regular-file status, size, and text validity. The target must still exist; the command never creates a file.
- Stage in the same directory with `tempfile::NamedTempFile`, preserve file permissions, then use `std::fs::rename` for same-filesystem replacement. The standard library maps this to `rename` on Unix and `MoveFileExW` with replacement on Windows; ownership, ACLs, and extended attributes are not guaranteed to survive replacement.
- Same-filesystem local replacement is expected to be atomic on these native implementations, but network/other filesystems and Windows sharing failures are environment-specific. The current macOS test run does not close Windows/Linux validation; do not claim cross-platform acceptance until tested there.
- A stale revision is rechecked immediately before replacement, but filesystem operations cannot make a content check and rename a cross-process compare-and-swap. Test the practical race behavior and never describe the API as immune to an external writer racing the final check.
- The command returns a new revision after a successful save. Error results must distinguish a stale-file conflict from validation and I/O failures well enough for the UI to respond safely.

## Dependency, theme, and platform constraints

- Audit the exact `@pierre/diffs` release, license, browser/runtime support, API stability, package cost, and worker requirements before adoption; record the result in `DEPENDENCY-LICENSE-REVIEW.md`.
- Validate Pierre's mount/update/destroy lifecycle and theming against the existing theme system. Avoid retaining hidden editor instances solely to preserve drafts; page-level state is the source of truth.
- Confirm workers are bundled and resolvable in the packaged Tauri application, not only in the development server. Test a production build on supported platforms.
- The first macOS Tauri build passed with a 11,012 kB uncompressed worker (about 2.0 MB gzip) and an 11.63 MiB `.app`; monitor this footprint and re-evaluate it before extending the integration.
- The accepted stack remains Tauri 2 + Svelte 5/TypeScript + Rust. A dependency that cannot meet the native cross-platform or local-first requirements is a reason to reassess Pierre, not to assume an Electron migration.

## Acceptance criteria

- **AC-PDE-01 — Diff rendering:** Worktree and commit unified patches render through Pierre; empty, error, loading, and truncated states remain understandable; all diff tabs are read-only.
- **AC-PDE-02 — File inspection:** Supported text files receive syntax-aware rendering without changing file-tab navigation, bounded reads, or error behavior.
- **AC-PDE-03 — Markdown continuity:** Code, preview, and split modes remain available; when editing is approved, preview/split use the current draft and switching modes does not discard it.
- **AC-PDE-04 — Scope gate:** The owner-approved scope is recorded in `docs/intent.md` and `docs/spec.md`; the native write command and the bounded Task 4 file-tab UI are implemented within that scope.
- **AC-PDE-05 — Draft continuity:** A dirty draft survives viewer unmounts, tab switches, and worktree switches; closing a dirty tab or normally closing the app can be canceled. Restart/crash recovery is explicitly not supported.
- **AC-PDE-06 — Safe eligibility and save:** Only existing valid UTF-8 text files within limits can be saved. Path escape, symlink escape, missing/non-regular target, invalid content, and oversized writes are rejected.
- **AC-PDE-07 — Conflict safety:** Stale revisions are rejected without overwriting external changes or losing the in-memory draft; failed writes leave no partial file.
- **AC-PDE-08 — Native packaging:** The production Tauri application loads Pierre workers and themes successfully on supported platforms.
- **AC-PDE-09 — Product boundary:** No LSP, advanced IDE capability, file management operation, edit-in-diff, or Electron migration is introduced.
- **AC-PDE-10 — Diff tab reuse:** Opening a worktree diff or commit diff reuses the already-open diff tab for the selected worktree; regular file tabs and tabs belonging to other worktrees remain unchanged.
- **AC-PDE-11 — File-view scroll continuity:** Switching away from a file tab and back restores its code and Markdown preview scroll positions during the current app session, including independent positions in split mode; offsets are not recovered after restart.
- **AC-PDE-12 — Editor selection visibility:** Selecting text in Pierre edit mode displays a visible selection highlight.
- **AC-PDE-13 — Primary-terminal placement:** Opening a file, worktree diff, or commit diff activates it in the pane of its associated persistent terminal, even while an ephemeral shell is focused; active tab highlighting remains neutral across themes.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Pierre API stability, license, or worker bundling does not fit the stack | Audit before dependency adoption; prove packaged Tauri behavior during the read-only phase; stop or reconsider rather than widening scope. |
| Lossy UTF-8 display is mistaken for original file contents | Carry original-byte revision and `editable: false` for invalid UTF-8; test that such content cannot reach a successful save. |
| Symlink/path validation has a race with external filesystem changes | Revalidate at the native write boundary immediately before replacement; use platform-safe filesystem primitives and test adversarial path changes where feasible. |
| Atomic replacement differs across operating systems or changes permissions/metadata | Use same-directory `std::fs::rename`, preserve permissions, document metadata not preserved, and validate on each supported OS; network filesystems remain unverified. |
| Polling or remounting drops a draft | Keep draft state above the viewer lifecycle; test tab/worktree switching and external-change handling. |
| Multiple drafts target the same file | Bind each save to its base revision; stale saves conflict instead of silently winning. |
| Editing scope conflicts with Trunks' minimal product intent | Keep to the owner-approved file-tab/editor limits; the read-only phases remain independently deliverable. |

## Open implementation decisions

- Select the exact Pierre version and confirm the JavaScript/DOM API and editing API stability during the dependency review; the editing API is dynamically loaded from `@pierre/diffs/edit` only when editing begins.
- The revision is `sha256:<lowercase-hex>` over the exact original bytes; the UI handles structured `conflict` errors and refreshes the external version before offering resolution.
- Complete manual GUI acceptance for editing, draft navigation, save/conflict flows, Markdown modes, and tab/application close cancellation.
- Measure rendering and memory behavior on representative files; set budgets from evidence rather than inventing thresholds.