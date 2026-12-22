# Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the webview-to-RCE paths and the CI/robustness gaps found in the 2026-12-21 security analysis, without changing what Trunks does.

**Architecture:** Defence in depth for the webview (CSP, navigation guard, stricter Markdown sanitiser, explicit terminal link handler), one Git hardening flag, a PTY session registry with generations, and CI pinning/auditing. Task 0 is a spike whose recorded results fix the exact CSP directives and confirm runtime behaviour; Tasks 1–2 depend on it.

**Tech Stack:** Tauri 2.12.7, Rust, Svelte 5, DOMPurify 3.5.0, marked 18, xterm.js 5.5, `@tauri-apps/plugin-opener`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-21-security-analysis.md`

## Global Constraints

- No new runtime dependency. New dev dependencies must be added to `DEPENDENCY-LICENSE-REVIEW.md` (GPL-3.0-only compatibility).
- Cross-platform: macOS, native Windows, Linux. Windows production origin is `http://tauri.localhost` / `https://tauri.localhost`; macOS/Linux is `tauri://localhost`; dev is `http://localhost:1420`.
- Every diff surface stays read-only; no feature is removed (see `docs/intent.md`).
- Per-task verification: `npm run check` (0 warnings), `npm run test:unit`, `npm run build`, `cargo check` and `cargo test` with `--manifest-path src-tauri/Cargo.toml`.
- Mutation-check the changed logic after each task is green (no Stryker config here → manual procedure from the agent rules).
- Commits use Conventional Commits; squash-merge titles drive versioning (`fix:` → patch).

## Deliberate exclusions (do not implement)

- **Restricting `git_read_file`/`git_write_file` to registered projects:** a compromised webview already has `pty_create`/`pty_write`, so this removes nothing from an attacker and adds Git calls to every read. CSP (Task 2) is the real barrier.
- **Gating `db_set_snapshots_enabled`:** same reasoning; documented as accepted.
- **Splitting release build from asset upload:** deferred until `release.yml` has run once on GitHub (AGENTS.md "Next Objective"). Revisit then.
- **Windows ACL hardening for snapshots:** needs a Windows tester; stays a documented residual risk.

## Review Focus

1. **`npm run tauri dev` with CSP + navigation guard** — HMR (`ws://localhost:1420`, and `1421` when `TAURI_DEV_HOST` is set) must keep working; covered by `devCsp` in Task 2 and the dev-origin tests in Task 1.
2. **Windows production origin** — `http(s)://tauri.localhost` must not be blocked by the navigation guard; test in Task 1.
3. **Pierre workers / Shiki WASM under CSP** — diffs and file tabs must still highlight in a release build; recorded in Task 0, re-checked manually in Task 2.
4. **Restarting a terminal tab that reuses its id** (kill, then create with the same id) — the old reader thread must not remove the new session; test in Task 5.
5. **Markdown with inline `style` attributes and SVG `<image>`** — must not trigger remote loads; tests in Task 3.

---

### Task 0: Runtime spike (no production code merged)

**Files:**
- Modify: this plan, section "Spike results" at the end.

- [x] **Step 1:** In `npm run tauri dev`, open a Markdown file containing `<form action="https://example.com"><button>go</button></form>` and `<img src="x.png" usemap="#m"><map name="m"><area shape="rect" coords="0,0,100,100" href="https://example.com"></map>`. Click both. Record whether the main webview navigates.
- [x] **Step 2:** In a Trunks terminal run `printf '\e]8;;javascript:alert(1)\e\\click\e]8;;\e\\\n'` and `printf '\e]8;;https://example.com\e\\web\e]8;;\e\\\n'`; click both. Record what happens (confirm dialog, new window, nothing).
- [x] **Step 3:** In devtools run `window.open("https://example.com")`. Record the result.
- [x] **Step 4:** Temporarily set `app.security.csp` to `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src ipc: http://ipc.localhost; worker-src 'self' blob:` and run `PATH=/usr/bin:$PATH npm run tauri build -- --bundles app`. Open the built app; check a diff, a `.ts` file tab, a Markdown preview, a terminal. Record every CSP violation from the console and the minimal directive that fixes it (expect possible `'wasm-unsafe-eval'` for Shiki). Confirm Tauri auto-hashes the inline scripts of `index.html` (the theme preload script from `src/app.html` and the SvelteKit bootstrap) — no manual hash should be needed.
- [x] **Step 5:** Revert the temporary change (`git diff --exit-code src-tauri/tauri.conf.json`), write the results into "Spike results", commit: `docs: record security hardening spike results`.

**Gate:** if Step 4 shows Pierre/Shiki cannot run without `'unsafe-eval'`, stop and report to the user before Task 2.

### Task 1: Navigation guard

**Files:**
- Create: `src-tauri/src/nav_guard.rs`
- Modify: `src-tauri/src/lib.rs` (register plugin)

**Interfaces:**
- Produces: `pub fn is_app_url(url: &tauri::Url, dev: bool) -> bool`; `pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R>` built with `tauri::plugin::Builder::new("nav-guard").on_navigation(|_, url| is_app_url(url, cfg!(dev)))`.

- [x] **Step 1: Write failing tests** in `nav_guard.rs`:
  - `allows_tauri_scheme`: `tauri://localhost/` → true (dev false).
  - `allows_windows_origin`: `http://tauri.localhost/` and `https://tauri.localhost/` → true.
  - `allows_dev_server_only_in_dev`: `http://localhost:1420/` → true with `dev = true`, false with `dev = false`.
  - `rejects_external`: `https://example.com/`, `http://localhost:1420/` with dev false, `http://tauri.localhost.evil.com/`, `file:///etc/passwd` → false.
  - `rejects_other_dev_ports`: `http://localhost:8080/` with dev true → false.
- [x] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml nav_guard` → FAIL (module missing).
- [x] **Step 3:** Implement. Compare scheme and `host_str()` exactly; dev allows only host `localhost` with port `1420`. Add any origin Task 0 found necessary (for example `about:blank`) only with a test for it.
- [x] **Step 4:** Tests pass; `npm run tauri dev` loads and HMR works; the Task 0 Step 1 form/area clicks no longer navigate.
- [x] **Step 5:** Commit `fix: block navigation away from the app origin`.

### Task 2: Content Security Policy

**Files:**
- Modify: `src-tauri/tauri.conf.json` (`app.security.csp`, `app.security.devCsp`)
- Create: `unit-tests/tauri-config.test.ts`

**Interfaces:**
- Consumes: directive list recorded in "Spike results".

- [x] **Step 1: Write failing tests** in `unit-tests/tauri-config.test.ts` (read and `JSON.parse` the config):
  - `csp is defined`: `app.security.csp` is a non-empty string or object.
  - `script-src forbids inline and eval`: `script-src` contains neither `'unsafe-inline'` nor `'unsafe-eval'`.
  - `img-src allows no remote origins`: `img-src` contains no `http:`, `https:`, `*`.
  - `connect-src allows only IPC`: `connect-src` ⊆ {`ipc:`, `http://ipc.localhost`}.
  - `devCsp adds only the dev server`: differs from `csp` only by `ws://localhost:1420`, `ws://localhost:1421`, `http://localhost:1420` in `connect-src`.
- [x] **Step 2:** `npm run test:unit` → FAIL.
- [x] **Step 3:** Set `csp` to the Task 0 directives and `devCsp` as above.
- [x] **Step 4:** Tests pass; `npm run tauri dev` works; release `.app` build: diffs, file tabs, Markdown preview, terminals, theme switch, settings modal render with no CSP violation in the console.
- [x] **Step 5:** Commit `fix: enable a strict content security policy`.

### Task 3: Markdown sanitiser

**Files:**
- Modify: `src/lib/markdown-logic.ts`, `unit-tests/markdown-logic.test.ts`, `package.json` (devDependency `jsdom`), `DEPENDENCY-LICENSE-REVIEW.md`

**Interfaces:**
- Produces: `export const MARKDOWN_FORBID_TAGS: readonly string[]` = `["style", "form", "input", "button", "textarea", "select", "option", "area", "map", "iframe", "video", "audio", "source", "image"]`; `export const MARKDOWN_FORBID_ATTR: readonly string[]` = `["style", "srcset", "action", "formaction", "background", "poster"]`; `export function renderMarkdown(src: string, purifier: DOMPurify = DOMPurify): string` (default keeps existing callers unchanged). Hooks are installed once per purifier instance (`WeakSet`), not once globally.
- Hook rule: on `img`, keep `src` only if it starts with `data:image/` (case-insensitive); otherwise remove the attribute. Existing `<a>` `target`/`rel` hook stays.

- [x] **Step 1: Write failing tests** (purifier = `DOMPurify(new JSDOM("").window)`):
  - `removes style elements`: `"<style>body{display:none}</style>x"` → output contains no `<style`.
  - `removes style attributes`: `'<p style="background:url(https://e.x/a)">x</p>'` → no `e.x`.
  - `removes forms and controls`: form/button/input markup → no `<form`, `<button`, `<input`.
  - `removes image maps`: area/map markup from Task 0 → no `<area`, `<map`.
  - `drops remote image src`: `"![a](https://e.x/p.png)"` → no `e.x`; `<img` may remain without `src`.
  - `keeps data image src`: `"![a](data:image/png;base64,AAAA)"` → contains `src="data:image/png;base64,AAAA"`.
  - `removes svg image`: `'<svg><image href="https://e.x/a"/></svg>'` → no `e.x`.
  - `keeps links with safe rel`: `"[t](https://e.x)"` → contains `target="_blank"` and `rel="noopener noreferrer"`.
  - `keeps ordinary markdown`: headings, lists, code fences, GFM tables render (`<h1>`, `<li>`, `<code>`, `<table>`).
- [x] **Step 2:** `npm i -D jsdom@<latest>`; `npm run test:unit` → new tests FAIL.
- [x] **Step 3:** Implement with `purifier.sanitize(raw, { FORBID_TAGS: [...MARKDOWN_FORBID_TAGS], FORBID_ATTR: [...MARKDOWN_FORBID_ATTR] })`. Add the jsdom entry (version, license, dev-only) to `DEPENDENCY-LICENSE-REVIEW.md`.
- [x] **Step 4:** Tests pass; `npm run check`, `npm run build`; manual: a real README with relative images, tables and links previews correctly.
- [x] **Step 5:** Commit `fix: tighten markdown preview sanitisation`.

### Task 4: Terminal link handler and opener scope

**Files:**
- Create: `src/lib/terminal-link-logic.ts`, `unit-tests/terminal-link.test.ts`
- Modify: `src/lib/terminal.ts` (Terminal options), `src-tauri/capabilities/default.json`

**Interfaces:**
- Produces: `export function shouldOpenTerminalLink(uri: string, mods: { metaKey: boolean; ctrlKey: boolean }, isMac: boolean): boolean` — true only when `new URL(uri).protocol` is `http:` or `https:` and the platform modifier is held (`metaKey` on macOS, `ctrlKey` elsewhere).
- `terminal.ts`: `linkHandler: { activate: (event, uri) => { if (shouldOpenTerminalLink(uri, event, isMac)) openUrl(uri).catch(console.error); }, allowNonHttpProtocols: false }` with `openUrl` from `@tauri-apps/plugin-opener`.
- Capability: replace `"opener:default"` with `{ "identifier": "opener:allow-open-url", "allow": [{ "url": "http://*" }, { "url": "https://*" }] }`.

- [x] **Step 1: Write failing tests:**
  - `opens https with platform modifier`: (`https://e.x`, meta on, mac) → true; (`https://e.x`, ctrl on, not mac) → true.
  - `requires the platform modifier`: no modifier → false; ctrl on mac → false; meta on Windows/Linux → false.
  - `rejects other schemes`: `javascript:alert(1)`, `file:///etc/passwd`, `data:text/html,x`, `vbscript:x` → false even with the modifier.
  - `rejects unparseable uris`: `"not a url"`, `""` → false.
- [x] **Step 2:** `npm run test:unit` → FAIL.
- [x] **Step 3:** Implement; wire into `terminal.ts`; update capability.
- [x] **Step 4:** Tests pass; repeat Task 0 Step 2: `javascript:` does nothing; the https link opens in the system browser only with Cmd/Ctrl+click; no confirm dialog and no in-app window.
- [x] **Step 5:** Add a README Changelog entry ("terminal hyperlinks open in the browser with Cmd/Ctrl+click"). Commit `fix: open terminal hyperlinks only as http(s) via the system browser`.

### Task 5: PTY session registry with generations

**Files:**
- Modify: `src-tauri/src/pty.rs`

**Interfaces:**
- Produces, in `pty.rs`: `struct SessionRegistry<T> { sessions: HashMap<String, (u64, T)>, next_generation: u64 }` with
  - `fn insert(&mut self, id: String, value: T) -> (u64, Option<T>)` — new generation; returns the displaced value so the caller kills it;
  - `fn remove_if_generation(&mut self, id: &str, generation: u64) -> Option<T>`;
  - `fn remove(&mut self, id: &str) -> Option<T>`; `fn get(&self, id: &str) -> Option<&T>`; `fn ids(&self) -> Vec<String>`.
- `PtyManager` holds `Arc<Mutex<SessionRegistry<PtySession>>>`. `PtySession.writer` becomes `Arc<Mutex<Box<dyn Write + Send>>>`.
- `pty_create`: if `insert` displaces a session, kill its child. The reader thread removes only via `remove_if_generation`.
- `pty_write` becomes `pub async fn`: clone the session's writer `Arc` under the registry lock, release it, then write in `tauri::async_runtime::spawn_blocking`. Frontend `invoke` calls are unchanged.

- [x] **Step 1: Write failing tests** (`T = &'static str`):
  - `stale_generation_does_not_remove_new_session`: insert "a"→g1; remove("a"); insert "a"→g2; `remove_if_generation("a", g1)` → None and `get("a")` is Some.
  - `current_generation_removes`: `remove_if_generation("a", g2)` → Some.
  - `insert_returns_displaced_value`: inserting an existing id returns the old value.
  - `generations_increase`: two inserts yield strictly increasing generations.
- [x] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml pty` → FAIL.
- [x] **Step 3:** Implement the registry and rewire the commands.
- [x] **Step 4:** Tests pass (including existing PTY tests). Manual: restart a terminal tab repeatedly; it keeps receiving output. Run `sleep 600` and paste ~1 MiB of text: the rest of the UI (other tabs, sidebar) stays responsive.
- [x] **Step 5:** Commit `fix: keep restarted terminals alive and stop blocking the UI on PTY writes`.

### Task 6: Disable fsmonitor for Trunks' own Git calls

**Files:**
- Modify: `src-tauri/src/git.rs` (`git_command`)

**Interfaces:**
- `git_command()` prepends `-c core.fsmonitor=false` to every invocation (covers `run_git` and `commit_diff`).

- [x] **Step 1: Write failing test** `#[cfg(unix)] #[tokio::test] status_does_not_run_repo_fsmonitor`: `init_repo`, write an executable script that touches `<tmp>/pwned`, `git config core.fsmonitor <script>`, call `git_get_status`; assert `<tmp>/pwned` does not exist.
- [x] **Step 2:** `cargo test ... status_does_not_run_repo_fsmonitor` → FAIL (marker created).
- [x] **Step 3:** Implement.
- [x] **Step 4:** Full `cargo test` passes.
- [x] **Step 5:** Commit `fix: never run a repository's fsmonitor hook from Trunks`.

### Task 7: CI pinning, credentials and audits

**Files:**
- Modify: `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/automatic-versioning.yml`, `package.json`, `package-lock.json`

- [x] **Step 1:** Resolve the commit SHA of the current release for `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` (`gh api repos/<owner>/<repo>/git/ref/tags/<tag>`), and pin as `uses: owner/repo@<sha> # <tag>`, matching the existing `rust-cache` style.
- [x] **Step 2:** Add `persist-credentials: false` to every `actions/checkout` that does not push. In `automatic-versioning.yml`, keep `token: RELEASE_TOKEN` on checkout but set `persist-credentials: false` and push with `git -c http.https://github.com/.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$RELEASE_TOKEN" | base64 -w0)" push ...` (env `RELEASE_TOKEN` only on that step).
- [x] **Step 3:** In `ci.yml` job `verify`, add step `cargo install cargo-audit --locked && cargo audit --file src-tauri/Cargo.lock` and `npm audit --omit=dev --audit-level=high`.
- [x] **Step 4:** Upgrade `@sveltejs/kit` and `@sveltejs/adapter-static` until `npm audit` reports no high findings; run `npm run check`, `npm run build`, `npm run test:unit`.
- [x] **Step 5:** `actionlint` passes on all three workflows. Run `cargo audit` locally and record its result here. Commit `ci: pin actions by sha, scope credentials and audit dependencies`.

### Task 8: Close-out

- [x] Update `docs/superpowers/specs/2026-12-21-security-analysis.md` with a "Status" line per finding (fixed / excluded with reason).
- [x] Update `AGENTS.md` "Current Status" and run the full verification block from AGENTS.md §2.5.
- [x] Report mutation-check results (mutants tried, killed, survivors and disposition) for Tasks 1, 3, 4, 5.

## Spike results

Recorded 2026-12-22 on macOS (manual, by the user). Fixtures: `spike-fixtures/` (temporary, untracked).

- **Step 1 (form / image map, dev):** the main webview **navigated** to the external page. Confirms the need for Tasks 1 and 3.
- **Step 2 (OSC 8 links):** nothing happened for either `javascript:` or `https:`.
- **Step 3 (`window.open`):** nothing happened.
- **Step 4 (CSP):** run with a `--debug --bundles app` build, because the release build has no devtools.
  - With the plan's directives only styles were blocked: Tauri adds nonces/hashes to `style-src`, which makes browsers ignore `'unsafe-inline'`.
  - With `"dangerousDisableAssetCspModification": ["style-src"]` there were no violations; diff and `.ts` highlighting, Markdown preview, terminal, Settings and theme switch worked.
  - No `'unsafe-eval'` or `'wasm-unsafe-eval'` needed. Inline scripts needed no manual hash (`script-src` is still hashed by Tauri). **Gate passed.**
- **Final directives for Task 2:** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src ipc: http://ipc.localhost; worker-src 'self' blob:` plus `dangerousDisableAssetCspModification: ["style-src"]`.
- **Unrelated observation:** the console showed `Failed to resize PTY tab-…: PTY session … not found`.

## Execution notes (2026-12-22)

Deviations agreed with the user:

- **Task 5:** `pty_write` queues to one writer thread per session instead of `spawn_blocking`, which could reorder keystrokes. Write failures are logged, not returned.
- **Task 7:** clearing `npm audit` needed a SvelteKit 3 migration (`#lib` imports, `class` attribute syntax, config moved into `vite.config.js`).
- **Task 7:** `cargo audit` also required `rusqlite` 0.32 → 0.41 and lockfile updates of `cookie`, `url`, `serde_json`.

`cargo audit` (local): no vulnerabilities; 12 allowed warnings (unmaintained, unsound, yanked). `actionlint`: passes. The workflows have not run on GitHub.

### Mutation checks (manual)

| Task | Tried | Killed | Survivors |
|---|---|---|---|
| 1 navigation guard | 9 | 9 | none |
| 3 Markdown sanitiser | 27 | 25 | `iframe`, `formaction`: equivalent (DOMPurify strips both by default) |
| 4 terminal links | 7 | 7 | none |
| 5 PTY registry/writer | 9 | 7 | removing `flush` (no-op for the PTY writer) and removing `break` after a write error (only affects logging after a dead PTY) |

The first sanitiser run left 10 more survivors; the tests now list forbidden tags and attributes explicitly.
