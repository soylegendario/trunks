# Cross-platform GitHub Actions CI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Revision 2026-12-12:** revised after automatic versioning landed. See the spec's revision note for what changed (draft-then-publish release, Ubuntu 22.04, verify-only on `main`, arm64-only macOS).

**Goal:** Add pull request CI that produces temporary native bundles for Linux, macOS, and Windows, plus tag-triggered releases that build unsigned bundles for all three systems and publish them only when every build succeeded.

**Architecture:** `ci.yml` (read-only) verifies PRs and `main` and builds PR bundles. `release.yml` runs on `v*` tags (pushed by `automatic-versioning.yml` with `RELEASE_TOKEN`): validate, create draft pre-release, build the native matrix into the draft, publish.

**Tech Stack:** GitHub Actions, Node 24, stable Rust, Tauri CLI 2, `tauri-apps/tauri-action` (SHA-pinned), `actions/upload-artifact`, `gh` CLI, `actionlint`.

**Spec:** [`docs/superpowers/specs/2026-11-24-github-actions-cross-platform-ci-design.md`](../specs/2026-11-24-github-actions-cross-platform-ci-design.md)

## Global Constraints

- PR CI runs with `contents: read`, no secrets, and works for fork PRs.
- Runners: `ubuntu-22.04`, `macos-15` (arm64), `windows-2022`. Use `--locked` for every `cargo` command.
- PR artifacts: `retention-days: 7`, `if-no-files-found: error`.
- Release only for tags `v<major>.<minor>.<patch>` equal to the shared manifest version; the release is a draft pre-release until all builds succeed.
- No Developer ID, Authenticode, ad-hoc signature, or notarization; document the unsigned limitations in the release notes.
- Keep `bundle.targets` as `all`; no dependency or application code changes.
- Write permission only on the release jobs that need it (`draft`, `build`, `publish`), never in `ci.yml`.
- Pin non-GitHub-owned actions to commit SHAs.

## Review Focus

- A tag mismatch fails in `validate` before any release exists.
- Re-running a failed matrix job does not duplicate or delete other platforms' assets, and the release never becomes public while a build is missing.
- The release workflow really starts from the tag pushed by the versioning workflow (the `RELEASE_TOKEN` PAT is what makes that work).
- The release commit must NOT carry `[skip ci]`: GitHub also skips tag-triggered workflows for a tagged commit with that marker, so `release.yml` would never start. The versioning workflow guards against loops by ignoring pushes whose commit starts with `chore(release):`.
- Windows paths in the artifact upload step and the Linux package list for 22.04.

---

## File map

- Create `.github/workflows/ci.yml`.
- Create `.github/workflows/release.yml`.
- Modify `scripts/auto-version.ts` (new `verify <tag>` command) and `unit-tests/auto-version.test.ts`.
- Modify `README.md` (installing unsigned builds) and `AGENTS.md` (handoff, after implementation).
- Modify the spec only if implementation uncovers a necessary design change.

### Task 1: Pull request CI and temporary OS artifacts

**Files:** Create `.github/workflows/ci.yml`

- [ ] Triggers `pull_request` and `push` to `main`; `permissions: contents: read`; concurrency group per ref cancelling superseded PR runs.
- [ ] `verify` job on `ubuntu-22.04`: checkout, Node 24, stable Rust, Rust cache, Linux Tauri prerequisites; run `npm ci`, `npm run check`, `npm run test:unit`, `cargo check --locked`, `cargo test --locked` (manifest `src-tauri/Cargo.toml`).
- [ ] `build` job, matrix `ubuntu-22.04` / `macos-15` / `windows-2022`, `fail-fast: false`, `if: github.event_name == 'pull_request'`: platform prerequisites, `npm ci`, `npm run tauri build`, upload `src-tauri/target/release/bundle/**` as `trunks-<os>` with the retention and missing-file settings above.
- [ ] Confirm the bundle output paths and that a fork PR needs no secret.

### Task 2: Tag/manifest verification command (TDD)

**Files:** Modify `scripts/auto-version.ts`, `unit-tests/auto-version.test.ts`

- [ ] Write failing tests: a tag matching all five manifests passes; a tag differing from any manifest fails; a malformed tag (`v1.2`, `1.2.3`, `v1.2.3-rc1`) fails.
- [ ] Add a pure `verifyTag(tag, manifestVersion)` plus a `verify <tag>` CLI command reusing the existing manifest reader; make the tests pass.
- [ ] Run `npm run test:unit`.

### Task 3: Release workflow (draft, build, publish)

**Files:** Create `.github/workflows/release.yml`

- [ ] Triggers: `push` tags `v*`, and `workflow_dispatch` with inputs `tag` (required, existing tag) and `publish` (boolean, default `false`). Workflow-level `contents: read`.
- [ ] `validate`: check out the tag, run `node scripts/auto-version.ts verify <tag>`.
- [ ] `draft` (`contents: write`, `needs: validate`): create the draft pre-release for the tag with the unsigned-build notes, or reuse the existing draft on re-run; expose the release id.
- [ ] `build` (`contents: write`, `needs: draft`, same OS matrix, `fail-fast: false`): build with the SHA-pinned `tauri-apps/tauri-action` uploading to the draft by `releaseId` (fall back to `gh release upload --clobber` if the pinned action cannot target an existing release).
- [ ] `publish` (`contents: write`, `needs: build`): only on tag pushes or when `publish` is true, mark the release as published while keeping the pre-release flag if the major is 0. A failed build leaves the draft untouched.
- [ ] Review re-run behavior: re-running one failed matrix job must not remove other platforms' assets.

### Task 4: Validate, document, hand off

**Files:** Modify `README.md`, `AGENTS.md`, this plan

- [ ] Run `actionlint` on both workflows and fix every report.
- [ ] Open a PR and confirm verify runs, all three native builds pass, and each artifact is non-empty and expires in 7 days; confirm `main` pushes run verify only.
- [ ] Exercise the release flow with `workflow_dispatch` on an existing tag with `publish: false`; confirm a complete draft with all three platforms and that nothing is public. Delete the draft afterwards.
- [ ] Leave the first public release for the next intended `feat:`/`fix:` merge; do not create a disposable public release. After that run, verify the tag fired `release.yml`.
- [ ] Add a README section on installing unsigned builds (SmartScreen, Gatekeeper/`xattr -cr`, Linux packages, arm64-only macOS).
- [ ] Record the real check names in `AGENTS.md` and update status; do not record Windows/Linux runtime acceptance as passed.
