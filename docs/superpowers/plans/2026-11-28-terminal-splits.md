# Terminal Splits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the central area into a per-worktree tree of panes: drag tabs to an edge to split, and split buttons that open a short-lived shell inside the same tab.

**Architecture:** The layout is a pure immutable tree (`src/lib/layout-logic.ts`, unit-tested). The page computes each pane's rectangle from it. Every `TerminalView` and read-only viewer stays in one flat list and is positioned absolutely in its pane's rectangle, so xterm is never reparented or remounted. Per-pane tab bars, dividers and drag are thin Svelte layers over that logic.

**Tech Stack:** Svelte 5 (runes), TypeScript, xterm.js, Tauri 2, Node test runner (`npm run test:unit`).

**Spec:** `docs/superpowers/specs/2026-11-28-terminal-splits-design.md`

## Global Constraints

- One layout per worktree path (key `""` when no worktree is selected). Never mix worktrees or projects in one layout.
- Drag uses **pointer events**, never the HTML5 drag-and-drop API (Tauri on Windows).
- No new Rust command, no SQLite/schema change, no new npm dependency. The only permitted Rust change is a PTY-kill-on-quit hook, and only if Task 4 Step 6 finds it missing.
- Layouts are in memory only; not persisted across restarts.
- Ephemeral shells: not in `tabs`, the sidebar, or pane tab bars; no close button, snapshots, or persistence. They inherit the parent's cwd and take keyboard focus on creation; `exit` closes their pane.
- xterm instances are never remounted or reparented when a pane moves or resizes (anti-goal).
- Before finishing: `npm run check && npm run build`, `npm run test:unit`, `cargo test --manifest-path src-tauri/Cargo.toml`; README Changelog entry and `AGENTS.md` status updated (repo rule). Docs live under `docs/superpowers/`.
- Commit steps run only when the user asks (`AGENTS.md` §6); conventional prefixes.

## Review Focus

- Switching worktree and back restores that worktree's layout; with no worktree selected all tabs live in the `""` layout; tabs of another worktree never appear in a layout (Task 2 reconcile test, Task 3 manual).
- Dropping a pane's only tab on its own edge or centre, or dragging the sole tab of the sole pane → no change, no crash (Task 2).
- Closing the last tab of a nested pane collapses the split and moves focus to the sibling; closing a parent terminal removes its ephemerals and kills their PTYs (Task 2 test, Task 4 manual).
- Tiny window or extreme ratio → ratios clamped, no pane rect has negative width/height (Task 1).
- Rapid split clicks, or `exit` typed right after creating an ephemeral → unique ids, pane closes, no PTY left behind (Task 1 `ephemeralId`, Task 4 manual).

---

### Task 1: Layout model, rectangles, resize

**Files:**
- Create: `src/lib/layout-logic.ts`, `unit-tests/layout-logic.test.ts`

**Interfaces:**
- Produces (all exported from `layout-logic.ts`):
  - Types: `Rect = {x,y,w,h: number}`; `PaneTabRef = {kind:"terminal"; id} | {kind:"file"; id} | {kind:"ephemeral"; id; parentId}` (ids are unique across kinds); `Pane = {type:"pane"; id; tabs: PaneTabRef[]; activeIndex}`; `Split = {type:"split"; id; dir:"row"|"col"; ratio; a: LayoutNode; b: LayoutNode}` (`row` = a left / b right, `col` = a top / b bottom); `LayoutNode = Pane | Split`; `Layout = {root: LayoutNode; focusedPaneId: string; seq: number}` (`seq` generates ids `p<n>`/`s<n>`); `PaneRect = {paneId; rect}`; `DividerRect = {splitId; dir; rect: Rect; splitBounds: Rect}`; `Placement = {paneId; rect: Rect; active: boolean; focused: boolean}`.
  - Constants: `MIN_RATIO = 0.15`, `DIVIDER = 4`.
  - `createLayout(tabs: PaneTabRef[], activeId?: string): Layout` — one pane holding all tabs; active = `activeId` if present, else the last tab.
  - `findPane(layout, tabId): Pane | null`, `focusedPane(layout): Pane`, `activeRef(layout): PaneTabRef | null` (active tab of the focused pane).
  - `computeRects(layout, bounds: Rect): {panes: PaneRect[]; dividers: DividerRect[]}` — for a split, `available = total - DIVIDER`, `a` gets `floor(available * ratio)`, divider is `DIVIDER` thick between them; all sizes `Math.max(0, …)`.
  - `placeTabs(layout, panes: PaneRect[], barHeight: number): Map<string, Placement>` — body rect = pane rect minus `barHeight` at the top (height clamped ≥ 0); `active` = the pane's `activeIndex` tab; `focused` = pane is the focused one.
  - `resizeSplit(layout, splitId, ratio): Layout` — clamps to `[MIN_RATIO, 1 - MIN_RATIO]`; returns the same object if the split does not exist.
  - `ephemeralId(parentId: string, n: number): string` → `eph-<parentId>-<n>`.

- [x] **Step 1: Write failing tests** in `unit-tests/layout-logic.test.ts` (style of `unit-tests/center-tab.test.ts`, importing `../src/lib/layout-logic.ts`). Build split trees as literals typed `Layout`. Names/assertions:
  - `createLayout puts every tab in one pane, active defaults to the last`; honours `activeId`; `focusedPaneId` is that pane.
  - `computeRects of a single pane returns the bounds and no dividers`.
  - `computeRects row split: a.w + DIVIDER + b.w === bounds.w, b.x === a.w + DIVIDER, one divider whose splitBounds equals bounds` (bounds `{0,0,1004,600}`, ratio 0.5); and a `col` split on heights.
  - `computeRects never yields negative sizes` for depth-3 nesting in bounds `{0,0,10,10}` (Review Focus).
  - `placeTabs: body rect starts barHeight below the pane; only the activeIndex tab is active; only the focused pane is focused`.
  - `resizeSplit clamps 0.01 to MIN_RATIO and 0.99 to 1 - MIN_RATIO`; unknown split id → `strictEqual` same object.
  - `ephemeralId is distinct per counter and prefixed eph-` (Review Focus: rapid creation).
- [x] **Step 2: Run** `node --test unit-tests/layout-logic.test.ts` → FAIL (module missing).
- [x] **Step 3: Implement** the interface above in `src/lib/layout-logic.ts`. Pure functions, no Svelte imports; treat layouts as immutable (return new objects).
- [x] **Step 4: Run** the same command → PASS.
- [x] **Step 5: Commit** `feat: add pure layout tree model for terminal splits`.

---

### Task 2: Layout mutations

**Files:**
- Modify: `src/lib/layout-logic.ts`, `unit-tests/layout-logic.test.ts`

**Interfaces:**
- Consumes: Task 1 types and helpers.
- Produces — every function returns the **same `Layout` object** when it changes nothing (callers rely on identity to avoid effect loops):
  - `activateTab(layout, tabId): Layout` — focuses the pane holding the tab and sets its `activeIndex`.
  - `focusPane(layout, paneId): Layout`.
  - `closeTab(layout, tabId): Layout` — removes the ref, clamps `activeIndex`; an emptied pane that is not the only pane is removed and its parent split is replaced by the sibling; if the focused pane vanished, focus moves to the sibling's first pane. The only pane may end empty (`tabs: []`).
  - `dropTab(layout, tab: PaneTabRef, targetPaneId: string, zone: "left"|"right"|"top"|"bottom"|"center"): Layout` — removes the tab from wherever it is (collapsing as in `closeTab`), then `center` appends it to the target and activates it; an edge splits the target: `left`/`top` → new pane is `a`, `right`/`bottom` → new pane is `b`; `left`/`right` = `row`, `top`/`bottom` = `col`; ratio 0.5; the new pane takes focus. Unknown target → unchanged. Dropping a pane's sole tab on its own pane (any zone) → unchanged.
  - `addEphemeral(layout, fromTabId: string, eph: PaneTabRef, dir: "row"|"col"): Layout` — splits the pane holding `fromTabId`; existing pane is `a`, new pane (containing `eph`) is `b`; new pane takes focus. Unknown `fromTabId` → unchanged.
  - `reconcileLayout(layout, valid: PaneTabRef[]): Layout` — drops refs whose id is not in `valid` (collapsing emptied panes), appends valid non-ephemeral refs not yet present to the focused pane. Never adds ephemerals (only `addEphemeral` does).

- [x] **Step 1: Write failing tests** (all in `unit-tests/layout-logic.test.ts`):
  - closeTab: removes the ref and clamps `activeIndex`; last tab of a non-root pane collapses the split (root becomes the sibling pane, `focusedPaneId` = sibling); last tab of the only pane leaves one empty pane; three-pane nesting still valid after closing the middle pane's only tab; unknown id → same object.
  - dropTab: `center` moves tab and collapses an emptied source; `right`/`bottom` put the new pane in `b`, `left`/`top` in `a`, with the right `dir`; sole tab on its own pane (edge and centre) → `strictEqual` same object; edge drop on a multi-tab pane splits it leaving the rest in the original pane; unknown target → same object.
  - addEphemeral: parent's pane is `a`, ephemeral pane is `b`, focus on the new pane; called from an ephemeral id it splits that ephemeral's pane; unknown `fromTabId` → same object.
  - reconcileLayout: removes absent refs, including an ephemeral whose parent is missing from `valid`; appends new tabs to the focused pane; does not add missing ephemerals; refs from other worktrees are dropped when absent from `valid` (Review Focus); calling it twice returns the same object the second time; ids of all panes and splits stay unique after several operations.
- [x] **Step 2: Run** `node --test unit-tests/layout-logic.test.ts` → new tests FAIL.
- [x] **Step 3: Implement** the functions in `layout-logic.ts` with the signatures above. Share one internal "remove tab and collapse" helper between `closeTab`, `dropTab` and `reconcileLayout`.
- [x] **Step 4: Run** the same command → PASS.
- [x] **Step 5: Commit** `feat: add layout mutations (drop, close, ephemeral, reconcile)`.

---

### Task 3: Single-pane refactor onto the layout (no visible change)

**Files:**
- Create: `src/lib/components/PaneTabBar.svelte`
- Modify: `src/lib/TerminalView.svelte`, `src/lib/center-tab-logic.ts` (move `FileTab` type here and export it), `src/routes/+page.svelte`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `PaneTabBar` props: `{ items: PaneBarItem[]; activeIndex: number; focused: boolean; onSelect(index: number): void; onClose(item: PaneBarItem): void; onNewTerminal(): void; onStartShell(id: string): void; onRestart(id: string): void }`, where `PaneBarItem = {kind:"terminal"; tab: TerminalTab} | {kind:"file"; file: FileTab} | {kind:"ephemeral"; id: string; title: string}` (exported from the component's module script). Persistent terminal and file tabs retain their controls; an ephemeral is not rendered as a tab and has no close button, and `+` appears only when the pane contains a persistent terminal tab.
  - `TerminalView` props become `{ session; isActive: boolean; focused: boolean; rect: Rect | null }`: absolutely positioned at `rect` (px); hidden when `rect` is null or `!isActive`; calls `session.scheduleFit()` when the rect size changes; focuses xterm only when `isActive && focused`.

- [x] **Step 1: Extract `PaneTabBar`** from the markup at `+page.svelte` ~L577–667 and move the `.tab*`, `.new-tab-btn` styles with it. In the page, render exactly one bar for the single root pane. Run `npm run check` → PASS; app looks identical.
- [x] **Step 2: Layout state in the page.** `layouts = $state<Record<string, Layout>>({})` keyed by `projectStore.selectedWorktreePath ?? ""`; `layout` derived from it (created with `createLayout` on first use). An `$effect` (after `isLoaded`) runs `reconcileLayout(layout, validRefs)` where `validRefs` = visible terminal tabs + visible file tabs, assigning only when the returned object differs.
- [x] **Step 3: Replace active-tab mutation sites** (`createTab`, `closeTab`, `selectTab`, `openFileTab`, `openCommitTab`, `closeFileTab`, and the effect at ~L134) with layout calls (`activateTab`, and `closeTab` imported as `closeLayoutTab` because the page already defines `closeTab`). `activeTabId`/`activeFileId` stay as variables updated by an `$effect` from `activeRef(layout)` (terminal → `activeTabId`; file → `activeFileId`, else `""`), so `persistLayoutState`, the sidebar's `activeTerminalId` and snapshot code keep working. After restore, call `activateTab` with the persisted `active_tab_id`. File/diff/commit tabs activate in the pane of their associated persistent terminal.
- [x] **Step 4: Flat rendering.** Replace the `ResizeObserver` on `centerElement` with one on the `.center-content` container storing `centerBounds`; compute `computeRects` + `placeTabs(layout, panes, 38)` (38 = existing header height). Render in `.center-content`: one `PaneTabBar` per pane (absolute at its pane rect), `TerminalView` for every session in `tabs` with its `Placement` (null for tabs outside the layout), and file/diff/commit viewers for each pane's active read-only tab (keyed by id, absolute at the body rect). Remove `.file-overlay` and the old header bar; keep the empty state for an empty single pane.
- [ ] **Step 5: Verify.** `npm run check && npm run build` and `npm run test:unit` PASS. Manual (`npm run tauri dev`): behaviour identical to before — open/close/switch terminals, `+`, restored tabs with ▶ Start, file and commit tabs from the inspector, sidebar highlight, switching worktrees and back, resizing side panels and the window refits the terminal.
  - Note: automated checks passed; manual pass pending, see `2026-11-28-terminal-splits-manual-pass.md`.
- [x] **Step 6: Commit** `refactor: render central area from a pane layout`.

---

### Task 4: Split buttons and ephemeral shells

**Files:**
- Modify: `src/lib/terminal.ts`, `src/lib/components/PaneTabBar.svelte`, `src/routes/+page.svelte`; possibly `src-tauri/src/lib.rs` (Step 6)

**Interfaces:**
- Consumes: `addEphemeral`, `closeTab`, `ephemeralId`, `PaneTabRef`.
- Produces:
  - `TerminalSession` constructor gains a 4th parameter `options?: { snapshots?: boolean }`; `snapshots: false` makes capture a no-op (`isEnabled: () => false`) and skips snapshot restore.
  - `PaneTabBar` gains `onSplit(dir: "row" | "col"): void`; the two buttons show only when the pane's active item is a running terminal or an ephemeral, and are disabled for stopped/restored terminals.
  - Page state: `ephemerals = $state<Map<string, {parentId: string; session: TerminalSession}>>`, a per-parent counter, `splitActive(dir)`, `closeEphemeral(id)`.

- [x] **Step 1: `TerminalSession` option** as specified; ephemerals use a synthetic `TerminalTab` `{id: ephemeralId(parentId, n), title: "shell", cwd: <parent's cwd>, status: "running"}`.
- [x] **Step 2: `splitActive(dir)`** — resolves the active item (a terminal, or an ephemeral → use its `parentId` for cwd and counter), creates the session, registers it, then `layout = addEphemeral(layout, activeItemId, ref, dir)`; the new pane is focused so `TerminalView` gives it keyboard focus.
- [x] **Step 3: Render ephemerals** in the same flat list as terminals; ephemeral items remain available to pane logic and split controls but are not rendered as tabs and have no × close button.
- [x] **Step 4: Lifecycle.** The session's status callback `"stopped"` → `closeEphemeral(id)` (pane closes on `exit`); `closeEphemeral` = `closeTab(layout, id)` + `session.destroy()` + map delete, no snapshot calls. Closing a parent terminal, and the reconcile effect (orphan sweep: ephemerals whose parent is not a valid tab), also destroy ephemerals. If the parent's PTY exits, its ephemerals keep running.
- [ ] **Step 5: Verify.** `npm run check && npm run build`. Manual: split right and below from a running terminal; new shell starts in the same cwd and takes focus; it is absent from the sidebar and all pane tab bars; `exit` closes the pane; closing the parent kills its ephemerals; split buttons disabled on a stopped terminal and hidden on a file tab; ten rapid clicks produce ten distinct panes.
  - Note: automated checks passed; manual pass pending, see `2026-11-28-terminal-splits-manual-pass.md`.
- [x] **Step 6: Quit path.** Inspect `src-tauri/src/lib.rs`/`pty.rs` for how PTYs die when the app quits. If `eph-*` PTYs would survive, add a kill-all-PTYs hook on exit (the only allowed Rust change) with a `cargo test` covering it; otherwise note in the commit that none was needed. Run `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] **Step 7: Commit** `feat: split buttons open ephemeral shells inside a tab`.

---

### Task 5: Dividers and resizing

**Files:**
- Create: `src/lib/components/SplitDividers.svelte`
- Modify: `src/lib/layout-logic.ts`, `unit-tests/layout-logic.test.ts`, `src/routes/+page.svelte`

**Interfaces:**
- Consumes: `DividerRect`, `resizeSplit`.
- Produces: `ratioFromPointer(divider: DividerRect, point: {x: number; y: number}): number` — inverse of `computeRects` (uses `splitBounds`, `DIVIDER`, and the axis of `dir`); `SplitDividers` props `{ dividers: DividerRect[]; onResize(splitId: string, ratio: number): void }`.

- [x] **Step 1: Write failing tests:** `ratioFromPointer at the divider centre returns the split ratio` (round-trip: for ratio 0.3 and 0.5, take the divider centre from `computeRects`, expect `|result - ratio| < 0.01`, for `row` and `col`); pointer beyond the bounds returns a value that `resizeSplit` clamps.
- [x] **Step 2: Run** `node --test unit-tests/layout-logic.test.ts` → FAIL. **Step 3: Implement** `ratioFromPointer`. **Step 4: Run** → PASS.
- [x] **Step 5: `SplitDividers.svelte`** — one absolutely positioned element per divider (above terminals), cursor `col-resize` for `row` and `row-resize` for `col`, resize via window `pointermove`/`pointerup` listeners and the existing `body.resizing` class (same pattern as `startResize` in the page); the page wires `onResize` to `resizeSplit`.
- [ ] **Step 6: Verify** `npm run check && npm run build`, `npm run test:unit`. Manual: drag dividers in nested splits; terminals refit once settled (debounced); scrollback intact; shrinking the window never breaks panes.
  - Note: automated checks passed; manual pass pending, see `2026-11-28-terminal-splits-manual-pass.md`.
- [x] **Step 7: Commit** `feat: resizable dividers between panes`.

---

### Task 6: Drag tabs to split

**Files:**
- Modify: `src/lib/layout-logic.ts`, `unit-tests/layout-logic.test.ts`, `src/lib/components/PaneTabBar.svelte`, `src/routes/+page.svelte`

**Interfaces:**
- Consumes: `dropTab`, `computeRects`.
- Produces: `hitTestDropZone(rect: Rect, p: {x: number; y: number}): DropZone` — a point within 25% of a side of the rect (strictly `< 0.25` of the dimension) is that edge; the nearest edge wins in corners; otherwise `"center"`. `PaneTabBar` gains `onTabPointerDown(item: PaneBarItem, e: PointerEvent): void` (not fired from buttons; ephemeral tabs are not draggable).

- [x] **Step 1: Write failing tests** for `hitTestDropZone` on `{0,0,1000,600}`: `(500,300)` → `center`; `(10,300)` → `left`; `(990,300)` → `right`; `(500,10)` → `top`; `(500,590)` → `bottom`; `(5,5)` → `left` (nearest edge by normalised distance); `(250,300)` → `center` (boundary is exclusive).
- [x] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [x] **Step 5: Drag controller in the page** (pointer events only): drag starts after a 5 px move from `onTabPointerDown` (a plain click still selects); while dragging show a floating label and a highlight over the hovered pane (full pane rect for the zone, using `hitTestDropZone` against the pane rect relative to `.center-content`); `Escape` or releasing outside the centre cancels; release calls `dropTab(layout, ref, paneId, zone)`.
- [ ] **Step 6: Verify** `npm run check && npm run build`, `npm run test:unit`. Manual: run `seq 1 500` in a terminal, drag it to each edge and the centre of another pane, then back — scrollback and the running process survive (no remount); a read-only tab can be dragged too; dragging the only tab of the only pane does nothing; sidebar click on a terminal in a non-focused pane focuses that pane; opening a file/diff activates it in the pane of its associated persistent terminal, including when an ephemeral shell has focus.
  - Note: automated checks passed; manual pass pending, see `2026-11-28-terminal-splits-manual-pass.md`.
- [x] **Step 7: Commit** `feat: drag tabs to split the central area`.

---

### Task 7: Docs and final verification

**Files:**
- Modify: `README.md` (Changelog `### 2026-11-28` entry: terminal splits via drag and buttons, per-worktree layouts, ephemeral shells), `AGENTS.md` (status bullet; mention layout is not persisted), this plan (tick the boxes)

- [x] **Step 1:** Update README Changelog and `AGENTS.md` status as above.
- [x] **Step 2:** Run `npm run check && npm run build`, `npm run test:unit`, `cargo test --manifest-path src-tauri/Cargo.toml` → all PASS.
- [ ] **Step 3:** Full manual pass (`npm run tauri dev`): the Review Focus list end to end, plus switching worktrees with different layouts, and quitting with ephemerals open leaves no stray shell processes (`ps`).
  - Note: automated checks passed; manual pass pending, see `2026-11-28-terminal-splits-manual-pass.md`.
- [x] **Step 4: Commit** `docs: changelog and status for terminal splits`.

---

## Self-review notes

- Spec coverage: model/reconcile (T1–2), per-pane tab bars, flat render, focus/active mapping, read-only tabs (T3), ephemerals, buttons, lifecycle, quit path (T4), dividers (T5), pointer-event drag (T6), docs (T7). Layout persistence and sidebar drag are non-goals.
- Clarification of the spec: read-only viewers stay unmounted unless they are some pane's active tab (as today); only the flat, keyed placement is new, so layout changes do not remount them.

## Follow-up: Ephemeral pane chrome and primary-terminal tabs

**Goal:** Keep ephemeral shells out of pane tab bars, close them directly on `exit`, and ensure file/diff tabs open alongside their associated persistent terminal; active tab styling stays neutral across themes.

- [x] Add `activateTabInPane` and route file/worktree-diff/commit-diff activation to the associated persistent terminal pane.
- [x] Remove ephemeral tab and close-button rendering; show `+` only for panes containing persistent terminal tabs; use neutral active-tab colors.
- [x] Add layout tests for retaining an ephemeral pane, collapsing an empty source pane, activation, and no-op cases; focused suite passes (48 tests).
- [x] Verify with `npm run check`, `npm run test:unit`, and `npm run build`.
- [ ] Complete the added manual GUI acceptance checklist.
- [x] Record the behavior in the design spec, project status, and README changelog.
