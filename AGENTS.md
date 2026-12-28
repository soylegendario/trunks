# AGENTS.md — Multi-Agent Collaboration Protocol

This repository (**Trunks / Terminal Workspace**) is developed collaboratively and asynchronously across multiple Artificial Intelligence agents (Junie, Codex, Claude, etc.) and human developers.

The goal of this document is to maximize collective efficiency, prevent duplicated effort, preserve context across sessions, and guarantee a smooth and immediate transition for any agent taking control of the project.

---

## 1. Session Start Protocol (Mandatory Reading)

When starting a new session, **every agent MUST perform the following steps in order before making any changes**:

1. **Read this file (`AGENTS.md`)** to review operating rules and constraints.
2. **Consult the current project status**:
   - Review the "Current Project Status and Roadmap" section in this file ([`AGENTS.md`](AGENTS.md)).
   - Check whether a plan is explicitly designated as active in the current status. There is currently no active plan; existing plans in [`docs/superpowers/plans/`](docs/superpowers/plans/) are references or records of prior work unless the status names one.
3. **Identify the immediate task**:
   - If there is an active plan, locate its first pending item (`- [ ]`); otherwise, use the latest user task as the immediate task.
   - Contrast requirements with [`docs/spec.md`](docs/spec.md), any relevant feature spec, and the corresponding ADR in [`docs/adr/0001-stack.md`](docs/adr/0001-stack.md). The M2 design remains a reference for Git-history behavior.

---

## 2. Task Hand-off Protocol (Documentation Updates)

To allow the next agent to resume without loss of context or ambiguity, **documenting all progress is mandatory before concluding a session**:

- **Documentation location:** All plans, specs, and project/task documentation (including progress, technical decisions, and milestone results) must be stored under `docs/superpowers/` so every agent can find the context of completed and upcoming work. Use suitable subdirectories such as `plans/` and `specs/`, and do not create new project documents elsewhere.

1. **Update a Plan When Applicable**:
   - If the task belongs to a plan explicitly designated as active, update its progress in `docs/superpowers/plans/<active-plan>.md`.
   - Do not append unrelated work to an existing initiative's plan. If no active plan exists, document project status here and create a dedicated plan only when the task itself requires ongoing, multi-step coordination.
   - For partially completed or blocked planned tasks, add a concise note stating the reason and recommended next step.
2. **Update Project Status**:
   - Keep the "Current Project Status and Roadmap" section in `AGENTS.md` in sync with the completed milestone or task and next objective.
3. **Record Technical Evidence and Decisions**:
   - When milestone acceptance criteria are fulfilled, document results in `docs/milestones/<milestone>-results.md` (e.g., `docs/milestones/m0-results.md`, `docs/milestones/m1-results.md`).
   - If a stack component is proposed or ruled out, update `docs/adr/0001-stack.md`.
4. **Update README Changelog**:
   - Whenever a new feature or user-facing capability is incorporated, add an entry to the `Changelog` section in `README.md` under the current date (grouped newest first).
   - If not sure whether a change warrants a changelog entry or how to frame it, consult with the user.
5. **Verification and Clean State**:
   - Ensure the codebase builds cleanly before wrapping up:
     - Frontend: `npm run check && npm run build`
     - Backend: `cargo check --manifest-path src-tauri/Cargo.toml` (or `cargo build`)
     - Unit tests: `npm run test:unit`
     - Backend tests: `cargo test --manifest-path src-tauri/Cargo.toml`
   - Ensure no leftover temporary files or detached processes remain.

---

## 3. Non-Negotiable Architectural Principles and Constraints

Every agent must respect the principles defined in [`docs/intent.md`](docs/intent.md) and [`docs/spec.md`](docs/spec.md):

- **Do not turn the project into an IDE**: Keep Trunks a dedicated workspace for terminals and lightweight browsing/inspection. Only the narrowly scoped file-tab editor approved in `docs/intent.md` and `docs/spec.md` may add file editing; do not introduce LSPs, debuggers, refactoring, or editing of diffs.
- **No proprietary AI orchestration or integration**: Trunks runs locally and does not manage prompts, provider APIs, or agent sessions internally. CLI agents run like any other terminal command inside the PTY.
- **Git is the single source of truth**: Do not create secondary databases to shadow Git state. The application directly queries and reconciles against the system Git CLI.
- **Terminal Tab Identity vs. PTY Process**:
  - *Terminal tab*: Durable UI identity attached to a project/worktree and remembered working directory.
  - *PTY process*: Ephemeral live shell/CLI process instance assigned to that tab.
  - On application restart, tabs restore marked as "stopped" / `[restored]` (no phantom or runaway processes).
- **Native Cross-Platform**:
  - macOS, native Windows (without requiring WSL), and Linux.
  - Avoid dependencies that only function on Unix or require external multiplexer tools such as `tmux` or `zellij`.

---

## 4. Current Project Status and Roadmap

### Current Status
- **Milestone:** Milestones 0, 1 and 2 are **completed** and merged into `main`. Milestone 3 (M3 — opt-in terminal snapshots) is **implemented** on branch `feat/m3-terminal-snapshots` (all tasks done); manual macOS acceptance **passed** (reported by user).
- **Progress:**
  - [x] **Milestone 0 Completed:** Scaffold Tauri 2 + Svelte 5, native PTY and terminal fidelity (`portable-pty` + xterm.js), transactional SQLite persistence (WAL mode) with path reconciliation and cold restart recovery without ghost shells (`docs/milestones/m0-results.md`, `docs/adr/0001-stack.md`).
  - [x] **M1 - Task 1 Completed:** Native Git service in Rust (`src-tauri/src/git.rs`; 8 Tauri commands registered in this task, 9 with `git_read_file` added in Task 4; 43 tests including integration against real `git`).
  - [x] **M1 - Task 2 Completed:** UI integration for Git repository registration and worktree management in left sidebar (`src/lib/git.ts`, `src/lib/projects.svelte.ts`, modal components, and `WorktreeList.svelte`).
  - ✅ **Architectural Decision (Worktree Caching):** SQLite stores only the project reference (id, name, path) and active selection; worktrees are always queried live from Git with no caching. Logic resides in `src/lib/project-logic.ts` and is tested via `npm run test:unit`.
  - [x] **M1 - Task 3 Completed:** Terminal tabs bound to Git-reported worktree paths (`findTabForWorktree` in `project-logic.ts`; opening terminal focuses existing tab; button disabled on prunable worktrees; `pty_create` validates cwd existence).
  - [x] **M1 - Task 4 Completed:** Read-only right inspector panel (`InspectorPanel`, `GitStatusView`, `DiffViewer`, `FileTree`) with polling; Git status grouped by collapsible folders; files and diffs opened as central read-only tabs (`FileViewer`, `git_read_file`); resizable panels with shortcuts `Cmd+B` / `Cmd+L`.
  - [x] **M1 - Task 5 Completed:** Acceptance criteria `AC-M1-01` through `AC-M1-08` validated manually by user; `npm run check`, `build`, `test:unit` (16), and `cargo test` (43) all pass. Results documented in `docs/milestones/m1-results.md`.
  - [x] **M3 Implemented:** backend store (`src-tauri/src/snapshots.rs`, opt-in enforced under the store lock, `app_settings` flag), frontend capture/restore (`snapshot-logic.ts` controller, `snapshots.ts`, `TerminalSession`), settings dialog with privacy notice. `cargo test` 102, `npm run test:unit` 68, `check` and `build` pass. Manual macOS pass reported OK by user (no timings recorded; Task 4 numbers remain a V8 proxy). Whole-branch review done; details in `docs/milestones/m3-results.md`.
  - [x] **M2 Completed:** Commit history tab (grouping, base selection, pagination, cancellation), first-parent commit diff tabs, per-worktree inspector tab, and macOS snapshot spike (`docs/milestones/m2-snapshot-spike-results.md`). `npm run check`, `build`, `test:unit` (26), and `cargo test` (73) pass; manual pass reported OK by user. Results in `docs/milestones/m2-results.md`.
  - [x] **Markdown preview in FileViewer:** `.md`/`.markdown`/`.mdx` files show a Código | Vista previa toggle (default preview; `marked` + `DOMPurify`, logic in `src/lib/markdown-logic.ts`). `check`, `build`, `test:unit` (70) pass.
  - [x] **Sidebar terminals under worktrees (issue #17):** each worktree lists its terminals nested beneath it (collapsible, state in `localStorage`), one status dot per terminal, aggregate dot + count when collapsed; click selects worktree + tab. Helpers in `project-logic.ts` (`terminalDotState`, `aggregateTerminalState`, `pruneCollapsedWorktrees`). `check`, `build`, `test:unit` (78) pass; manual UI pass pending. Spec/plan: `docs/superpowers/specs|plans/2026-11-24-sidebar-terminals-under-worktree*`.
  - [x] **Dragon Ball color themes:** Optional accent themes Trunks (`#9161D4`), Goku (`#E44E4B`), Vegeta (`#3D59BE`), Bulma (`#45B4D6`), and Piccolo (`#57A461`). Selector dropdown in `SettingsModal.svelte` with appearance header and color dots, CSS custom properties (`--accent-*`), `localStorage` (`trunks.theme`) persistence, zero-FOUC preload script, and live xterm.js terminal session palette synchronization. `check`, `build`, `test:unit` (95), and `cargo test` (105) pass.
  - [x] **Folder picker + `.worktrees/` default:** folder-icon Browse button (native `tauri-plugin-dialog`, `src/lib/dialog.ts`) in Add Project and Create Worktree; worktrees proposed at `<project>/.worktrees/<branch>` (`suggestedWorktreePath` in `project-logic.ts`); `git_create_worktree` adds `.worktrees/` to `info/exclude`. Non-git folders were deliberately dropped. `check`, `build`, `test:unit` (102) and `cargo test` (112) pass; manual UI pass pending. Spec/plan: `docs/superpowers/specs|plans/2026-11-28-folder-picker-and-worktrees-dir*`.
  - [x] **Terminal splits:** the central area is split into panes by dragging a tab to a pane edge (split) or centre (join); per-pane tab bars (`PaneTabBar.svelte`), draggable dividers (`SplitDividers.svelte`), and split buttons on a running terminal that open an ephemeral shell in the same tab (same cwd, not in the sidebar or tab bar, no snapshots, closes on `exit`, killed with its parent). Layouts are per worktree and are **not persisted** across restarts. Pure tree logic in `src/lib/layout-logic.ts`; xterm instances are never remounted. File/diff/commit tabs open in the pane of their associated persistent terminal; `+` appears only in panes with persistent terminal tabs. Active tab text stays neutral while its top indicator uses the selected theme accent. Behaviour changes: tabs show in insertion order (terminals and file tabs interleaved) and closing the active terminal selects its neighbour in the pane. Frontend checks and layout unit tests pass; manual UI pass pending (checklist in `docs/superpowers/plans/2026-11-28-terminal-splits-manual-pass.md`). Spec/plan: `docs/superpowers/specs|plans/2026-11-28-terminal-splits*`.
  - [x] **Pierre diffs, file inspection, native save contract, and lightweight editor — four staged deliveries:** Worktree/staged/commit diffs remain read-only; eligible existing UTF-8 worktree files can be edited in Pierre file tabs and explicitly saved through `git_write_file`. Drafts live in page state by tab identity, survive navigation/unmounts, and are not recovered after a crash/restart; polling preserves dirty drafts and presents explicit external-version or keep-draft conflict choices. Dirty tab and normal app closure ask before discarding. Markdown code/preview/split modes remain, and no LSP/IDE capabilities or file creation/rename/delete were added. The file tree uses neutral folder icons and Git state badges for untracked, added, modified, and conflicted files. Dependencies `sha2` 0.11.1 and `tempfile` 3.27.0 are reviewed in `DEPENDENCY-LICENSE-REVIEW.md`. `npm run check` (0 warnings), `npm run build`, `npm run test:unit` (157), `cargo check`, `cargo test` (118 with Git 2.39.5), `git diff --check`, and `PATH=/usr/bin:$PATH npm run tauri build -- --bundles app` pass; macOS app bundle is 11.71 MiB. Manual GUI acceptance for rendering/editing/drafts/conflicts/close guards and Windows/Linux/network-filesystem replacement validation remain pending. Plan/spec: `docs/superpowers/plans|specs/2026-12-01-pierre-diffs-editor*`.
  - [x] **Refresh remote branches on demand:** added an explicit action to fetch all configured remotes and prune stale remote-tracking refs in the worktree branch selector and commit-history base selector (`git_fetch_all_remotes`); branch lists then reload from Git. Integration coverage uses a local bare remote.
  - [x] **Create worktrees from remote-only branches:** `git_create_worktree` creates a local tracking branch in the new worktree (or uses its existing local counterpart) without switching the primary or other worktrees; integration coverage verifies the upstream and unchanged branches. `cargo check` and `cargo test` (120) pass.
  - [x] **File tree and Git inspector status colors:** file status badges appear left of file names; changed file names and ancestor folders use the same added/modified/conflicted colors in both views, with deterministic priority. Git status folder rows use the same open/closed folder icons as Files. `npm run check` (0 warnings), `npm run build`, and `npm run test:unit` (161) pass.
  - [x] **Reuse the open diff tab:** opening a worktree diff or commit diff replaces the selected worktree's existing diff tab, preserving its tab identity and pane; regular file tabs and other worktrees remain separate. `npm run check`, `npm run test:unit` (164), and `npm run build` pass.
  - [x] **Prevent accidental modal dismissal:** clicking outside Add Project, Create Worktree, Settings, Remove Project, or Remove Worktree no longer closes the dialog; explicit close/cancel controls and Escape still work. `npm run check`, `npm run test:unit`, and `npm run build` pass.
  - [x] **Preserve file-view scroll and highlight editor selections:** code and Markdown preview offsets are held per file-tab ID while the app runs, including separate split-view offsets; Pierre editor selections now have a visible accent highlight. `npm run check` (0 warnings), `npm run test:unit` (166), and `npm run build` pass; manual GUI verification remains pending.
  - [x] **Windows terminal shortcuts and worktree paths:** Windows Ctrl+C copies selected text or sends ETX when there is no selection; Ctrl+V pastes plain text through Tauri's native clipboard plugin. Suggested worktree destinations normalize stray slashes before drive roots. `npm run check`, `npm run test:unit` (172), and `cargo check` pass; Windows GUI acceptance remains pending.
  - [x] **Prevent right-click paste in Windows terminals:** the native context menu remains available, while xterm.js's right-click handler is bypassed in Windows terminals and `Ctrl+V` remains available. Frontend checks and tests pass; manual Windows verification remains pending.
  - [x] **Worktree diff review comments:** file diffs support in-memory comments per worktree and line side, inline Pierre annotations, a consistently available and correctly aligned line-hover `+` action for adding and pencil action only on commented lines for editing, an add/edit popover anchored below the commented line (flipped/clamped to stay visible, textarea auto-focused), and a collapsed-by-default right side panel with count, individual/bulk removal and clipboard export as a YAML list with a transient copied confirmation. The gutter reuses a single button (Pierre keeps only the first element it receives) and reads Pierre's active row to retain the exact file/line/side. Commit diffs remain without comment actions and all diffs stay read-only. `npm run check` (0 warnings), `npm run test:unit` (187), and `npm run build` pass; manual GUI acceptance completed. Plan: `docs/superpowers/plans/comentarios-revision-diffs.md`.
  - [x] **Richer syntax highlighting (Pierre):** diffs and file tabs use the bundled Shiki `github-dark` theme (constants in `src/lib/pierre-theme.ts`, container background kept in sync) instead of the 12-role `trunks-diff` CSS-variable theme; the accent-colour overrides of keyword/function tokens in `PierreCodeSurface.svelte` were removed, so code colours are independent of the Trunks theme. The worker pool (`src/lib/pierre-diff-worker.ts`) is now a session-long singleton (no longer terminated when the last surface unmounts) and is warmed up ~800 ms after launch (`warmUpPierreDiffWorkerPool`, called from `+page.svelte`) with a fixed list of common grammars; other languages load on demand. `npm run check` (0 warnings), `npm run build`, and `npm run test:unit` (187) pass. Manual `tauri dev` pass by user: later opens show almost no delay, the first open is still noticeable (likely exaggerated by dev-mode module loading; a release build was not compared). Not yet measured: bundle size, worker memory, language detection for `Dockerfile`/`.env`/`.svelte`/`.toml`.
  - [x] **Automatic versioning configured:** `.github/workflows/automatic-versioning.yml` tags `v0.1.0` as the baseline on its first run; later pushes to `main` are versioned from Conventional Commit titles (`feat` → minor; `fix`/`perf`/`refactor` → patch; `!`/`BREAKING CHANGE` → major; other types create no release). It synchronizes npm, Cargo (`Cargo.toml` + `Cargo.lock`) and Tauri manifests and does not build or publish installers. Because `main` is protected, pushes use the `RELEASE_TOKEN` secret (fine-grained PAT of the repo admin with Contents: write; it expires and must be rotated). Squash-merge titles must follow Conventional Commits.
  - [x] **Cross-platform CI and releases implemented:** `.github/workflows/ci.yml` (jobs `Verify` and `Build (linux|macos|windows)`; builds on PRs only, 7-day `trunks-<os>` artifacts, `ubuntu-22.04`/`macos-15`/`windows-2022`, `--locked`) and `.github/workflows/release.yml` (`validate` → draft pre-release → native matrix builds → `publish`; `workflow_dispatch` with `publish: false` leaves a draft). Release tags are pushed by the versioning workflow with `RELEASE_TOKEN`. `scripts/auto-version.ts verify <tag>` gates the release. Builds are unsigned; macOS is arm64 only. `actionlint` and 200 unit tests pass locally; the workflows have not run on GitHub yet, so first-run results (check names, asset names, Linux/macOS/Windows bundling) are pending.
  - [x] **Fix diff scroll jumping to top on hover:** in WebKit (Tauri on macOS) Pierre moving its gutter-utility container to the hovered line clamps the diff scroller to 0 (WebKit bug 308027). `PierreCodeSurface.svelte` records `scrollTop` in a capture-phase `pointermove` listener and restores it in `onLineEnter`, which Pierre calls right after the move. Confirmed by disabling the gutter (no jump) and by manual `tauri dev` pass; no automated test (needs real WebKit layout). `npm run check` (0 warnings), `npm run test:unit` (200), and `npm run build` pass.
  - [x] **Security analysis (2026-12-21):** static review of v0.1.2; findings (no CSP, permissive Markdown sanitisation, default xterm OSC 8 link handler, CI token scope, PTY robustness) and recommended order in `docs/superpowers/specs/2026-12-21-security-analysis.md`. Fixes: see the next entry.
  - [x] **Security hardening (2026-12-22):** strict CSP (`dangerousDisableAssetCspModification: ["style-src"]` is required for inline styles), navigation guard (`nav_guard.rs`), stricter Markdown sanitiser (only `data:image/` images), `http`/`https` terminal links with Cmd/Ctrl+click, PTY session generations plus a per-session writer queue, `core.fsmonitor=false`, CI SHA pinning and audits, SvelteKit 3 (imports use `#lib/...` with file extensions; no `svelte.config.js`), `rusqlite` 0.41. Manual GUI acceptance of the final build is pending; workflows not yet run on GitHub. Plan: `docs/superpowers/plans/2026-12-21-security-hardening.md`.
  - [x] **Git read hardening (2026-12-28):** background status, diff and history reads no longer run programs from a repository's config (filters, textconv, gpg). New reads of the working tree must use `run_git_read`. Submodules with only uncommitted changes are no longer flagged. Task-list checkboxes restored in the Markdown preview. `cargo test` (137) and `npm run test:unit` (222) pass.
- **Next Objective:** Validate the cross-platform workflows on GitHub (PR build, then a `workflow_dispatch` dry run with `publish: false`), then record the real check names. Windows/Linux manual runtime acceptance remains deferred until external testers are available.
- **Plan Status:** No plan is currently designated as active. The worktree diff comments plan is complete, manually accepted, and remains a record/reference. The Pierre editor plan also remains a record/reference; its manual acceptance items are not an active initiative.
- **Outstanding Acceptance:** Complete the pending manual GUI checks for Pierre rendering/editing/drafts/conflicts and file-view scroll/selection behavior; verify Windows Ctrl+C/Ctrl+V, right-click context-menu and paste behavior, and suggested worktree paths; obtain Windows/Linux validation before claiming cross-platform file replacement support. Keep every diff surface read-only.

---

## 5. Development and Verification Commands

> **Subshell note:** If the `cargo` binary is not in PATH, run `export PATH="$HOME/.cargo/bin:$PATH"`. Also ensure system `git` (v2.28+) is available.

| Action | Command |
|---|---|
| Install frontend dependencies | `npm install` |
| Type checking and linting | `npm run check` |
| Frontend compilation | `npm run build` |
| Frontend unit tests | `npm run test:unit` (Built-in Node test runner; runs native TypeScript) |
| Rust fast check | `cargo check --manifest-path src-tauri/Cargo.toml` |
| Rust debug compilation | `cargo build --manifest-path src-tauri/Cargo.toml` |
| Run full test suite | `npm run test:unit && cargo test --manifest-path src-tauri/Cargo.toml` |
| Run in development mode | `npm run tauri dev` |
| Build release desktop app | `npm run tauri build` |
| Disposable repo for M1 manual pass | `scripts/m1-sandbox/setup.sh` (guide: `docs/milestones/m1-manual-pass.md`) |

---

## 6. Commit Message Conventions (If applicable)

When an agent commits code (only upon explicit user request), include the appropriate co-authorship trailer:
- Conventional prefixes: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.
