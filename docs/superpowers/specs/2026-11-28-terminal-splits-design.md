# Terminal splits — design

Date: 2026-11-28 · Status: implementation follow-up requested 2026-12-03; manual GUI acceptance pending

## Intent and why

Two real needs, both from the author's daily use:

1. **Watch two running processes at once** without alternating between tabs. Done by dragging a tab to an edge of the central area (VS Code / Zed style) to split the view.
2. **Quick throwaway shell without losing focus** on the current terminal. Done by two buttons on the active terminal (split horizontal / split vertical) that open a short-lived shell *inside the same tab*.

Both are the same feature underneath: a **layout tree** for the central area. Buttons and drag are two ways to mutate it.

## Goals

- Split the central area horizontally and vertically, nested to any depth.
- Drag any central tab (terminal, file, diff, commit) onto an edge of a pane to split, or onto the middle of a pane to join it as that pane's tab.
- Split buttons on the active terminal create an ephemeral shell in the same tab.
- File, diff, and commit tabs activate in the pane of their associated persistent terminal, even when an ephemeral shell has focus.
- Resizable dividers between panes.
- Active tab highlighting uses neutral colors rather than the selected theme accent.
- Existing terminals keep running while moved: no remount, no PTY restart, no scrollback loss.

## Non-goals

- Mixing worktrees or projects in one layout. A layout belongs to exactly one worktree.
- Persisting layouts across app restarts (first version; see Left to the builder).
- Ephemeral split shells appearing in the sidebar, a pane tab bar, or the `tabs` SQLite table, getting a close button, or receiving snapshots.
- Any new Rust command, SQLite change or dependency.

## Anti-goals (a failure even if it works)

- xterm remounting or losing scrollback when a pane is moved or resized.
- Orphan PTY processes after closing a tab, a pane, a worktree or the app.
- Breaking the "terminal tab = durable identity, PTY = ephemeral process" principle in `AGENTS.md`.

## Constraints

- Native cross-platform, including Windows. The HTML5 drag-and-drop API is unreliable inside the Tauri webview on Windows, so drag uses **pointer events**.
- `AGENTS.md` principles: tab identity vs PTY, no phantom processes, Git remains the source of truth.
- Today `+page.svelte` renders one `TerminalView` per tab, hidden with `display:none` when inactive, and only shows tabs of the selected worktree (`visibleTabs`). Read-only tabs (`fileTabs`) render as pane tabs alongside their associated persistent terminal.
- `pty_create` already takes an arbitrary string id, so ephemeral PTYs need no backend change.

## Approaches considered

1. **Nested recursive components.** Idiomatic Svelte; but dragging a tab changes its parent in the DOM, so `TerminalSession.mount` re-runs. Risk of flicker and scrollback loss.
2. **Layout tree as pure data + flat, absolutely-positioned terminals (chosen).** The tree is pure data. Each leaf's rectangle is computed from it, and each `TerminalView` is positioned in its rectangle. DOM nodes never move, so xterm is never reparented. Cost: custom dividers and a `fit()` per pane.
3. **Third-party panel library (dockview, golden-layout…).** Rejected: poor Svelte 5 support, new dependency needing license review, same reparenting problem.

Chosen by the author: option 2.

## Design

### Model (pure logic, `src/lib/layout-logic.ts`, unit-tested)

- `LayoutNode = Split { dir: "row" | "col", ratio, a, b } | Pane { tabs: PaneTab[], activeIndex }`.
- `PaneTab` is a reference to a central tab (terminal tab id or read-only tab id). Ephemeral split shells are not `PaneTab`s; they live in a separate per-tab list (below).
- One layout per worktree path, kept in memory. A worktree with no layout behaves exactly as today (single pane).
- Pure functions: `splitPane`, `movePaneTab(dropTarget)`, `closePaneTab` (collapses empty panes and single-child splits), `computeRects(tree, bounds)`, `resizeSplit`, with minimum pane size enforced.
- Invariants: every visible tab of the worktree appears in exactly one pane; closing/removing a tab removes it from the tree.

### Ephemeral split shells

- Created by the split buttons on the active terminal; the new shell inherits that terminal's cwd and **takes keyboard focus immediately** (decided by the author: the shell is for a quick command, and the original terminal stays visible beside it).
- Belongs to its parent tab: stored as `ephemerals: { id, session }[]` keyed by parent tab id; PTY id `eph-<parentId>-<n>`.
- Not in `tabs`, not in the sidebar, no snapshots, not persisted.
- `exit` in the shell closes its pane immediately; it has no pane-tab title or manual close button. The `+` action appears only in panes containing a persistent terminal tab. Closing the parent tab (or its worktree/project) destroys its ephemerals. Closing the app kills them like any other PTY.
- Rendered as extra leaves in the parent's pane group, split from the parent in the requested direction.

### Rendering

- A single flat list renders every `TerminalView` (tabs + ephemerals) in a container, each with `position:absolute` at its computed rectangle; hidden when not the active tab of its pane.
- Dividers are separate elements over the container, driven by pointer events (same pattern as the existing side-panel resizers).
- `fit()` runs per pane through a `ResizeObserver` on the container, debounced like the current one.

### Drag

- Pointer-event based. Dragging a tab shows a drop overlay on the hovered pane: four edge zones (split) and a center zone (join as tab). Dropping calls `movePaneTab`.
- Dragging a tab out to the central tab bar with no layout restores the single-pane behaviour.

### Interaction with existing code

- Sidebar still lists only real tabs; clicking a terminal focuses its pane and activates its tab.
- Read-only file/diff/commit tabs are pane tabs in the pane of their associated persistent terminal, not whichever ephemeral pane happens to be focused.
- `visibleTabs` / worktree filtering is kept: switching worktree swaps the layout.
- Active tab text stays neutral while its top indicator uses the selected accent theme; active tabs in unfocused panes remain muted.

## Calls made while writing this design (not yet confirmed by the author)

Marked as the designer's calls so the author can check them.

- **Ephemerals in the tree.** An ephemeral shell is a `PaneTab` of kind `ephemeral { parentId }` placed in its own new `Pane` by the split. It has no tab-bar rendering, drag handle, or close button in v1. If the parent tab is moved to another pane, its ephemerals stay where they are. They are always visible (they are not hidden when the parent is not the active tab of its pane). They die when the parent closes or on `exit`.
- **Per-pane tab bars.** Each pane has its own tab bar (VS Code style). The current central tab bar becomes the bar of the root pane. Drag handles are the pane tab headers only; dragging from the sidebar is out of scope. Ephemerals do not render as tab headers, and `+` appears only in panes with persistent terminal tabs. "Restore single pane" simply means that when the last split collapses, the layout is a single `Pane`.
- **Focus and active state.** One pane is the focused pane. `activeTabId` is the active tab of the focused pane, or the persistent parent when an ephemeral is active. A newly opened file/diff/commit tab activates in the pane holding that associated persistent terminal, not an ephemeral-only pane. A sidebar click on a terminal focuses the pane that holds it and activates the tab.
- **Reconciliation.** `reconcileLayout(tree, visibleTabIds)` (pure, tested) runs whenever tabs are created, closed or restored. It appends missing tabs to the focused pane and removes tabs that no longer exist, preserving the "every visible tab is in exactly one pane" invariant.
- **Read-only tabs.** File/diff/commit viewers are also rendered in the flat absolutely-positioned list, so no tab type is ever reparented and viewer scroll state is preserved.
- **Split buttons.** Shown only on running terminal tabs; disabled on stopped/restored ones (no PTY, no cwd to inherit) and not shown on read-only tabs. The existing pane is side `a`; the new shell is side `b` (right or below). Pressing the buttons on an ephemeral creates another ephemeral of the same parent (flat, never nested), inheriting the parent's cwd.
- **Ephemeral lifecycle.** If the parent's own PTY exits, its ephemerals keep running until they exit or the parent tab closes. Ephemerals are excluded from snapshots. Ids are `eph-<parentId>-<monotonic counter>`, and since they are never restored there is no collision after restart. The builder must verify that the existing quit/cleanup path kills `eph-*` PTYs and add the hook if it does not.

## Left to the builder
- Exact component split and file names; visual style of dividers and drop overlay (follow the existing Catppuccin-based CSS and theme variables).
- Minimum pane size, default ratio, keyboard shortcuts for the split buttons.
- Whether stopped/restored terminals shown in a pane keep their Start/Restart controls inside the pane.
- Layout persistence is out of scope; if added later it needs a schema change.
- Docs per `AGENTS.md`: plan under `docs/superpowers/plans/`, README changelog entry, status update.
- Verification: `npm run check && npm run build && npm run test:unit` (layout logic is pure and testable); manual UI pass for drag and resize.
