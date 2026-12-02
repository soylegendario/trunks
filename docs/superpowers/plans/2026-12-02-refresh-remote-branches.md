# Refresh Remote Branches

**Goal:** Let users update remote-tracking refs and see newly published branches in Trunks without fetching implicitly during branch-list queries.

## Tasks

- [x] Add a native `git fetch --all --prune` command and a local-remote integration test covering new and deleted branches.
- [x] Add explicit refresh actions to the Create Worktree branch selector and Commit History base selector.
- [x] Update the roadmap and README usage guide/changelog.
- [x] Run frontend checks, build, unit tests, and backend tests.

## Verification Notes

- `npm run check`, `npm run build`, `npm run test:unit` (148 tests), and `cargo test --manifest-path src-tauri/Cargo.toml` (114 tests) passed.
- `cargo fmt --check` reports formatting differences across existing Rust modules; no repository-wide reformat was applied to avoid unrelated churn.