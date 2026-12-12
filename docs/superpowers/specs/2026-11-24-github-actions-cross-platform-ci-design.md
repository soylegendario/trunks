# Cross-platform GitHub Actions CI and releases — Design (short)

Issue: proposed. Size: small change (GitHub Actions workflows, one small script command, docs; no application code changes).

> **Revision 2026-12-12:** updated after `automatic-versioning.yml` landed (PRs #47/#48). Changes from the original design: the release is created as a draft and published only when every platform build succeeds; Linux builds on `ubuntu-22.04`; `main` pushes run verification only; macOS is arm64 only by decision; release tags come from the versioning workflow.

## Intent and why

Build Trunks on native Linux, macOS, and Windows runners so pull requests catch platform-specific compilation and packaging failures, provide installers that can be downloaded for testing (Windows/Linux manual acceptance is still pending), and publish versioned, unsigned installers to GitHub Releases when the versioning workflow tags a version.

## Goals

- Run frontend checks and unit tests, plus Rust checks and tests, on pull requests and `main` pushes.
- On pull requests, build a native Tauri bundle for Linux, macOS, and Windows and expose one temporary downloadable artifact per OS.
- On a `v*` tag, build the same three bundles and publish them as one GitHub Release, never leaving a half-populated public release.

## Non-goals / anti-goals

- Do not sign or notarize macOS or Windows packages; no signing secrets are required.
- Do not claim a successful build proves runtime behavior. Windows and Linux still need manual acceptance.
- No self-hosted runner, paid larger runner, or third-party CI service.
- No Intel macOS (`x86_64`) or universal build, and no Linux/Windows ARM build, for now. Document the limitation in the release notes.
- No auto-updater, no package-manager publishing (winget, Homebrew, apt).

## Constraints

- Standard hosted runners only (free for this public repository): `ubuntu-22.04` x64, `macos-15` arm64, `windows-2022` x64. No cross-compilation between operating systems.
- Linux is built on 22.04 deliberately: an AppImage built on a newer distro requires a newer glibc and will not run on older ones. Tauri 2 needs `webkit2gtk-4.1`, which 22.04 provides.
- Tauri's Linux system libraries must be installed before building.
- `src-tauri/tauri.conf.json` keeps `bundle.targets: "all"` (Linux: deb, rpm, AppImage; macOS: app, dmg; Windows: MSI and NSIS).
- Release profile uses `lto = true` and `codegen-units = 1`, so builds are slow: cache Rust builds and use `--locked` everywhere so a `Cargo.lock` that is out of sync fails CI.
- Pull request workflows must work without secrets, including pull requests from forks, and with read-only permissions.
- The versioning workflow pushes tags with the `RELEASE_TOKEN` PAT. This is required: tags pushed with the default `GITHUB_TOKEN` do not trigger other workflows, so the release workflow would never start.
- The release commit made by the versioning workflow must not carry `[skip ci]`: the tag points at that commit and GitHub would skip the tag-triggered release workflow too (found on the first real run). Loops are avoided because the versioning workflow ignores pushes whose commit starts with `chore(release):` and finds nothing releasable after the tag. `ci.yml` runs verify on that commit.

## Approaches considered

- **A (chosen):** Read-only `ci.yml` for PRs and `main`; separate tag-triggered `release.yml` with a draft-then-publish flow. Keeps write permission out of PR workflows and avoids duplicate or partial releases.
- **B (rejected):** Linux-only checks with no per-OS packages. Misses OS-specific failures and the installers needed for manual acceptance.
- **C (rejected):** One workflow with write permission for both PR CI and releases. Broadens the permission of the workflow that handles pull requests.
- **D (rejected):** Three matrix jobs each creating or updating the release by tag. Parallel jobs can race and create duplicate releases, and a failed job leaves a public half-release.

## Design

### `ci.yml` — triggers: `pull_request`, `push` to `main`

- `permissions: contents: read`; `concurrency` cancels superseded runs of the same PR.
- **verify** (Ubuntu 22.04, Node 24, stable Rust, Rust cache): `npm ci`, `npm run check`, `npm run test:unit`, `cargo check --locked --manifest-path src-tauri/Cargo.toml`, `cargo test --locked --manifest-path src-tauri/Cargo.toml`. The Tauri build runs `npm run build`, so do not repeat it.
- **build** (matrix `ubuntu-22.04`, `macos-15`, `windows-2022`; `fail-fast: false`; **pull requests only**, `needs: verify` is not required so failures surface in parallel): install platform prerequisites, `npm ci`, `npm run tauri build`, upload `src-tauri/target/release/bundle/**` as one artifact per OS, `retention-days: 7`, `if-no-files-found: error`.
- Pushes to `main` run verify only: the same code was already built in the PR, and the tag build follows when a release is cut.

### `release.yml` — trigger: push of tags `v*` (plus `workflow_dispatch` for dry runs)

- Workflow-level `permissions: contents: read`; `contents: write` only on the jobs that create, upload to, or publish the release.
- **validate:** tag must match `^v\d+\.\d+\.\d+$` and equal `v` plus the version shared by `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`. Reuses the existing manifest-sync check in `scripts/auto-version.ts` through a new `verify <tag>` command. Mismatch fails before anything is created.
- **draft:** creates (or, on re-run, reuses) a **draft, pre-release** GitHub Release for the tag with release notes that state the downloads are unsigned and list the platform limitations. Outputs the release id.
- **build:** the native three-OS matrix builds with `tauri-apps/tauri-action` (pinned to a reviewed commit SHA), uploading to the draft by `releaseId`. Re-running a failed job replaces same-named assets and does not touch other OS assets.
- **publish:** `needs: build`; runs only if every matrix job succeeded and turns the draft into a published release, keeping the pre-release flag while the major version is 0. If any build fails the release stays a draft and nothing is visible publicly.
- `workflow_dispatch` takes an existing tag and a `publish` boolean (default `false`) so the whole flow can be exercised and left as a draft without a public release.

### Release notes (unsigned builds)

- **Windows:** SmartScreen shows "unknown publisher"; choose *More info → Run anyway*.
- **macOS (Apple silicon only):** the app is not signed or notarized; Gatekeeper may report it as blocked or damaged. Do not ad-hoc sign it to work around this; document `xattr -cr` for testers.
- **Linux:** deb, rpm, and AppImage built on Ubuntu 22.04.
- Windows/Linux builds are build validation only, not runtime acceptance.

### Third-party actions

Pin non-GitHub-owned actions (`tauri-apps/tauri-action`, Rust toolchain and cache actions) to commit SHAs; GitHub-owned actions use a maintained major tag.

## Acceptance criteria

- A pull request starts verify and all three native builds; a successful run exposes one non-empty artifact per OS that expires after 7 days.
- A failing verify or build job fails the workflow. `cargo ... --locked` fails when `Cargo.lock` is out of sync.
- A push to `main` runs verify only and creates no artifacts or releases.
- A `v*` tag whose version matches the manifests creates a draft pre-release, builds all three OS, and publishes it only after every build succeeded. A tag that does not match fails in `validate` and creates nothing.
- If a platform build fails, the release remains a draft; re-running the failed job completes it without duplicating or deleting assets from other platforms.
- `workflow_dispatch` with `publish: false` produces a complete draft that is never public.
- Pull request CI cannot publish releases and needs no secrets; the release workflow needs no signing secrets.
- CI results are described as build validation only.

## Left to the builder

- Pick maintained versions of the setup/cache/upload actions and the SHA for `tauri-action`; use the Tauri-documented Ubuntu 22.04 package list.
- Confirm bundle output paths per OS and the exact asset names Tauri produces.
- Confirm whether `tauri-action` accepts `releaseId` together with the pinned version; if not, upload the bundles with `gh release upload --clobber` instead.
- Add branch-protection required checks only after the check names are stable. Not part of this change.
