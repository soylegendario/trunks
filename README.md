![Trunks — Your workspace. Your flow.](docs/assets/trunks_concept.png)
 
# Trunks — Terminal Workspace
 
**A lightweight, local-first desktop workspace for Git projects, worktrees, interactive terminal sessions, and focused file editing.**
 
🌐 **[Website](https://soylegendario.github.io/trunks.dev/)**
 
Trunks is built for developers who live in the terminal and frequently juggle multiple branches, worktrees, and long-running processes. Instead of fighting heavy, slow IDEs or getting lost in disconnected terminal windows, Trunks organizes real interactive terminal sessions around Git worktrees with crash-resilient persistence, lightweight inspection, and a narrowly scoped editor for existing text files.
 
---
 
## Key Features
 
- 🌿 **Worktree-First Organization**: Register local Git repositories and effortlessly navigate across multiple worktrees. Create and delete worktrees directly from the UI with safety guards for uncommitted changes.
- 💻 **Native Interactive Terminals**: High-fidelity terminal emulation powered by `portable-pty` and `@xterm/xterm`. Full support for full-screen interactive TUIs (`vim`, `top`, `htop`, `less`, `lazygit`), dynamic resizing, ANSI 256/true color, and Unicode.
- 📑 **Durable Tab Identity**: Tab identity is decoupled from OS processes. Each worktree maintains its own set of terminal tabs. Hidden terminals continue running in the background without UI overhead.
- 🛡️ **Crash Resilience & Zero Ghost Shells**: Workspace layout and tab metadata persist transactionally in SQLite in Write-Ahead Logging (WAL) mode. When reopened after a reboot or crash, tabs restore gracefully labeled `[restored]`—preventing runaway background processes.
- 🔍 **Integrated Git & File Inspector**:
  - Live Git status with collapsible directory trees (staged, modified, and untracked changes).
  - Syntax-highlighted diff and file viewers powered by Pierre; existing eligible UTF-8 worktree files can be edited in file tabs, while all diff views remain read-only.
  - Explicit save with external-change conflict detection; unsaved drafts remain in memory and trigger a warning before discard.
  - Markdown files retain their Código, Vista previa, and split modes.
  - Lazy file tree browser for quick directory navigation.
  - Open files and diffs alongside terminals in central tabs.
  - Per-worktree commit history tab (grouping, base selection, pagination) with first-parent commit diffs as read-only tabs.
- **Opt-in Terminal Snapshots**: Optionally save each terminal's visible history so restored tabs show the previous output (marked `[Snapshot from <date> — process not restored]`). Off by default; enable it via Settings (gear icon) in the sidebar header. Snapshots are stored locally with restrictive permissions (dir `0700`, files `0600`), size-capped, and deleted when you close a tab, remove a worktree/project, disable the setting, or use **Clear all history**. Terminal output may contain secrets, so a risk notice is shown before enabling.
- ⚡ **Streamlined Ergonomics**: Resizable side panels with quick keyboard shortcuts (`Cmd+B` / `Ctrl+B` for Projects, `Cmd+L` / `Ctrl+L` for Inspector).
- 🤖 **Agent & CLI-Friendly by Design**: Run any CLI tool or autonomous AI agent (such as Claude Code, Codex, Aider) directly in standard PTY shells. Zero proprietary AI lock-in, zero cloud dependencies, and zero prompt interception.
 
---
 
## Technology Stack
 
| Component | Technology | Description |
|---|---|---|
| **Desktop Shell** | [Tauri 2](https://tauri.app/) (Rust) | Minimal-overhead native windowing, security sandbox, and system integration |
| **Frontend UI** | [Svelte 5](https://svelte.dev/) (Runes) + TypeScript | Reactive, zero-virtual-DOM user interface with compile-time reactivity |
| **Bundler & Tooling** | [Vite](https://vite.dev/) | Instant hot module replacement and optimized production builds |
| **Terminal Emulator** | [`@xterm/xterm`](https://xtermjs.org/) + `@xterm/addon-fit` | Canvas-accelerated terminal emulator with dynamic geometry fitting |
| **PTY Engine** | [`portable-pty`](https://crates.io/crates/portable-pty) | Cross-platform pseudo-terminal management (Unix PTYs and Windows ConPTY) |
| **Persistence** | [SQLite](https://sqlite.org/) via [`rusqlite`](https://crates.io/crates/rusqlite) | Transactional local storage in WAL mode for workspace layout and tab state |
| **Git Integration** | System Git CLI | Live discovery and operations directly against the Git CLI (no shadow database) |
 
---
 
## Architecture & Core Principles
 
Trunks adheres to four non-negotiable architectural principles:
 
1. **Not an IDE**: Trunks excludes LSPs, debuggers, refactoring, and general-purpose IDE features. Its only editing capability is a lightweight file-tab editor for existing UTF-8 worktree files; diffs remain read-only.
2. **Git is the Single Source of Truth**: The application maintains no secondary shadow database for Git state. Worktree lists, branches, status, and diffs are queried live from the system Git CLI.
3. **Tab Identity Decoupled from Process Lifecycle**: A terminal tab represents a persistent UI entity attached to a project and directory. The underlying OS process is ephemeral and clean restarts never produce orphaned background processes.
4. **Tool and AI Agnostic**: The application executes locally and does not orchestrate AI models or vendor APIs. External CLI agents run inside native PTY shells like any standard developer tool.
 
---
 
## Getting Started
 
### Prerequisites
 
Ensure you have the following installed on your machine:
 
- **Git CLI**: Version 2.28+ recommended (must support `git status --porcelain=v2`).
- **Node.js**: Version 20+ (recommended: Node 22 LTS) and `npm`.
- **Rust Toolchain**: Stable Rust installed via [`rustup`](https://rustup.rs/).
- **Platform Build Tools**:
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`).
  - **Linux**: Standard build dependencies (`build-essential`, `libwebkit2gtk-4.1-dev`, `libssl-dev`, `curl`, `wget`).
  - **Windows**: Microsoft Visual Studio C++ Build Tools.
 
### Installation & Development
 
1. Clone the repository:
   ```bash
   git clone https://github.com/soylegendario/trunks.git
   cd trunks
   ```
 
2. Install frontend dependencies:
   ```bash
   npm install
   ```
 
3. Launch Trunks in development mode:
   ```bash
   npm run tauri dev
   ```
 
### Building for Production
 
To compile a native desktop binary for your current operating system:
 
```bash
npm run tauri build
```
 
Bundled installers and executables will be output to `src-tauri/target/release/bundle/`.

### Installing a Release Build

Each version tag publishes unsigned installers for Windows (MSI, NSIS), macOS on Apple silicon (DMG), and Linux (deb, rpm, AppImage built on Ubuntu 22.04) to [GitHub Releases](https://github.com/soylegendario/trunks/releases). Intel Macs are not supported by the published builds.

- **Windows:** SmartScreen shows "unknown publisher"; choose *More info → Run anyway*.
- **macOS:** the app is not signed or notarized, so Gatekeeper may report it as blocked or damaged. Run `xattr -cr /Applications/trunks.app` after copying it to Applications.
- Builds are build validation only; Windows and Linux runtime behavior still needs manual acceptance.
 
---
 
## Testing & Verification
 
Trunks maintains comprehensive verification across both frontend and native layers:
 
```bash
# Frontend static analysis and type checking
npm run check
 
# Frontend production compilation test
npm run build
 
# Frontend unit tests (Node.js native test runner)
npm run test:unit
 
# Rust backend checks
cargo check --manifest-path src-tauri/Cargo.toml
 
# Rust unit and integration tests (drives live Git commands)
cargo test --manifest-path src-tauri/Cargo.toml
```
 
---
 
## Usage Guide
 
### 1. Registering a Project
- Click **+ Add Project** in the left sidebar.
- Enter the absolute path to any local Git repository (or a subfolder within it).
- Trunks normalizes the path to the repository root and queries all existing worktrees.
 
### 2. Managing Worktrees
- Worktrees associated with the active repository appear listed in the sidebar with branch names and status badges (e.g., `primary`, `detached`, `locked`, `stale`).
- Click **+ New Worktree** to checkout an existing branch or create a new branch in a dedicated directory. Use **Fetch remotes** in either the existing-branch selector or the Commit History base selector to update remote branches before choosing one.
- Click the **Trash** icon to remove a worktree. Trunks prevents accidental deletion: dirty worktrees with uncommitted files require explicit force confirmation.
 
### 3. Running Terminals
- Click the terminal icon (`>_`) next to any worktree to open or focus a terminal session initialized in that worktree's directory.
- Worktrees with active terminal sessions display a green status dot; worktrees with restored (stopped) sessions display an orange dot.
- Open multiple terminal tabs within the same worktree using the `+` button in the terminal header.
 
### 4. Inspecting Git Status & Diffs
- The right-side **Inspector** updates periodically with the current worktree's status.
- Files with changes are organized in collapsible directory trees.
- Click a file to open it in a central tab:
  - Modified/staged files open in the **Diff Viewer** showing unified diffs.
  - Existing text files open in the **File Viewer** with syntax highlighting. Eligible UTF-8 files have an **Editar** action and an explicit **Guardar** action; drafts stay in memory, and external changes are shown as conflicts.
  - Worktree, staged, and commit diffs are always read-only.
 
### 5. Saving Terminal History (Optional)
- Open **Settings** (gear icon) in the sidebar header and enable **Save terminal history** (off by default; a privacy notice is shown first).
- Snapshots are captured when a process exits, while output changes (debounced), and on window close.
- After a restart, restored tabs display the saved output above a snapshot separator; click Start Shell to launch a fresh process (the old process is never resumed).
- Disabling the setting deletes all snapshots after confirmation; **Clear all history** removes them on demand.
 
### Keyboard Shortcuts
 
| Shortcut (macOS) | Shortcut (Win/Linux) | Action |
|---|---|---|
| `Cmd + B` | `Ctrl + B` | Toggle left sidebar (Projects & Worktrees) |
| `Cmd + L` | `Ctrl + L` | Toggle right sidebar (Inspector: Git & Files) |
 
---
 
## Project Roadmap & Documentation
 
- **[Milestone 0: Terminal & Workspace Spike](docs/milestones/m0-terminal-workspace-spike.md)**: **Completed.** Core architecture validated (`docs/milestones/m0-results.md`).
- **[Milestone 1: Worktree-First Workflow & Git Integration](docs/milestones/m1-git-worktrees.md)**: **Completed.** Native Git service, worktree UI, terminal tab binding, and read-only inspector delivered (`docs/milestones/m1-results.md`).
- **[Milestone 2: Git History & Terminal Continuity](docs/superpowers/specs/2026-11-22-m2-git-history-and-terminal-continuity-design.md)**: **Completed.** Commit history tab, commit diffs, and per-worktree inspector (plan: [`m2 plan`](docs/superpowers/plans/2026-11-22-m2-git-history-and-terminal-continuity.md); results: [`m2-results.md`](docs/milestones/m2-results.md)).
- **[Milestone 3: Opt-in Terminal Snapshots](docs/superpowers/specs/2026-11-22-m3-terminal-snapshots-design.md)**: **Implemented** (macOS manually validated; Windows/Linux pending). Plan: [`m3 plan`](docs/superpowers/plans/2026-11-22-m3-terminal-snapshots.md); results: [`m3-results.md`](docs/milestones/m3-results.md); manual pass: [`m3-manual-pass.md`](docs/milestones/m3-manual-pass.md).
 
For deeper technical insight, consult:
- [`docs/intent.md`](docs/intent.md): Core vision, user scenarios, and product boundaries.
- [`docs/spec.md`](docs/spec.md): Comprehensive functional and non-functional specifications.
- [`docs/adr/0001-stack.md`](docs/adr/0001-stack.md): Architectural decision record for the core stack.
 
---
 
## Multi-Agent Collaboration
 
This project is developed asynchronously and collaboratively across human developers and AI coding agents. All agents and contributors follow the operating protocol defined in:
 
👉 **[`AGENTS.md`](AGENTS.md)** — *Operating guidelines, session start/end protocols, and roadmap state.*
 
---
 
## Changelog

Entries are grouped by date (newest first). Git tags are versioned automatically from Conventional Commits on merges to `main`; a separate release workflow builds and publishes installers when a version tag is pushed.

### 2026-12-28

- **Opening a repository no longer runs its programs.** Status, diffs and commit history ignore filters, textconv and signature programs defined in the repository's own Git config (global ones such as Git LFS still apply). A submodule with only uncommitted changes is no longer flagged as modified. Task-list checkboxes show again in the Markdown preview.

### 2026-12-22

- **Safer terminal and Markdown links.** Terminal hyperlinks open in the system browser with Cmd+click (macOS) or Ctrl+click (Windows/Linux), and only for `http`/`https`. Markdown preview no longer loads remote images or renders forms, image maps or inline styles.

### 2026-12-12

- **Cross-platform CI and releases.** Pull requests run frontend and Rust checks and build native Linux, macOS (Apple silicon), and Windows bundles as 7-day artifacts; pushes to `main` run the checks only. Each version tag builds the same three installers into a draft pre-release that is published only when every platform succeeds. Installers are unsigned.

### 2026-12-11

- **Richer, theme-independent syntax highlighting.** Diffs and the file viewer/editor now use the bundled Shiki `github-dark` theme with its own background, instead of a 12-colour custom palette tinted by the selected Trunks accent theme. Code colours no longer change with the interface theme. The highlighting worker now stays alive for the whole session and is warmed up shortly after launch with common grammars (TypeScript, JavaScript, TSX, Svelte, Rust, JSON, Markdown, CSS, HTML, TOML, YAML, Bash, C#, SQL), which removes most of the delay between opening a file or diff and seeing it highlighted. Other languages load on first use.

### 2026-12-05

- **Temporary worktree diff review comments.** Add comments to old or new lines in file diffs, edit existing comments using the pencil action on commented lines, keep them in memory per worktree, and review or remove them individually or all at once in a collapsible side panel. The add/edit popover opens right below the line and focuses its text box. Copy the comments to the clipboard as a YAML list (with a copied confirmation); commit diffs remain without comment actions, and all diffs stay read-only.

### 2026-12-04

- **Automatic version tags.** The first run tags the current baseline (currently `v0.1.0`). Afterwards each merge to `main` is versioned from its Conventional Commit title: `feat:` bumps minor; `fix:`, `perf:` and `refactor:` bump patch; `type!:` or a `BREAKING CHANGE:` footer bumps major; `docs:`, `chore:`, `test:` and `ci:` create no version. The npm, Cargo (`Cargo.toml` and `Cargo.lock`) and Tauri manifests are synchronized. This workflow creates tags only and does not build or publish installers.
- **Prevent accidental right-click paste in Windows terminals.** The native context menu remains available, while xterm.js's right-click handler is bypassed; `Ctrl+V` remains available for pasting.

### 2026-12-03

- **Fix Windows terminal shortcuts and worktree paths.** Ctrl+C copies selected terminal text or interrupts the process when there is no selection; Ctrl+V pastes plain text. Suggested worktree paths now normalize stray slashes before Windows drive roots.
- **Keep ephemeral split shells out of tab bars.** Ephemeral shells have no tab or close button, their pane closes on `exit`, and the `+` action stays with persistent terminal tabs. File and diff tabs now open in the pane of their associated primary terminal; active tab text stays neutral while its top indicator uses the selected theme accent.
- **Keep file-view position and show editor selections.** File tabs restore code and Markdown preview scroll positions when revisited (including independent positions in split mode); selected text is now highlighted in edit mode. Scroll positions last only for the current app session.
- **Prevent accidental dialog dismissal.** Settings, Add Project, Create Worktree, and removal dialogs now stay open when clicking outside; use their explicit close/cancel actions or Escape to dismiss them.
- **Reuse diff tabs.** Opening another worktree or commit diff now replaces the diff already open for that worktree, instead of adding another diff tab; regular file tabs remain independent.
- **Consistent Git status colors in the file views.** Files status badges now appear to the left of file names, and the Git inspector colors changed files and their ancestor folders using the same status colors as the Files tree.
- **Folder icons in Git status.** Directory rows in the Git view now use the same open and closed folder icons as the Files tree.
- **Create worktrees from remote-only branches.** Selecting a remote branch without a local counterpart creates a local tracking branch in the new worktree, leaving the primary and other worktrees on their existing branches.

### 2026-12-02

- **File tree Git-state colors.** File names now share the color of their Git status badge, and changed states propagate through ancestor folders to the worktree root; mixed folder states use a deterministic priority.
- **File tree status indicators.** Folders use neutral text and small open/closed folder icons; files show compact Git badges for untracked, added, modified, and conflicted states.
- **Lightweight file-tab editor.** Existing eligible UTF-8 worktree files can be edited in Pierre and explicitly saved with external-change conflict detection. Drafts survive tab and worktree navigation while Trunks is open, but are not recovered after a crash/restart; all diff tabs remain read-only, and Markdown keeps its code, preview, and split modes.
- **Refresh remote branches on demand.** Fetch all configured remotes and prune stale remote-tracking refs from the existing-branch selector and commit-history base selector, then reload the available branches.

### 2026-12-01

- **Syntax-highlighted read-only diffs.** Worktree and commit diffs now render through `@pierre/diffs` with syntax highlighting and the selected Trunks accent theme. File viewing and all diff surfaces remain read-only; file editing is not included.

### 2026-11-30

- **Terminal splits.** Drag a tab to the edge of the central area to split it into panes, or to the centre of a pane to join it; each pane has its own tab bar and the dividers between panes are resizable. Split buttons on a running terminal open an extra shell in the same tab (same working directory, not listed in the sidebar or tab bar, no snapshots; its pane closes on `exit`, and it is killed with its parent terminal). The `+` action stays with panes containing persistent terminal tabs. Layouts are kept per worktree but are not restored after restarting Trunks. Two behaviour changes: tabs now appear in the order they were opened (terminals and file tabs interleaved), and closing the active terminal selects its neighbour in the same pane.
 
### 2026-11-28

- **Folder picker and `.worktrees/` default.** Add Project and Create Worktree have a folder-icon button (tooltip "Browse folders") that opens the native folder picker. New worktrees are proposed at `<project>/.worktrees/<branch>`, and Trunks adds `.worktrees/` to the repository's local `.git/info/exclude` so it does not show up in `git status`.

### 2026-11-26

- **Generic terminal tab titles.** New terminals use `Terminal N` instead of the worktree branch name. Programs that emit an OSC terminal title can update their tab title while running.

### 2026-11-25

- **Dragon Ball color themes.** Added optional accent color themes inspired by Dragon Ball characters: Trunks (purple, default), Goku (red), Vegeta (blue), Bulma (light blue), and Piccolo (green). Themes can be selected from an Appearance dropdown in Settings (`SettingsModal`), persist in `localStorage` (`trunks.theme`), apply instantly on startup with zero flash of unstyled color (FOUC), and dynamically update UI accent elements and live xterm.js terminal sessions in real time.

### 2026-11-24
 
- **Terminals nested under each worktree in the sidebar.** Each worktree now lists its terminals beneath it (Project → Worktree → Terminals), so you can identify and switch between them without using the tab bar. Terminal lists are collapsible per worktree (remembered between sessions), each terminal has its own status dot (running, restored, stopped), and a collapsed worktree shows an aggregate dot with a terminal count. Clicking a terminal selects its worktree and tab.
- **Active project highlighted.** The card of the active project is outlined in the theme colour, like the selected worktree.
 
---
 
## License
 
Trunks is licensed under the GNU General Public License v3.0 only (`GPL-3.0-only`). You may use, study, modify, and distribute the software under its terms. If you distribute a modified version, follow the GPL's applicable source-code and other distribution requirements. Commercial use and distribution are allowed under the GPL. Private modifications that are not distributed generally do not require publishing their source code. See the full [GNU GPL v3 license](LICENSE).
 
The GPL governs the software code; it does not by itself grant rights to the Trunks name, logo, or other branding. See [BRANDING.md](BRANDING.md) for guidance.
 
