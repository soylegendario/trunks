# Terminal splits: manual UI pass checklist

Run with `npm run tauri dev`. Not yet performed (agents cannot run the Tauri GUI).

## Review Focus

- [ ] Switch worktree and back: each worktree restores its own layout; with no worktree selected all tabs live in one layout; tabs of another worktree never appear.
- [ ] Drop a pane's only tab on its own edge or centre, and drag the sole tab of the sole pane: no change, no crash.
- [ ] Close the last tab of a nested pane: the split collapses and focus moves to the sibling.
- [ ] Close a parent terminal: its ephemeral shells disappear and their processes die.
- [ ] Shrink the window and use extreme divider ratios: no pane gets negative or broken size.
- [ ] Click split buttons rapidly (10x): ten distinct panes. Type `exit` right after creating one: the pane closes, no PTY is left behind.

## Task 3: single pane (no visible change)

- [ ] Open, close and switch terminals; `+` button; restored tabs show Start; file and commit tabs from the inspector; sidebar highlight; switch worktrees and back; resizing side panels or the window refits the terminal.
- [ ] Behaviour changes to confirm are acceptable: tabs show in insertion order (terminals and file tabs interleaved); closing the active terminal selects its neighbour in the pane.

## Task 4: split buttons and ephemeral shells

- [ ] Split right and below from a running terminal: the new shell starts in the same cwd and takes keyboard focus.
- [ ] The ephemeral is absent from the sidebar and every pane tab bar, including after switching worktrees; it has no `×` close button.
- [ ] `exit` closes the shell pane immediately; the `+` action is absent from an ephemeral-only pane and available beside its persistent terminal.
- [ ] Closing the parent terminal kills its ephemerals.
- [ ] Split buttons are disabled on a stopped terminal and hidden on a file tab.

## Task 5: dividers

- [ ] Drag dividers in nested splits; terminals refit once settled; scrollback intact.

## Task 6: drag tabs to split

- [ ] Run `seq 1 500` in a terminal, drag it to each edge and the centre of another pane, then back: scrollback and the running process survive (no remount).
- [ ] A read-only tab can be dragged too; Esc cancels a drag; a plain click still selects.
- [ ] While dragging, the drop highlight and floating label are visible above xterm panes.
- [ ] The highlight is also visible above the 4 px dividers, and releasing over a divider gap simply cancels the drop.
- [ ] Dragging the only tab of the only pane does nothing.
- [ ] Sidebar click on a terminal in a non-focused pane focuses that pane; opening a file or diff while an ephemeral is focused activates the viewer in its associated persistent terminal's pane.
- [ ] Dropping a tab on another pane's tab bar joins that pane (no top split).
- [ ] `+` appears only in panes with persistent terminal tabs; it opens the new terminal in that pane.
- [ ] With no worktree selected and ephemerals open in other worktrees, no stray "shell" tabs appear.
- [ ] Rapid split then immediate `exit` (or closing the parent) leaves no orphan shell (`ps`).

## Task 7: quit

- [ ] Quit the app with ephemerals open, then run `ps`: no stray shell processes remain.

## Follow-up acceptance (2026-12-03)

- [ ] An ephemeral shell has no tab title, tab close control, or `+` control in its pane; `exit` closes it directly.
- [ ] File, worktree diff, and commit diff tabs open in the pane of their associated persistent terminal even when an ephemeral shell has focus.
- [ ] Active tab text remains neutral while its top indicator uses each selectable theme accent; active tabs in unfocused panes remain muted.
