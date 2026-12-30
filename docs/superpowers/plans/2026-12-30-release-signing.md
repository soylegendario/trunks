# Release Signing (zero-cost) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every installer published by `release.yml` carries the strongest signature obtainable without paying: Authenticode via SignPath Foundation on Windows, ad-hoc signature on macOS, and Sigstore keyless signatures plus `SHA256SUMS` for all assets.

**Architecture:** Windows installers are built unsigned by `tauri-action` (no release upload), submitted to SignPath from the same job, and the signed files are uploaded to the draft release. A new `sign` job, after all builds, writes `SHA256SUMS` and signs every asset keylessly with cosign using the workflow's OIDC identity. A verification script (TypeScript, unit-tested) runs in `sign` and as the `publish` gate, so nothing is published unless every signature verifies against the exact workflow identity.

**Tech Stack:** GitHub Actions, `tauri-apps/tauri-action`, SignPath Foundation + `signpath/github-action-submit-signing-request@v3`, `sigstore/cosign-installer` + cosign (keyless, `--bundle`), Node 24 native TypeScript (`node --test`).

**Spec:** none. Decisions were agreed in chat on 2026-12-30 and are recorded under "Decisions" below. Facts about SignPath terms must be re-checked at application time.

## Decisions (do not re-litigate)

- Repo is personal, public, GPL-3.0 (`gh repo view`: `soylegendario/trunks`). No budget. No Apple Developer Program, no paid Windows certificate.
- macOS: ad-hoc signature only (`signingIdentity: "-"`). Gatekeeper still prompts; the `xattr -cr` instruction in README stays. Developer ID + notarization is explicitly out of scope (99 USD/year; revisit if adoption justifies it).
- Windows: SignPath Foundation OSS certificate. Publisher shown is "SignPath Foundation". SmartScreen reputation is not guaranteed to be instant.
- Linux: no distro-level signing. cosign keyless bundles and `SHA256SUMS` only. No GPG key to custody.
- No GitHub `environment` for the SignPath token: it is a repository secret and SignPath itself enforces origin (repo, ref) per signing policy. Residual risk: a collaborator with write access can trigger runs; mitigated by the release policy accepting tag refs only.
- Policy selection: `github.ref_type == 'tag'` uses signing policy `release-signing`; anything else (branch `workflow_dispatch` dry runs) uses `test-signing`.

## Global Constraints

- Actions are pinned by full commit SHA with a `# vX.Y.Z` comment (repo convention in `release.yml`). Resolve with `gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq .object` and dereference if `type == "tag"`.
- Workflow permissions stay least-privilege: top-level `contents: read`; `id-token: write` only on the `sign` job; `contents: write` only where a release upload happens.
- `main` is protected and the versioning workflow auto-tags merges by Conventional Commit title. The signing PR title MUST be `ci:` (creates no version). A later `fix:`/`feat:` merge cuts the first signed release.
- Tag runs publish automatically when every job succeeds. Never merge a signing change that has not passed a `workflow_dispatch` dry run with `publish: false`.
- New project docs live under `docs/superpowers/`; results go to `docs/milestones/release-signing-results.md` (AGENTS.md section 2).
- Commits only on explicit user request, on branch `ci/release-signing` (never directly on `main`), with the attribution trailer from the session.
- Verification commands from AGENTS.md section 2 must pass at the end: `npm run check && npm run build`, `npm run test:unit`, `cargo check --manifest-path src-tauri/Cargo.toml`, plus `actionlint`.

## Review Focus

1. **Wrong signer accepted.** A signature from another repo/workflow/ref must be rejected: the test asserts `--certificate-identity` is the exact string `https://github.com/<repo>/.github/workflows/release.yml@<ref>` (never a regexp) and the issuer is `https://token.actions.githubusercontent.com`.
2. **Orphans in either direction.** An asset without `.sigstore.json`, or a bundle without its asset, fails verification (a missing signature must never read as "nothing to check").
3. **Hostile or malformed `SHA256SUMS`.** Entries with path separators or `..`, duplicate names, bad hex, or naming a file not in the release are rejected.
4. **Re-runs on the same draft.** `sign` re-run must replace old `SHA256SUMS` and bundles (`--clobber`) and must not sign its own outputs (no `*.sigstore.json` of `*.sigstore.json`, no signature over `SHA256SUMS` listed in itself).
5. **SignPath outage or rejection.** The Windows leg fails, no Windows asset reaches the release, `publish` is skipped (the existing "installer for every platform" gate still catches it), and a re-run is idempotent.

---

## File Structure

| File | Responsibility |
|---|---|
| `scripts/verify-release.ts` (create) | Pure verification logic + small CLI: checksums and cosign bundles over a local directory of release assets |
| `unit-tests/verify-release.test.ts` (create) | `node:test` coverage for the above, with an injected fake `cosign` runner |
| `src-tauri/tauri.conf.json` (modify) | `bundle.macOS.signingIdentity = "-"` |
| `.github/workflows/release.yml` (modify) | macOS signature check, Windows SignPath steps, new `sign` job, stronger `publish` gate |
| `README.md`, `.github/release-notes.md` (modify) | Install notes, verification instructions, SignPath code-signing policy statement, changelog entry |
| `AGENTS.md` (modify) | Status entry and next objective |
| `docs/milestones/release-signing-results.md` (create) | Evidence from dry run and first signed release |

## Task 0: Preconditions (human actions and gates)

No code. Do these first because SignPath approval is the long pole (days to weeks) and everything else can proceed in parallel.

- [ ] **Step 1: Gate on the baseline.** AGENTS.md "Next Objective" says the cross-platform workflows have never run on GitHub. Complete that first: PR build green, then `workflow_dispatch` of `release.yml` with an existing tag (for example `v0.1.3`) and `publish: false`. Record the real asset names (`ls` of the draft release). Signing a pipeline that has not run once only adds variables to the first failure.
- [ ] **Step 2: Apply to SignPath Foundation** (signpath.org, free OSS program) with the repo URL. Expected requirements to confirm on their site: OSI-approved license (GPL-3.0 qualifies), public repo, builds on GitHub-hosted runners, a published code-signing policy section in the README (Task 5), no bundled malware or proprietary signed blobs. Expected outcome: an organization id and a project to configure.
- [ ] **Step 3: Configure the SignPath project** once approved:
  - Link the GitHub.com trusted build system to `soylegendario/trunks`.
  - Create two signing policies: `test-signing` (test certificate, any ref) and `release-signing` (OSS certificate, origin restricted to tags matching `refs/tags/v*`).
  - Create an artifact configuration (default slug) with this content:

    ```xml
    <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
      <zip-file>
        <msi-file path="*.msi"><authenticode-sign/></msi-file>
        <pe-file path="*-setup.exe"><authenticode-sign/></pe-file>
      </zip-file>
    </artifact-configuration>
    ```
  - Create a CI user with submitter permission on both policies; generate its API token.
- [ ] **Step 4: Store configuration in GitHub** (Settings → Secrets and variables → Actions): secret `SIGNPATH_API_TOKEN`; repository variables `SIGNPATH_ORGANIZATION_ID` and `SIGNPATH_PROJECT_SLUG`. Do not create other secrets: cosign keyless needs none.
- [ ] **Step 5: Create the working branch** `ci/release-signing` from an up-to-date `main`.

## Task 1: Release verification script

**Files:**
- Create: `scripts/verify-release.ts`
- Test: `unit-tests/verify-release.test.ts`

**Interfaces:**
- Produces (exported from `scripts/verify-release.ts`):
  - `export const OIDC_ISSUER = "https://token.actions.githubusercontent.com"`
  - `export function parseChecksums(text: string): Map<string, string>` — name → lowercase hex sha256. Throws `Error` on malformed line, bad hex length, duplicate name, or name containing `/`, `\` or equal to `..`/`.`.
  - `export function signerIdentity(repo: string, ref: string): string` — `https://github.com/${repo}/.github/workflows/release.yml@${ref}`.
  - `export type CosignRunner = (args: string[]) => void` — throws when cosign exits non-zero.
  - `export async function verifyRelease(dir: string, repo: string, ref: string, runCosign: CosignRunner): Promise<string[]>` — returns human-readable error strings; empty array means verified.
  - CLI (guarded by `import.meta.url` main check, same pattern as `scripts/auto-version.ts`): `node scripts/verify-release.ts <dir> --repo <owner/name> --ref <git ref>`; exits 1 and prints each error when non-empty. The default runner spawns `cosign` with `execFileSync`.
- Consumes: nothing from other tasks.

- [ ] **Step 1: Write failing tests** in `unit-tests/verify-release.test.ts` (use temp dirs; fake runner records calls). One assertion per behavior:
  - `parseChecksums` accepts `<64 hex>  name` lines (two spaces, `sha256sum` format) and ignores blank lines.
  - `parseChecksums` throws for `../x`, `a/b`, duplicate names, 63-char hex, and non-hex.
  - `verifyRelease` returns `[]` for a dir with assets `a.dmg`, `b.msi`, matching `SHA256SUMS`, and `a.dmg.sigstore.json`, `b.msi.sigstore.json`, `SHA256SUMS.sigstore.json`.
  - Fake runner is called once per asset **and** once for `SHA256SUMS`, each with exactly `["verify-blob","--bundle","<dir>/<name>.sigstore.json","--certificate-identity","https://github.com/o/r/.github/workflows/release.yml@refs/tags/v1.2.3","--certificate-oidc-issuer","https://token.actions.githubusercontent.com","<dir>/<name>"]`. (Review Focus 1.)
  - Tampering one byte of an asset yields an error naming the asset (checksum mismatch).
  - Asset without bundle yields an error; bundle without asset yields an error. (Review Focus 2.)
  - `SHA256SUMS` listing a file absent from the dir, and a dir file absent from `SHA256SUMS`, each yield an error.
  - A runner that throws for one file yields an error naming that file and does not stop checking the others.
  - `SHA256SUMS` and `*.sigstore.json` files are never expected to appear inside `SHA256SUMS`. (Review Focus 4.)
- [ ] **Step 2: Run and confirm failure.** `node --test unit-tests/verify-release.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** the interface above in `scripts/verify-release.ts`. Hash with `node:crypto` streaming; compare names as exact strings; collect all errors instead of throwing on the first.
- [ ] **Step 4: Run tests.** `npm run test:unit` → all pass (previous count was 222; expect it to grow by the new cases).
- [ ] **Step 5: Mutation-check (manual, per user rules).** In `scripts/verify-release.ts`, one at a time: change the identity to `startsWith` semantics or drop `ref`; drop the orphan-bundle check; skip the `SHA256SUMS` cosign call; make duplicate names overwrite silently. Each mutant must fail at least one test; back up the file first, restore with `cp` and verify with `cmp`. Report killed/survived.
- [ ] **Step 6: Typecheck.** `npm run check` → 0 errors, 0 warnings.
- [ ] **Step 7: Commit** (only if the user asks): `ci: add release signature verification script`.

## Task 2: macOS ad-hoc signature

**Files:**
- Modify: `src-tauri/tauri.conf.json` (`bundle` block, currently lines 30-40)
- Modify: `.github/workflows/release.yml` (`build` job)

**Interfaces:** none consumed or produced.

- [ ] **Step 1: Establish the red state locally.** On macOS: `PATH=/usr/bin:$PATH npm run tauri build -- --bundles app`, then `codesign -dv src-tauri/target/release/bundle/macos/trunks.app 2>&1 | grep Signature`. Record the current output (expected: no `Signature=adhoc`, or a linker-only signature).
- [ ] **Step 2: Add `"macOS": { "signingIdentity": "-" }`** inside `bundle` in `tauri.conf.json`. No entitlements file and no hardened runtime: they are only required with a Developer ID identity.
- [ ] **Step 3: Rebuild and verify green.** Repeat the build; `codesign --verify --deep --strict --verbose=2 <app>` exits 0 and `codesign -dv <app> 2>&1` prints `Signature=adhoc`.
- [ ] **Step 4: Smoke test the app.** Launch the built app, open a terminal tab, confirm the PTY spawns a shell. Ad-hoc signing without hardened runtime must not change runtime behavior; if it does, stop and report instead of adding entitlements blindly.
- [ ] **Step 5: Add a CI check step** to the `build` job, after `tauri-action`, `if: matrix.name == 'macos'`, running the two `codesign` commands from Step 3 and failing the job if `Signature=adhoc` is absent (`grep -q`).
- [ ] **Step 6: Lint.** `actionlint` → clean.

## Task 3: cosign keyless signing and publish gate

**Files:**
- Modify: `.github/workflows/release.yml`

**Interfaces:**
- Consumes: `verifyRelease` CLI from Task 1: `node scripts/verify-release.ts <dir> --repo "$GITHUB_REPOSITORY" --ref "$GITHUB_REF"`.
- Produces: release assets `SHA256SUMS`, `SHA256SUMS.sigstore.json`, and `<asset>.sigstore.json` for every installer.

- [ ] **Step 1: Add job `sign`** (`needs: [draft, build]`, `runs-on: ubuntu-22.04`, `permissions: { contents: write, id-token: write }`). Steps, in order:
  1. Checkout the workflow's own commit (for `scripts/verify-release.ts`), `persist-credentials: false`.
  2. `actions/setup-node` Node 24.
  3. `sigstore/cosign-installer` pinned by SHA, with the cosign release pinned to an explicit version.
  4. Download every release asset into `assets/` with `gh release download` using the release id from `needs.draft.outputs.release_id`; first delete any existing `SHA256SUMS*` and `*.sigstore.json` from the release (`gh release delete-asset`) so a re-run starts clean. (Review Focus 4.)
  5. `cd assets && sha256sum * > SHA256SUMS` (run before any bundle exists, so it lists installers only).
  6. For each file in `assets/` (installers and `SHA256SUMS`): `cosign sign-blob --yes --bundle "$f.sigstore.json" "$f"`.
  7. `gh release upload --clobber` for `SHA256SUMS` and all bundles.
  8. Run the verification CLI against `assets/` with `--ref "$GITHUB_REF"`. A dry run from a branch therefore verifies against the branch identity.
- [ ] **Step 2: Strengthen `publish`.** Change `needs` to `[draft, build, sign]`; add a checkout of the workflow commit, Node 24, cosign install, `gh release download` of all assets, and the same verification CLI call as a final gate before the existing `PATCH draft=false`. Keep the existing per-extension asset check.
- [ ] **Step 3: Lint.** `actionlint` → clean.
- [ ] **Step 4: Dry run (green check).** Push the branch; run `release.yml` via `workflow_dispatch` on branch `ci/release-signing` with `tag: v0.1.3`, `publish: false`. Expected: `sign` succeeds; draft release contains `SHA256SUMS`, `SHA256SUMS.sigstore.json`, one `.sigstore.json` per installer.
- [ ] **Step 5: Independent verification from a clean machine.** Download the draft's assets with `gh release download v0.1.3 -D /tmp/dl` (scratchpad dir), then `cosign verify-blob` one installer by hand with `--certificate-identity https://github.com/soylegendario/trunks/.github/workflows/release.yml@refs/heads/ci/release-signing`. Passing here proves the script and the real cosign agree.
- [ ] **Step 6: Negative check.** Edit one downloaded installer (append a byte) and run the verification CLI: must exit 1 naming that file. Re-run the dry run a second time to prove idempotence (no duplicate or nested bundles).

## Task 4: Windows signing with SignPath (blocked until Task 0 Step 3 completes)

**Files:**
- Modify: `.github/workflows/release.yml` (`build` job, Windows leg)

**Interfaces:**
- Consumes: secret `SIGNPATH_API_TOKEN`; variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`; policies `test-signing`, `release-signing`.
- Produces: signed `*.msi` and `*-setup.exe` uploaded to the draft release in place of unsigned ones.

- [ ] **Step 1: Stop `tauri-action` from uploading on Windows.** Set `releaseId` to `${{ matrix.name != 'windows' && needs.draft.outputs.release_id || '' }}` and `tagName` likewise. Confirm in the dry run that the Windows leg builds without touching the release (if `tauri-action` refuses to run without `tagName`, fall back to `npm run tauri build` for the Windows leg only).
- [ ] **Step 2: Stage unsigned installers** (`if: matrix.name == 'windows'`, `shell: bash`): copy `src-tauri/target/release/bundle/msi/*.msi` and `bundle/nsis/*-setup.exe` into `unsigned/`; fail if either glob matches nothing.
- [ ] **Step 3: `actions/upload-artifact`** (pinned, `id: unsigned`) of `unsigned/` as `windows-unsigned`.
- [ ] **Step 4: Submit to SignPath** with `signpath/github-action-submit-signing-request@v3` (pinned by SHA): `api-token`, `organization-id`, `project-slug` from the stored values; `signing-policy-slug: ${{ github.ref_type == 'tag' && 'release-signing' || 'test-signing' }}`; `github-artifact-id: ${{ steps.unsigned.outputs.artifact-id }}`; `wait-for-completion: true`; `output-artifact-directory: signed`. Timeout left at the default 600 s unless the dry run shows it is too short.
- [ ] **Step 5: Verify the signatures** with `pwsh`: for each file in `signed/`, `(Get-AuthenticodeSignature $f).Status`. For `release-signing` require `Valid`; for `test-signing` require anything other than `NotSigned` (test certificates are untrusted by design). Fail the job otherwise. (Review Focus 5.)
- [ ] **Step 6: Upload to the draft release** with `gh release upload "$TAG" signed/* --clobber`, using `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`.
- [ ] **Step 7: Dry run.** `workflow_dispatch` from `main` after merging the `ci:` PR (or from the branch; both use `test-signing`): the draft's `.msi`/`.exe` are signed with the test certificate and the step in 5 passes.
- [ ] **Step 8: Failure drill.** Temporarily set a wrong `signing-policy-slug` on the branch: the Windows leg must fail, `sign` and `publish` must not run, and the draft must contain no Windows asset. Revert.

## Task 5: Documentation

**Files:**
- Modify: `README.md` ("Installing a Release Build" at line 100; Changelog at line 197), `.github/release-notes.md`, `AGENTS.md` (section 4), create `docs/milestones/release-signing-results.md`.

- [ ] **Step 1: README install notes.** State what is now signed and what is not: Windows Authenticode via SignPath Foundation (SmartScreen may still warn until reputation builds); macOS ad-hoc only (keep the `xattr -cr` instruction; say it is not notarized); Linux no OS-level signature.
- [ ] **Step 2: README "Verifying downloads".** Document `sha256sum -c SHA256SUMS` and the `node scripts/verify-release.ts <dir> --repo soylegendario/trunks --ref refs/tags/<tag>` command, plus the equivalent single-file `cosign verify-blob` with the exact identity.
- [ ] **Step 3: README "Code signing policy"** section required by SignPath Foundation: attribution sentence ("Free code signing provided by SignPath.io, certificate by SignPath Foundation"), roles (committer/reviewer/approver: the repository owner), and a privacy statement that the app does not transmit data for signing. Re-check the exact wording against SignPath's current terms before publishing.
- [ ] **Step 4: Update `.github/release-notes.md`** to match Step 1 (it currently says "Unsigned builds").
- [ ] **Step 5: Changelog entry** dated 2026-12-30 (newest first) in `README.md`; update the older "Installers are unsigned" sentence.
- [ ] **Step 6: AGENTS.md.** Add a status bullet (what changed, test counts, what remains pending) and keep "Next Objective" accurate. Do not add this plan as "active" unless work is still in progress.
- [ ] **Step 7: Full verification.** `npm run check && npm run build && npm run test:unit`, `cargo check --manifest-path src-tauri/Cargo.toml`, `actionlint`, `git diff --check`.

## Task 6: First signed release and acceptance

- [ ] **Step 1: Open the PR titled `ci: sign release installers`** (no version bump). Personal repo: the MR rules (reviewers, AI labels, Slack) do not apply, and there is no comprehension gate. Wait for green PR checks.
- [ ] **Step 2: Merge, then dispatch** `release.yml` from `main` with `tag` = latest tag and `publish: false`. Confirm Task 3 Step 4 and Task 4 Step 7 outcomes again from `main`.
- [ ] **Step 3: Cut the real release** by merging any `fix:`/`feat:` change (or a small `fix(release):` commit). The versioning workflow tags it; the tag run uses `release-signing`.
- [ ] **Step 4: Acceptance on real machines**, recorded in `docs/milestones/release-signing-results.md`:
  - Windows: `Get-AuthenticodeSignature` shows `Valid` and the publisher "SignPath Foundation"; note whether SmartScreen still warns.
  - macOS: `codesign -dv` shows `adhoc`; first launch after download behaves as documented in the README.
  - Any OS: the verification CLI passes on the published release; `cosign verify-blob` by hand passes.
- [ ] **Step 5: Calendar a rotation check.** SignPath API tokens and the `RELEASE_TOKEN` PAT expire; note both dates in the results file.

## Self-Review

- **Coverage:** macOS ad-hoc (Task 2), Linux/all-asset signing and checksums (Tasks 1, 3), Windows (Task 4), docs and policy text (Task 5), acceptance (Task 6), SignPath onboarding (Task 0). Out of scope by decision: Developer ID/notarization, GPG/AppImage signing, updater keys.
- **Consistency:** `verifyRelease(dir, repo, ref, runCosign)` and the CLI flags `--repo`/`--ref` are identical in Tasks 1 and 3; bundle names are always `<asset>.sigstore.json`.
- **Open risks to confirm during execution, not assumed here:** `tauri-action` behavior with no `releaseId`/`tagName` (Task 4 Step 1 has a fallback); exact SignPath artifact-configuration syntax and OSS onboarding terms; the first-ever GitHub run of these workflows (Task 0 Step 1).
