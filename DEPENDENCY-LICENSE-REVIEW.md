# Dependency License Review

This is a preliminary manifest and lockfile review of `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock`. It is not a legal opinion or a substitute for checking notices in each release bundle.

## Compatible licenses observed

- The direct JavaScript runtime dependencies (`@tauri-apps/api`, `@tauri-apps/plugin-clipboard-manager`, `@tauri-apps/plugin-opener`, `@xterm/xterm`, and `@xterm/addon-fit`) declare MIT or MIT/Apache-2.0 alternatives.
- The direct JavaScript development tools (`@sveltejs/adapter-static`, `@sveltejs/kit`, `@sveltejs/vite-plugin-svelte`, `@tauri-apps/cli`, `svelte`, `svelte-check`, `typescript`, and `vite`) declare MIT or Apache-2.0 terms.
- The direct Rust dependencies (`tauri`, `tauri-plugin-clipboard-manager`, `tauri-plugin-opener`, `portable-pty`, `rusqlite`, `serde`, `serde_json`, `sha2`, `tempfile`, and `tokio`) use permissive MIT and/or Apache-2.0 terms. Apache-2.0 is compatible with GPL v3.
- The reviewed transitive dependency metadata primarily declares MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, or Unlicense terms, which do not present an apparent GPL v3 compatibility conflict.

## Addition (M3)

- `@xterm/addon-serialize` 0.13.0 declares the MIT license and a peer dependency of `@xterm/xterm ^5.0.0`, which matches the installed 5.5. Later versions target xterm 6 and must not be used until xterm is upgraded. It is now a direct JavaScript runtime dependency (M3 Task 2); no other dependency is added by M3. Metadata-only screening, same caveats as below.

## Addition (`@pierre/diffs`, read-only diff and file inspection)

- Reviewed npm release `@pierre/diffs` 1.7.2: its package metadata declares Apache-2.0, which is compatible with this GPL-3.0-only project. The installed package has not yet been assessed from a release artifact; this remains metadata screening, not legal advice.
- The package reports 12,604,494 unpacked bytes and depends on `diff`, `shiki`, `lru_map`, and Pierre theme/highlighting packages. React and React DOM are optional peer dependencies; Trunks can use the documented vanilla JavaScript API without adding React.
- For Svelte, patches use `parsePatchFiles` followed by vanilla `FileDiff`, and file tabs use vanilla `File`; `PatchDiff` is in the React API and is not used. Both reuse the Vite worker entry `@pierre/diffs/worker/worker.js`; the custom CSS-variable theme uses Trunks' existing `--accent-primary` and dark surface colors.
- The first two read-only deliveries passed `npm run build` and `npm run tauri build -- --bundles app` on macOS. Adding `File` did not add a dependency or worker entry; the worker remains 11,012 kB uncompressed (about 2.0 MB gzip), and the generated `.app` bundle is 11.63 MiB. Vite reports chunks above 500 kB. Manual UI acceptance for diff/file/Markdown cases remains pending; reassess footprint and runtime performance before enabling editing.
- Decision: proceed with pinned `1.7.2` for read-only diff and file rendering because its license and vanilla API fit the current stack and the production Tauri build resolves its worker. Reassess if runtime performance or bundle size proves unsuitable.

## Addition (versioned file read/write API)

- Added direct Rust dependencies `sha2` 0.11.1 and `tempfile` 3.27.0; both declare `MIT OR Apache-2.0` and are compatible with this GPL-3.0-only project. Metadata was checked with `cargo info`.
- `sha2` computes opaque revisions over original bytes; it was already present transitively through `tauri-codegen`. `tempfile` creates a securely named sibling file; replacement uses `std::fs::rename` rather than `NamedTempFile::persist` so the target follows the platform's standard rename operation.
- Save behavior has been tested on macOS only. Windows/Linux and network filesystem semantics remain unverified; this is not a cross-platform acceptance claim.

## Addition (bundled Shiki `github-dark` theme)

- Diffs and file tabs now use the `github-dark` theme bundled with Shiki instead of the custom CSS-variable theme described above (which was tinted by `--accent-primary`). No new direct dependency: `shiki` and `@shikijs/themes` 4.6.0 are already installed transitively through `@pierre/diffs` and declare the MIT license, compatible with this GPL-3.0-only project. Metadata-only screening of the package license; the upstream license of the individual theme file was not reviewed.
- The highlighting worker pool is now kept for the whole session and preloads common grammars. Bundle size, worker memory and release-build timing were not measured.

## Addition (native clipboard)

- Added `@tauri-apps/plugin-clipboard-manager` 2.5.0 and `tauri-plugin-clipboard-manager` 2.5.0, both declaring MIT or Apache-2.0 licensing. The app enables only text read/write permissions for the main window; image and HTML clipboard permissions remain disabled.
- The clipboard API is used only for Windows terminal Ctrl+C/Ctrl+V handling. Native Windows GUI behavior remains to be manually verified.

## Addition (Markdown sanitiser tests)

- Added the direct JavaScript development dependency `jsdom` 29.1.1, which declares the MIT license, compatible with this GPL-3.0-only project. It is used only by unit tests and is not bundled in the app. 31.x was not used because it requires Node 24.15 or later. Metadata-only screening.

## Requires verification

- MPL-2.0 crates appear in the Rust lockfile, including `cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, and `selectors`. MPL 2.0 section 3.3 provides a route for distributing a larger work under GPL v3, subject to its conditions; confirm the relevant versions do not exclude secondary licenses and preserve the MPL notices and availability of MPL-covered files as required.
- `lightningcss` and its platform packages declare MPL-2.0 in the JavaScript lockfile as development/build-tool dependencies. They are not direct runtime dependencies and are not normally bundled as application code, but confirm this against the actual release build contents.
- Cargo has target-specific dependencies for native webview platforms. Review the dependency notices and actual linked/bundled components for each release target, rather than assuming every lockfile entry is present in every binary.

## Potential incompatibilities

No dependency clearly identified in this manifest/lockfile review appears incompatible with GPL v3. The versioned file API adds the two direct Rust dependencies listed above; no JavaScript dependencies were added. This is a metadata-based screening; it does not verify every release artifact, optional feature, or upstream license exception.

## References

- [GNU GPL license compatibility guidance](https://www.gnu.org/licenses/license-list.html)
- [Mozilla MPL 2.0 FAQ, including GPL combination guidance](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)
