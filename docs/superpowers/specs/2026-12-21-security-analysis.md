# Security Analysis — Trunks v0.1.2

- **Date:** 2026-12-21
- **Scope:** `main` at `454d4d3` (v0.1.2): Tauri config and capabilities, Rust backend (`git.rs`, `pty.rs`, `db.rs`, `snapshots.rs`), frontend rendering sinks, GitHub Actions workflows, dependency audit.
- **Method:** static review only. No runtime exploitation was performed; items marked *unverified* need a check in a running app.
- **Status:** hardening implemented on 2026-12-22 (see the per-finding status below and `docs/superpowers/plans/2026-12-21-security-hardening.md`). The findings text describes v0.1.2.

## Threat model

Trunks is a local desktop app. The realistic attacker does not have access to the machine; they control **content the app displays**: files and README of a cloned repository, diffs, commit metadata, branch names, and output of programs running in the terminal (including CLI AI agents).

The key fact: **the webview can invoke `pty_create` and `pty_write`**. Any script execution in the webview is therefore arbitrary command execution as the user, not "just" an XSS.

## Findings

| # | Severity | Area | Summary |
|---|---|---|---|
| 1 | Medium-High | Webview hardening | No CSP; any webview compromise becomes RCE |
| 2 | Medium | Markdown preview | DOMPurify defaults allow remote loads, global `<style>`, forms and image maps |
| 3 | Medium-Low | Terminal | OSC 8 links use xterm's default handler (no scheme validation) |
| 4 | Low | Capabilities | Unused `opener:default` permission; opt-in flag is writable from the webview |
| 5 | Low | CI / supply chain | Write token during third-party build; actions pinned by tag; persisted admin PAT |
| 6 | Low | Accepted risks | Git config/hooks of untrusted repos; plaintext snapshots |
| 7 | Low | Robustness | Sync PTY commands block the main thread; duplicate PTY ids orphan processes |

### 1. Medium-High — No CSP; no barriers inside the webview

- `src-tauri/tauri.conf.json` sets `"app.security.csp": null`.
- Every app command is available to the single `main` webview.
- `git_write_file` / `git_read_file` accept any `worktree_path` that is the root of a Git worktree (`canonical_worktree_root`), not only registered projects. A compromised webview could write to any Git repo on disk (for example `~/dotfiles`).
- No XSS was found today, but there is no second line of defence: a single bug in DOMPurify, `marked`, Pierre or Shiki would lead to code execution.

**Recommendation**
- Define a strict CSP, for example: `default-src 'self'; script-src 'self' 'sha256-<hash of the inline theme script in src/app.html>'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ipc: http://ipc.localhost; worker-src 'self' blob:`. Pierre workers and Shiki WASM may need `'wasm-unsafe-eval'`; validate in `tauri dev` and in a release build.
- In the backend, check that `worktree_path` belongs to a registered project (or one of its listed worktrees) before reading or writing files.

**Status:** fixed (strict CSP, navigation guard). Path restriction to registered projects excluded: a compromised webview already has `pty_create`/`pty_write`.

### 2. Medium — Markdown preview allows too much

Files: `src/lib/markdown-logic.ts`, `src/lib/components/FileViewer.svelte` (`{@html html}`). Preview is the **default** mode for `.md`/`.markdown`/`.mdx`.

DOMPurify 3.5.0 with its default config blocks scripts but allows:
- **Remote `<img>`, `<video>`, `<audio>`:** merely opening a README issues requests to an attacker server (tracking, IP disclosure).
- **`<style>`:** CSS injected by a README applies to the **whole app**, enabling UI redressing (hiding warnings, overlaying fake content).
- **`<form>`/`<button>` and `<area href>`:** `onMdClick` only calls `preventDefault()` when `closest("a")` matches. A form submission or an image-map click would likely navigate the main webview to an external origin (phishing inside the app window). Tauri 2 does not grant IPC to remote origins by default, so this should not reach command execution. *Unverified at runtime.*

**Recommendation**
- `DOMPurify.sanitize(raw, { FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "area", "map", "iframe", "video", "audio"] })`.
- Block remote images (CSP `img-src 'self' data:` or a sanitizer hook that drops non-local `src`).
- Add a Tauri `on_navigation` handler that rejects any navigation away from the local app origin.

**Status:** fixed (stricter sanitiser, only `data:image/` sources, `img-src` CSP, navigation guard).

### 3. Medium-Low — OSC 8 terminal links

`src/lib/terminal.ts` does not set `linkHandler`, so xterm 5.5's default applies. Verified in the bundle: it shows `confirm()`, then `window.open()` and sets `location.href = url` **without validating the URL scheme**. Any terminal output can emit these links (`cat` of a file, an AI agent, `git log` of a crafted commit). How Tauri handles that `window.open()` was not verified.

**Recommendation:** set an explicit `linkHandler` that accepts only `http:`/`https:` and opens them with `openUrl` from `@tauri-apps/plugin-opener`.

**Status:** fixed (`http`/`https` only, platform modifier, system browser).

### 4. Low — Excess permissions

- `src-tauri/capabilities/default.json` grants `opener:default`, but the frontend does not use the opener plugin anywhere. Remove it, or scope it to `http`/`https` if finding 3 is fixed with `openUrl`.
- `db_set_snapshots_enabled` is callable from the webview. The backend opt-in check protects against UI bugs, not against a compromised webview. Accept and document this.

**Status:** opener permission scoped to `http`/`https`. Writable snapshot opt-in flag accepted (same reasoning as finding 1).

### 5. Low — CI and supply chain

- `.github/workflows/release.yml`: the `build` job has `contents: write` while running `npm ci` and the Tauri build. A compromised dependency would get a token with write access to the repo. Split build (read-only) from asset upload.
- Inconsistent pinning: `Swatinem/rust-cache` and `tauri-apps/tauri-action` are pinned by SHA, but `actions/checkout@v7`, `actions/setup-node@v7` and `actions/upload-artifact@v7` are pinned by tag. Pin all by SHA.
- `.github/workflows/automatic-versioning.yml`: `RELEASE_TOKEN` (repo-admin PAT) is used by `actions/checkout`, which persists it in `.git/config` for the whole job. Only repo-owned code runs today (no `npm ci`), but prefer `persist-credentials: false` and supply the token only for the push.
- `npm audit --omit=dev`: 0 vulnerabilities. Dev-only: 1 high (`@sveltejs/kit` <= 3.1.0) and 2 low (`@sveltejs/adapter-static`, `cookie`). They are server-side issues and do not apply to a static SPA build, but should be upgraded.
- **Rust dependencies were not audited** (`cargo-audit` is not installed). Run `cargo audit` and consider adding it to CI.

**Status:** actions pinned by SHA, credentials not persisted, `npm audit` and `cargo audit` in CI, SvelteKit 3 upgrade, and patched `cookie`, `url`, `serde_json`, `libsqlite3-sys` (`rusqlite` 0.41). Splitting release build from asset upload is deferred until `release.yml` has run on GitHub. `cargo audit` still reports unmaintained/unsound/yanked warnings (non-blocking).

### 6. Low — Accepted risks to document

- **Git on untrusted repos:** the inspector polls `git status` and related commands. A malicious `.git/config` (`core.fsmonitor`, etc.) in a repo obtained with its `.git` directory (for example from a zip) executes code. This is the same exposure as any Git GUI or shell prompt, but polling commands can cheaply add `-c core.fsmonitor=false`. `git worktree add` runs local hooks by design.
- **Follow-up (2026-12-28):** review showed that `textconv`, `filter.*.clean`/`process` and `gpg.program` (with `log.showSignature`) also executed from a repository's config. Background reads now disable them (`run_git_read`, `--no-textconv`, `-c log.showSignature=false`); global and system filters (git-lfs) still apply. Trade-offs: status and diffs use `--ignore-submodules=dirty`, so a submodule with only uncommitted changes is not flagged; a repository with `git lfs install --local` may show LFS files as modified. `git worktree add`/`remove` still run local hooks and filters, as explicit user actions.
- **Snapshots:** terminal scrollback is stored in plaintext and may contain secrets. Mitigated by opt-in with a privacy notice and `0600`/`0700` permissions on Unix. Windows ACL hardening is untested.

**Status:** `core.fsmonitor` disabled for Trunks' Git calls. Repository hooks on `git worktree add`, other Git config, and plaintext snapshots (Windows ACLs untested) remain accepted risks.

### 7. Low — PTY robustness (`src-tauri/src/pty.rs`)

- `pty_write` and `pty_create` are synchronous commands, which Tauri 2 runs on the main thread, and `write_all` runs while holding the mutex shared by all sessions. A large paste into a process that is not reading its input freezes the whole UI.
- `pty_create` with an existing id replaces the session without killing the previous child, which is left orphaned. When the old reader thread later hits EOF it removes the **new** session from the map. This contradicts the "no phantom processes" principle in `AGENTS.md`. Reject duplicate ids or kill the previous session first, and make the reader cleanup compare session identity.

**Status:** fixed (session generations, displaced child killed, one writer thread with a queue per session). `pty_create` remains synchronous.

## Strengths observed

- Git argument handling: `--end-of-options`, `--` separators, `--literal-pathspecs`, `--no-ext-diff`, full-OID validation, branch names starting with `-` rejected, no shell involved.
- Path containment: `resolve_contained` rejects `..`, absolute paths, drive prefixes and symlinks. File writes are atomic, guarded by a SHA-256 revision and re-validated right before `rename`.
- SQLite access is fully parameterised; snapshot tab ids are validated against a conservative charset; errors do not leak snapshot content.
- Repository and terminal text in the UI goes through Svelte interpolation (escaped); the only `{@html}` sink is the sanitised Markdown preview.
- Review-comment YAML export escapes values safely (JSON-quoted scalars or validated block literals).

## Recommended order

1. CSP and navigation blocking (findings 1 and 2).
2. DOMPurify configuration (finding 2).
3. Terminal `linkHandler` (finding 3).
4. SHA pinning and CI token scoping; add `cargo audit` (finding 5).
5. PTY robustness (finding 7).

## Not covered / pending verification

- Runtime confirmation of form/area navigation and of `window.open` behaviour in Tauri on each platform.
- `cargo audit` of `src-tauri/Cargo.lock`.
- Review of third-party rendering internals (Pierre, Shiki) beyond how Trunks calls them.
