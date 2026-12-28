<script lang="ts">
  import { onMount, onDestroy, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { TerminalSession, type TerminalTab, type SystemInfo } from "#lib/terminal.ts";
  import {
    getWorkspaceState,
    saveLayout,
    saveTabs,
    deleteTab,
    type TerminalTabItem,
  } from "#lib/storage.ts";
  import { projectStore } from "#lib/projects.svelte.ts";
  import { findTabForWorktree, tabIdsForRemovedPaths, tabsForWorktree } from "#lib/project-logic.ts";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import {
    getSnapshotsEnabled,
    isSnapshotsEnabledLocal,
    snapshotDeleteMany,
    snapshotReconcile,
  } from "#lib/snapshots.ts";
  import { themeStore } from "#lib/theme.svelte.ts";
  import {
    addReviewComment as appendReviewComment,
    clearReviewComments,
    createReviewSession,
    ensureReviewSession,
    removeReviewComment as deleteReviewComment,
    type ReviewCommentSide,
    type ReviewSessions,
    updateReviewComment as editReviewComment,
  } from "#lib/review-comments-logic.ts";
  import {
    hasDirtyFileDrafts,
    isFileDraftDirty,
    removeFileDraft,
    setFileDraft,
    type FileDraft,
    type FileDraftsByTab,
  } from "#lib/file-draft-logic.ts";
  import {
    updateFileScrollPosition as rememberFileScrollPosition,
    type FileScrollArea,
    type FileScrollOffset,
    type FileScrollPositions,
  } from "#lib/file-view-logic.ts";
  import TerminalView from "#lib/TerminalView.svelte";
  import WorktreeList from "#lib/components/WorktreeList.svelte";
  import InspectorPanel from "#lib/components/InspectorPanel.svelte";
  import FileViewer from "#lib/components/FileViewer.svelte";
  import CommitDiffViewer from "#lib/components/CommitDiffViewer.svelte";
  import SplitDividers from "#lib/components/SplitDividers.svelte";
  import PaneTabBar, { paneBarItemId, type PaneBarItem } from "#lib/components/PaneTabBar.svelte";
  import { commitTabId, commitTabTitle, fileTabId, findOpenDiffTab, type FileTab } from "#lib/center-tab-logic.ts";
  import {
    activateTab,
    activateTabInPane,
    activeRef,
    addEphemeral,
    closeTab as closeLayoutTab,
    computeRects,
    createLayout,
    dropTab,
    ephemeralId,
    findPane,
    focusPane,
    paneDropZone,
    panesOf,
    placeTabs,
    resizeSplit,
    reconcileLayout,
    type DropZone,
    type Layout,
    type PaneTabRef,
    type Rect,
  } from "#lib/layout-logic.ts";

  if (typeof window !== "undefined") {
    themeStore.init();
  }

  // File/diff tabs and drafts remain in memory; drafts are keyed by stable file-tab identity.
  let fileTabs = $state<FileTab[]>([]);
  let fileDrafts = $state<FileDraftsByTab>({});
  let fileScrollPositions = $state<Record<string, FileScrollPositions>>({});
  let reviewSessions = $state<ReviewSessions>({});
  let activeFileId = $state("");
  let visibleFileTabs = $derived(
    fileTabs.filter((f) => f.worktreePath === projectStore.selectedWorktreePath)
  );
  let activeFile = $derived(visibleFileTabs.find((f) => f.id === activeFileId) ?? null);

  $effect(() => {
    const worktreePath = projectStore.selectedWorktreePath;
    if (worktreePath && !reviewSessions[worktreePath]) {
      reviewSessions = ensureReviewSession(reviewSessions, worktreePath);
    }
  });

  function addFileReviewComment(
    worktreePath: string,
    file: string,
    line: number,
    side: ReviewCommentSide,
    comment: string
  ) {
    const session = reviewSessions[worktreePath] ?? createReviewSession(worktreePath);
    reviewSessions = {
      ...reviewSessions,
      [worktreePath]: appendReviewComment(session, {
        id: crypto.randomUUID(),
        file,
        line,
        side,
        comment,
      }),
    };
  }

  function removeFileReviewComment(worktreePath: string, commentId: string) {
    const session = reviewSessions[worktreePath];
    if (!session) return;
    reviewSessions = {
      ...reviewSessions,
      [worktreePath]: deleteReviewComment(session, commentId),
    };
  }

  function updateFileReviewComment(worktreePath: string, commentId: string, comment: string) {
    const session = reviewSessions[worktreePath];
    if (!session) return;
    reviewSessions = {
      ...reviewSessions,
      [worktreePath]: editReviewComment(session, commentId, comment),
    };
  }

  function clearFileReviewComments(worktreePath: string) {
    const session = reviewSessions[worktreePath];
    if (!session || session.comments.length === 0) return;
    reviewSessions = {
      ...reviewSessions,
      [worktreePath]: clearReviewComments(session),
    };
  }

  function updateFileDraft(id: string, draft: FileDraft | null) {
    fileDrafts = draft ? setFileDraft(fileDrafts, id, draft) : removeFileDraft(fileDrafts, id);
  }

  function updateFileScroll(id: string, area: FileScrollArea, offset: FileScrollOffset) {
    const current = fileScrollPositions[id] ?? {};
    const next = rememberFileScrollPosition(current, area, offset);
    if (next !== current) fileScrollPositions = { ...fileScrollPositions, [id]: next };
  }

  function clearFileScroll(id: string) {
    if (!(id in fileScrollPositions)) return;
    const next = { ...fileScrollPositions };
    delete next[id];
    fileScrollPositions = next;
  }

  function openFileTab(path: string, mode: "file" | "diff", cached: boolean) {
    const wt = projectStore.selectedWorktreePath;
    if (!wt) return;
    const reusableDiff = mode === "diff" ? findOpenDiffTab(fileTabs, wt) : undefined;
    if (reusableDiff) {
      clearFileScroll(reusableDiff.id);
      fileTabs = fileTabs.map((file) =>
        file.id === reusableDiff.id ? { id: reusableDiff.id, worktreePath: wt, path, mode, cached } : file
      );
      activateFileTab(reusableDiff.id);
      return;
    }
    const id = fileTabId(wt, mode, cached, path);
    if (!fileTabs.some((f) => f.id === id)) {
      fileTabs = [...fileTabs, { id, worktreePath: wt, path, mode, cached }];
    }
    activateFileTab(id);
  }

  function openCommitTab(oid: string, shortHash: string, subject: string) {
    const wt = projectStore.selectedWorktreePath;
    if (!wt) return;
    const reusableDiff = findOpenDiffTab(fileTabs, wt);
    if (reusableDiff) {
      clearFileScroll(reusableDiff.id);
      const title = commitTabTitle(shortHash, subject);
      fileTabs = fileTabs.map((file) =>
        file.id === reusableDiff.id
          ? { id: reusableDiff.id, worktreePath: wt, path: title, mode: "commit", cached: false, oid, title }
          : file
      );
      activateFileTab(reusableDiff.id);
      return;
    }
    const id = commitTabId(wt, oid);
    if (!fileTabs.some((f) => f.id === id)) {
      const title = commitTabTitle(shortHash, subject);
      fileTabs = [...fileTabs, { id, worktreePath: wt, path: title, mode: "commit", cached: false, oid, title }];
    }
    activateFileTab(id);
  }

  function closeFileTab(id: string) {
    const draft = fileDrafts[id];
    const file = fileTabs.find((item) => item.id === id);
    if (draft && isFileDraftDirty(draft)) {
      const path = file?.path ?? "this file";
      if (!window.confirm(`Descartar los cambios sin guardar de ${path}?`)) return;
    }

    // Decided on the pane that holds the tab, not on the focused-pane mirror: closing a tab in an
    // unfocused pane must never activate or focus a tab in another pane.
    const holder = findPane(layout, id);
    const wasFocusedActive =
      !!holder && holder.id === layout.focusedPaneId && holder.tabs[holder.activeIndex]?.id === id;
    fileTabs = fileTabs.filter((f) => f.id !== id);
    updateFileDraft(id, null);
    clearFileScroll(id);
    let next = closeLayoutTab(layout, id);
    // As before: closing the focused read-only tab returns to the terminal underneath it, but only
    // when that terminal sits in the same pane.
    if (wasFocusedActive && activeTabId && findPane(next, activeTabId)?.id === holder.id) {
      next = activateTab(next, activeTabId);
    }
    commitLayout(next);
  }

  let showLeft = $state(true);
  let showRight = $state(true);
  const MIN_SIDE = 200;
  const MAX_SIDE = 700;
  function loadWidth(key: string, fallback: number) {
    try {
      const v = Number(localStorage.getItem(key));
      return v >= MIN_SIDE && v <= MAX_SIDE ? v : fallback;
    } catch {
      return fallback;
    }
  }
  let leftWidth = $state(loadWidth("trunks.leftWidth", 300));
  let rightWidth = $state(loadWidth("trunks.rightWidth", 320));

  function startResize(side: "left" | "right", e: PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = side === "left" ? leftWidth : rightWidth;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const w = Math.min(MAX_SIDE, Math.max(MIN_SIDE, startW + (side === "left" ? dx : -dx)));
      if (side === "left") leftWidth = w;
      else rightWidth = w;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.classList.remove("resizing");
      try {
        localStorage.setItem("trunks.leftWidth", String(leftWidth));
        localStorage.setItem("trunks.rightWidth", String(rightWidth));
      } catch {}
    };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  let centerContentEl = $state<HTMLElement | null>(null);
  let centerBounds = $state.raw<Rect>({ x: 0, y: 0, w: 0, h: 0 });

  function setCenterSize(w: number, h: number) {
    if (w !== centerBounds.w || h !== centerBounds.h) centerBounds = { x: 0, y: 0, w, h };
  }

  let systemInfo = $state<SystemInfo | null>(null);
  let tabs = $state<TerminalTab[]>([]);
  let activeTabId = $state<string>("");
  let sessions = $state<Map<string, TerminalSession>>(new Map());
  // Ephemeral split shells, keyed by their PTY id. Deliberately apart from `tabs`/`sessions`: never
  // persisted, never in the sidebar, never snapshotted or flushed. The Map is replaced (not mutated)
  // on every change so the rendering reacts.
  let ephemerals = $state<Map<string, { parentId: string; session: TerminalSession }>>(new Map());
  /** Last ephemeral number per parent tab; only grows, so an id is never reused. */
  const ephemeralCounters = new Map<string, number>();
  let dbStatus = $state<string>("Connecting to SQLite...");
  let isLoaded = $state(false);

  // Only the tabs of the selected worktree are shown; with no selection, all of them.
  let visibleTabs = $derived(
    projectStore.selectedWorktreePath
      ? tabsForWorktree(tabs, projectStore.selectedWorktreePath)
      : tabs
  );

  /** Height of a pane's tab bar (the former central header). */
  const BAR_HEIGHT = 38;

  // One pane layout per worktree path ("" with no selection), in memory only. `$state.raw` keeps
  // object identity, so the layout functions' "same object when unchanged" contract holds.
  let layouts = $state.raw<Record<string, Layout>>({});
  let layoutKey = $derived(projectStore.selectedWorktreePath ?? "");
  let validRefs = $derived<PaneTabRef[]>([
    ...visibleTabs.map((t): PaneTabRef => ({ kind: "terminal", id: t.id })),
    ...visibleFileTabs.map((f): PaneTabRef => ({ kind: "file", id: f.id })),
    // Live ephemerals stay valid; reconcileLayout still drops one whose parent is not visible here
    // and never adds them to a layout.
    ...[...ephemerals].map(([id, e]): PaneTabRef => ({ kind: "ephemeral", id, parentId: e.parentId })),
  ]);
  // Ephemerals never seed a fresh layout: they only enter one through a split (addEphemeral).
  let layout = $derived(
    layouts[layoutKey] ?? createLayout(validRefs.filter((r) => r.kind !== "ephemeral"))
  );

  /** Stores `next` as the current worktree's layout; no write when nothing changed (no effect loops). */
  function commitLayout(next: Layout) {
    if (layouts[layoutKey] !== next) layouts = { ...layouts, [layoutKey]: next };
  }

  /** Activates a tab that may have been created in this same tick (before the reconcile effect ran). */
  function activate(id: string) {
    commitLayout(activateTab(reconcileLayout(layout, validRefs), id));
  }

  function activateFileTab(id: string) {
    const active = activeRef(layout);
    const terminalId = active?.kind === "terminal"
      ? active.id
      : active?.kind === "ephemeral"
        ? active.parentId
        : activeTabId;
    const primaryId = visibleTabs.some((tab) => tab.id === terminalId) ? terminalId : "";
    const reconciled = reconcileLayout(layout, validRefs);
    const primaryPane = primaryId ? findPane(reconciled, primaryId) : null;
    commitLayout(
      primaryPane
        ? activateTabInPane(reconciled, id, primaryPane.id)
        : activateTab(reconciled, id)
    );
  }

  $effect(() => {
    if (!isLoaded) return;
    commitLayout(reconcileLayout(layout, validRefs));
  });

  // activeTabId / activeFileId mirror the focused pane's active tab. With a read-only tab active,
  // activeTabId keeps the terminal underneath it (as before), so persistence and the sidebar work.
  // With an ephemeral shell active it is the shell's parent tab (the shell belongs to it).
  $effect(() => {
    const ref = activeRef(layout);
    if (ref?.kind === "file") {
      activeFileId = ref.id;
      const current = untrack(() => activeTabId);
      if (!visibleTabs.some((t) => t.id === current)) activeTabId = visibleTabs.at(-1)?.id ?? "";
    } else {
      activeFileId = "";
      activeTabId = ref?.kind === "terminal" ? ref.id : ref?.kind === "ephemeral" ? ref.parentId : "";
    }
  });

  // Orphan sweep, the single cleanup path for ephemerals whose parent tab no longer exists (closed
  // tab, or any future path that removes tabs). Checked against all tabs, not the visible ones, so
  // switching worktree never kills a shell. closeEphemeral replaces the Map, so this re-runs once
  // and finds nothing more.
  $effect(() => {
    const live = new Set(tabs.map((t) => t.id));
    const orphans = [...ephemerals].filter(([, e]) => !live.has(e.parentId)).map(([id]) => id);
    if (orphans.length > 0) untrack(() => orphans.forEach(closeEphemeral));
  });

  $effect(() => {
    void activeTabId;
    untrack(() => void persistLayoutState());
  });

  type PaneView = {
    paneId: string;
    rect: Rect;
    focused: boolean;
    items: PaneBarItem[];
    activeIndex: number;
    viewer: { file: FileTab; rect: Rect } | null;
  };

  let computed = $derived(computeRects(layout, centerBounds));
  let paneRects = $derived(computed.panes);
  let placements = $derived(placeTabs(layout, paneRects, BAR_HEIGHT));

  function barItemFor(ref: PaneTabRef): PaneBarItem | null {
    if (ref.kind === "terminal") {
      const tab = tabs.find((t) => t.id === ref.id);
      return tab ? { kind: "terminal", tab } : null;
    }
    if (ref.kind === "file") {
      const file = fileTabs.find((f) => f.id === ref.id);
      return file ? { kind: "file", file } : null;
    }
    return ephemerals.has(ref.id) ? { kind: "ephemeral", id: ref.id, title: "shell" } : null;
  }

  let paneViews = $derived.by((): PaneView[] => {
    const byId = new Map(panesOf(layout.root).map((p) => [p.id, p]));
    return paneRects.flatMap(({ paneId, rect }) => {
      const pane = byId.get(paneId);
      if (!pane) return [];
      const items: PaneBarItem[] = [];
      let activeIndex = -1;
      pane.tabs.forEach((ref, i) => {
        const item = barItemFor(ref);
        if (!item) return;
        if (i === pane.activeIndex) activeIndex = items.length;
        items.push(item);
      });
      const active = activeIndex >= 0 ? items[activeIndex] : null;
      const body = active ? placements.get(paneBarItemId(active))?.rect : undefined;
      const viewer = active?.kind === "file" && body ? { file: active.file, rect: body } : null;
      return [{ paneId, rect, focused: paneId === layout.focusedPaneId, items, activeIndex, viewer }];
    });
  });
  // Read-only viewers mount only while they are a pane's active tab; keyed by tab id so a layout
  // change moves them without remounting.
  let viewers = $derived(paneViews.flatMap((v) => (v.viewer ? [v.viewer] : [])));
  let ephemeralList = $derived([...ephemerals]);

  // M1 Acceptance Checklist State
  let checklist = $state({
    ac1: false, // AC-M1-01: Local Git project registration
    ac2: false, // AC-M1-02: Worktree discovery & branch parsing
    ac3: false, // AC-M1-03: Worktree creation (git worktree add)
    ac4: false, // AC-M1-04: Terminal tab spawning in worktree PWD
    ac5: false, // AC-M1-05: External CLI synchronization & refresh
    ac6: false, // AC-M1-06: Guarded worktree removal & force flag
  });

  async function persistLayoutState() {
    if (!isLoaded) return;
    try {
      await saveLayout({
        show_left: showLeft,
        show_right: showRight,
        active_tab_id: activeTabId || null,
        selected_project_name: projectStore.selectedProjectId,
        selected_worktree_name: projectStore.selectedWorktreePath,
      });
    } catch (err) {
      console.error("Failed to save layout:", err);
    }
  }

  async function persistTabsState() {
    if (!isLoaded) return;
    try {
      const tabItems: TerminalTabItem[] = tabs.map((t, idx) => ({
        id: t.id,
        title: t.title,
        cwd: t.cwd,
        project_name: t.projectName || null,
        worktree_name: t.worktreeName || null,
        tab_order: idx,
        is_stale: t.isStale,
        stale_reason: t.staleReason || null,
      }));
      await saveTabs(tabItems);
    } catch (err) {
      console.error("Failed to save tabs:", err);
    }
  }

  function toggleLeft() {
    showLeft = !showLeft;
    persistLayoutState();
  }

  function toggleRight() {
    showRight = !showRight;
    persistLayoutState();
  }

  async function createTab(
    cwd?: string,
    title?: string,
    worktreeName?: string,
    projectName?: string
  ) {
    const id = "tab-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7);
    const tabTitle = title || `Terminal ${tabs.length + 1}`;
    const tabCwd = cwd || systemInfo?.home_dir || "";

    const newTab: TerminalTab = {
      id,
      title: tabTitle,
      cwd: tabCwd,
      projectName: projectName || "Trunks Workspace",
      worktreeName: worktreeName || "default",
      status: "running",
      isRestored: false,
    };

    const session = new TerminalSession(newTab, (newStatus) => {
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx !== -1) {
        tabs[idx].status = newStatus;
        if (newStatus === "stopped") tabs[idx].title = tabTitle;
      }
      if (newStatus === "stopped") void persistTabsState();
    }, (dynamicTitle) => {
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx !== -1) {
        tabs[idx].title = dynamicTitle;
        void persistTabsState();
      }
    });

    sessions.set(id, session);
    tabs = [...tabs, newTab];
    activate(id);

    await persistTabsState();
    await persistLayoutState();
  }

  function selectedWorktreeContext() {
    const path = projectStore.selectedWorktreePath;
    if (!path) return null;
    const project = projectStore.projects.find((p) => p.id === projectStore.selectedProjectId);
    const wt = project?.worktrees.find((w) => w.path === path);
    const name = wt?.branch || path.split(/[\\/]/).pop() || "worktree";
    return { path, name, projectName: project?.name || "Trunks Workspace" };
  }

  /** Opens an additional terminal in the selected worktree (or home when none is selected). */
  async function newTerminalInSelection() {
    const ctx = selectedWorktreeContext();
    if (!ctx) {
      await createTab();
      return;
    }
    const n = tabs.length;
    const title = `Terminal ${n + 1}`;
    await createTab(ctx.path, title, ctx.name, ctx.projectName);
  }

  /** Selects the worktree and focuses its terminal, creating the first one if it has none. */
  async function openOrFocusWorktreeTab(
    cwd: string,
    title: string,
    worktreeName: string,
    projectName: string
  ) {
    const project = projectStore.projects.find((p) => p.name === projectName);
    if (project) projectStore.selectedProjectId = project.id;
    projectStore.selectedWorktreePath = cwd;

    const existing = findTabForWorktree(tabs, cwd);
    if (existing) {
      selectTab(existing.id);
      return;
    }
    const terminalNumber = tabs.length + 1;
    await createTab(cwd, `Terminal ${terminalNumber}`, worktreeName, projectName);
  }

  /** Sidebar terminal row: selects its project and worktree, then activates the tab. */
  function selectTerminalFromSidebar(projectId: string, worktreePath: string, tabId: string) {
    projectStore.selectedProjectId = projectId;
    projectStore.selectedWorktreePath = worktreePath;
    selectTab(tabId);
  }

  async function closeTab(id: string) {
    const session = sessions.get(id);
    if (session) {
      await session.destroy();
      sessions.delete(id);
    }
    await snapshotDeleteMany([id]);

    tabs = tabs.filter((t) => t.id !== id);
    commitLayout(closeLayoutTab(layout, id));

    await deleteTab(id).catch(console.error);
    await persistTabsState();
    await persistLayoutState();
  }

  /** Deletes the snapshots of every terminal bound to a removed worktree or project. */
  async function purgeSnapshotsForPaths(paths: string[]) {
    await snapshotDeleteMany(tabIdsForRemovedPaths(tabs, paths));
  }

  /** Flushes pending snapshots, bounded so closing the window can never hang on it. */
  async function flushSnapshots() {
    if (!isSnapshotsEnabledLocal()) return;
    const flush = Promise.all([...sessions.values()].map((s) => s.flushSnapshot()));
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 2000));
    await Promise.race([flush, timeout]).catch(() => {});
  }

  async function startShellOnTab(id: string) {
    const session = sessions.get(id);
    if (session) {
      await session.startPty();
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx !== -1) {
        tabs[idx].status = "running";
        tabs[idx].isRestored = false;
      }
      await persistTabsState();
    }
  }

  async function restartTab(id: string) {
    const session = sessions.get(id);
    if (session) {
      await session.restart();
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx !== -1) {
        tabs[idx].status = "running";
        tabs[idx].isRestored = false;
      }
      await persistTabsState();
    }
  }

  /**
   * Opens an ephemeral shell split from the active item of `paneId` (default: the focused pane).
   * On an ephemeral it opens a sibling of the same parent (flat, never nested). The new pane is
   * focused, so its TerminalView takes keyboard focus once mounted.
   */
  function splitActive(dir: "row" | "col", paneId = layout.focusedPaneId) {
    const pane = panesOf(layout.root).find((p) => p.id === paneId);
    const ref = pane?.tabs[pane.activeIndex];
    if (!ref || ref.kind === "file") return;
    const parentId = ref.kind === "ephemeral" ? ref.parentId : ref.id;
    const parent = tabs.find((t) => t.id === parentId);
    if (!parent) return;
    // Same gate as the buttons: a stopped/restored terminal has no live shell to split from.
    if (ref.kind === "terminal" && parent.status !== "running") return;

    const n = (ephemeralCounters.get(parentId) ?? 0) + 1;
    ephemeralCounters.set(parentId, n);
    const id = ephemeralId(parentId, n);
    // Layout first (computed from the current layout, before validRefs sees the new shell).
    const next = addEphemeral(layout, ref.id, { kind: "ephemeral", id, parentId }, dir);
    if (next === layout) return;
    const session: TerminalSession = new TerminalSession(
      { id, title: "shell", cwd: parent.cwd, status: "running" },
      (status) => {
        if (status !== "stopped") return;
        // `exit` closes the pane. Deferred past the exit handler's "[Process completed]" write and
        // chained behind it, so xterm is never disposed with a write still queued.
        queueMicrotask(() => {
          if (ephemerals.has(id)) session.terminal.write("", () => closeEphemeral(id));
        });
      },
      undefined,
      { snapshots: false }
    );
    ephemerals = new Map(ephemerals).set(id, { parentId, session });
    commitLayout(next);
  }

  /** Closes an ephemeral shell: drops it from every layout and kills its PTY. Idempotent. */
  function closeEphemeral(id: string) {
    const eph = ephemerals.get(id);
    if (!eph) return;
    const next = new Map(ephemerals);
    next.delete(id);
    ephemerals = next;
    let changed = false;
    const nextLayouts: Record<string, Layout> = {};
    for (const [key, l] of Object.entries(layouts)) {
      nextLayouts[key] = closeLayoutTab(l, id);
      if (nextLayouts[key] !== l) changed = true;
    }
    if (changed) layouts = nextLayouts;
    void eph.session.destroy();
  }

  /**
   * Makes the pane holding `tabId` the focused pane when its body (terminal or viewer) gets focus or
   * a click. Reads the layout at event time; focusPane returns the same object when that pane is
   * already focused, so commitLayout writes nothing and no effect re-runs.
   */
  function focusPaneOf(tabId: string) {
    const pane = findPane(layout, tabId);
    if (pane) commitLayout(focusPane(layout, pane.id));
  }

  /** Activates a terminal or ephemeral shell and gives it keyboard focus (also when already active). */
  function selectTab(id: string) {
    activate(id);
    requestAnimationFrame(() => {
      const currentSession = sessions.get(id) ?? ephemerals.get(id)?.session;
      currentSession?.fit();
      currentSession?.terminal.focus();
    });
  }

  function selectBarItem(item: PaneBarItem | undefined) {
    if (!item) return;
    if (item.kind === "file") activate(item.file.id);
    else selectTab(paneBarItemId(item));
  }

  // Tab drag (pointer events only: HTML5 drag-and-drop is unreliable in the Tauri webview on Windows).
  const DRAG_THRESHOLD = 5;
  type DropTarget = { paneId: string; zone: DropZone; rect: Rect };
  let tabDrag = $state<{
    refId: string;
    key: string;
    label: string;
    x: number;
    y: number;
    target: DropTarget | null;
  } | null>(null);
  let cancelTabDrag: (() => void) | null = null;

  // A drag whose tab left the current layout (closed mid-drag, or the worktree switched) is cancelled:
  // dropping it would inject a stale ref. tabDrag only exists past the threshold, and the dragged tab
  // is in the layout then; cancelling sets it to null, so this re-runs once and stops.
  $effect(() => {
    if (!tabDrag) return;
    if (tabDrag.key !== layoutKey || !findPane(layout, tabDrag.refId)) untrack(() => cancelTabDrag?.());
  });

  /**
   * The pane and zone under a client point, in `.center-content` coordinates; null outside every pane.
   * A pane's tab bar always joins it (VS Code / Zed); its body uses the edge/centre hit test.
   */
  function dropTargetAt(clientX: number, clientY: number): DropTarget | null {
    if (!centerContentEl) return null;
    const origin = centerContentEl.getBoundingClientRect();
    const p = { x: clientX - origin.left, y: clientY - origin.top };
    const hit = paneRects.find(
      ({ rect }) => p.x >= rect.x && p.x < rect.x + rect.w && p.y >= rect.y && p.y < rect.y + rect.h
    );
    return hit ? { paneId: hit.paneId, zone: paneDropZone(hit.rect, p, BAR_HEIGHT), rect: hit.rect } : null;
  }

  /** The highlighted area for a zone: the half an edge drop would create, or the whole pane. */
  function zoneRect({ rect, zone }: DropTarget): Rect {
    const halfW = Math.floor(rect.w / 2);
    const halfH = Math.floor(rect.h / 2);
    if (zone === "left") return { ...rect, w: halfW };
    if (zone === "right") return { ...rect, x: rect.x + rect.w - halfW, w: halfW };
    if (zone === "top") return { ...rect, h: halfH };
    if (zone === "bottom") return { ...rect, y: rect.y + rect.h - halfH, h: halfH };
    return rect;
  }

  /**
   * Press on a terminal or read-only tab. Below the threshold nothing happens (the click selects the
   * tab as before); past it the tab follows the pointer and the release drops it on the hovered pane.
   */
  function startTabDrag(item: PaneBarItem, e: PointerEvent) {
    if (item.kind === "ephemeral" || e.button !== 0 || !e.isPrimary) return;
    cancelTabDrag?.();
    const ref: PaneTabRef =
      item.kind === "terminal" ? { kind: "terminal", id: item.tab.id } : { kind: "file", id: item.file.id };
    const label =
      item.kind === "terminal"
        ? item.tab.title
        : item.file.mode === "commit"
          ? (item.file.title ?? item.file.path)
          : (item.file.path.split("/").pop() ?? item.file.path);
    const key = layoutKey;
    const handle = e.currentTarget as HTMLElement;
    const { pointerId, clientX: startX, clientY: startY } = e;
    let started = false;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        started = true;
        // Capture keeps the events away from xterm/viewers under the pointer, also outside the window.
        try {
          handle.setPointerCapture(pointerId);
        } catch {}
        document.body.classList.add("tab-dragging");
      }
      tabDrag = { refId: ref.id, key, label, x: ev.clientX, y: ev.clientY, target: dropTargetAt(ev.clientX, ev.clientY) };
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const wasDrag = started;
      const target = wasDrag ? dropTargetAt(ev.clientX, ev.clientY) : null;
      end();
      if (!wasDrag) return;
      // The click that follows this release must not select whatever tab now sits under it.
      const swallowClick = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener("click", swallowClick, true);
      setTimeout(() => window.removeEventListener("click", swallowClick, true), 0);
      // The tab may have left the layout since the press (closed, or another worktree shown).
      if (!target || layoutKey !== key || !findPane(layout, ref.id)) return;
      // The layout at release time (dropTab returns the same object for a no-op drop).
      commitLayout(dropTab(layout, ref, target.paneId, target.zone));
      if (ref.kind === "terminal") selectTab(ref.id);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (!started || ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", end);
      try {
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      } catch {}
      document.body.classList.remove("tab-dragging");
      tabDrag = null;
      cancelTabDrag = null;
    };
    cancelTabDrag = end;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    // Capture phase: Escape cancels the drag instead of reaching the focused terminal.
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", end);
  }

  onDestroy(() => cancelTabDrag?.());

  function closeBarItem(item: PaneBarItem) {
    if (item.kind === "terminal") void closeTab(item.tab.id);
    else if (item.kind === "file") closeFileTab(item.file.id);
    else closeEphemeral(item.id);
  }

  function sendQuickCommand(cmd: string) {
    if (!activeTabId) return;
    const session = sessions.get(activeTabId);
    if (session && session.tab.status === "running") {
      invoke("pty_write", { id: activeTabId, data: cmd + "\r" });
    }
  }

  let resizeObserver: ResizeObserver | null = null;

  function handleWindowFocus() {
    // On-focus automatic refresh of worktrees from system Git CLI
    projectStore.refreshAll();
  }

  onMount(() => {
    themeStore.init();
    window.addEventListener("focus", handleWindowFocus);

    // Start the highlighting worker shortly after launch so the first file or diff opens highlighted.
    const warmUpHighlighter = () => {
      void import("#lib/pierre-diff-worker.ts").then((worker) => worker.warmUpPierreDiffWorkerPool());
    };
    const warmUpTimer = window.setTimeout(warmUpHighlighter, 800);

    // Keep unsaved in-memory file drafts only when the user explicitly confirms discarding them.
    let unlistenClose: (() => void) | null = null;
    let allowWindowClose = false;
    getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (allowWindowClose) {
          await flushSnapshots();
          return;
        }
        if (hasDirtyFileDrafts(fileDrafts)) {
          event.preventDefault();
          if (!window.confirm("Hay cambios de archivos sin guardar. Cerrar y descartarlos?")) return;
          allowWindowClose = true;
          await flushSnapshots();
          await getCurrentWindow().close();
          return;
        }
        await flushSnapshots();
      })
      .then((un) => (unlistenClose = un))
      .catch((err) => console.warn("Close handler unavailable:", String(err)));

    (async () => {
      try {
        systemInfo = await invoke<SystemInfo>("get_system_info");
      } catch (err) {
        console.error("Failed to get system info:", err);
      }

      // The opt-in flag must be known before any terminal mounts and tries to restore a snapshot.
      try {
        await getSnapshotsEnabled();
      } catch (err) {
        console.warn("Failed to read terminal history setting:", String(err));
      }

      // Initialize project store (SQLite + Git discovery)
      await projectStore.init();

      // Initialize database and load persisted workspace layout & tabs
      try {
        const state = await getWorkspaceState();
        // Drop snapshots whose tab no longer exists (never fails startup).
        snapshotReconcile(state.tabs.map((t) => t.id)).catch((err) =>
          console.warn("Snapshot reconcile failed:", String(err))
        );
        showLeft = state.layout.show_left;
        showRight = state.layout.show_right;

        if (state.tabs && state.tabs.length > 0) {
          // Restore tabs as stopped / restored tabs (AC-M0-07 / AC-M1-04)
          const restoredTabs: TerminalTab[] = [];
          for (const t of state.tabs) {
            const tabData: TerminalTab = {
              id: t.id,
              title: t.title,
              cwd: t.cwd,
              projectName: t.project_name || undefined,
              worktreeName: t.worktree_name || undefined,
              status: "stopped",
              isRestored: true,
              isStale: t.is_stale,
              staleReason: t.stale_reason || undefined,
              tabOrder: t.tab_order,
            };

            const session = new TerminalSession(tabData, (newStatus) => {
              const idx = tabs.findIndex((tab) => tab.id === t.id);
              if (idx !== -1) {
                tabs[idx].status = newStatus;
              }
            });

            sessions.set(t.id, session);
            restoredTabs.push(tabData);
          }

          tabs = restoredTabs;
          const persisted = state.layout.active_tab_id;
          activate(persisted && sessions.has(persisted) ? persisted : (restoredTabs[0]?.id ?? ""));
          dbStatus = `Restored ${tabs.length} tabs from SQLite`;
        } else {
          // First time launch: create default tab
          await createTab(undefined, "Terminal 1", "main");
          dbStatus = "Initialized SQLite persistence store";
        }

        isLoaded = true;
      } catch (err) {
        console.error("Database initialization failed:", err);
        dbStatus = `SQLite error: ${err}`;
        if (tabs.length === 0) {
          await createTab(undefined, "Terminal 1", "main");
        }
        isLoaded = true;
      }
    })();

    // Pane rectangles follow the central area; each visible TerminalView refits when its rect changes.
    if (centerContentEl) {
      const el = centerContentEl;
      setCenterSize(el.clientWidth, el.clientHeight);
      resizeObserver = new ResizeObserver(([entry]) => {
        setCenterSize(entry.contentRect.width, entry.contentRect.height);
      });
      resizeObserver.observe(el);
    }

    return () => {
      window.clearTimeout(warmUpTimer);
      window.removeEventListener("focus", handleWindowFocus);
      unlistenClose?.();
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  });

  onMount(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "b") {
        e.preventDefault();
        toggleLeft();
      } else if (k === "l") {
        e.preventDefault();
        toggleRight();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  onDestroy(async () => {
    for (const session of sessions.values()) {
      await session.destroy();
    }
    sessions.clear();
    for (const { session } of ephemerals.values()) {
      await session.destroy();
    }
  });
</script>

<div class="app-container">
  <header class="app-header">
    <div class="header-left">
      <button
        class={['toggle-btn', { active: showLeft }]}
        onclick={toggleLeft}
        title="Toggle Projects Sidebar (⌘B)"
        aria-label="Toggle Projects Sidebar"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
          <line x1="6" y1="2.75" x2="6" y2="13.25" />
          {#if showLeft}<rect x="2" y="3" width="4" height="10" fill="currentColor" stroke="none" />{/if}
        </svg>
      </button>
      <span class="app-title">Trunks</span>
    </div>
    <div class="header-center"></div>
    <div class="header-right">
      <button
        class={['toggle-btn', { active: showRight }]}
        onclick={toggleRight}
        title="Toggle Inspector Sidebar (⌘L)"
        aria-label="Toggle Inspector Sidebar"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
          <line x1="10" y1="2.75" x2="10" y2="13.25" />
          {#if showRight}<rect x="10" y="3" width="4" height="10" fill="currentColor" stroke="none" />{/if}
        </svg>
      </button>
    </div>
  </header>

  <div class="app-body">
    {#if showLeft}
      <aside class="panel left-panel" style:width="{leftWidth}px">
        <WorktreeList
          onOpenTerminal={openOrFocusWorktreeTab}
          terminalsFor={(path) => tabsForWorktree(tabs, path)}
          activeTerminalId={activeFile ? "" : activeTabId}
          onSelectTerminal={selectTerminalFromSidebar}
          onSelectWorktree={() => persistLayoutState()}
          onWorktreeRemoved={(path) => purgeSnapshotsForPaths([path])}
          onProjectRemoved={(paths) => purgeSnapshotsForPaths(paths)}
        />
      </aside>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="resizer" onpointerdown={(e) => startResize("left", e)}></div>
    {/if}

    <main class="panel center-panel">
      <div class="panel-content center-content" bind:this={centerContentEl}>
        {#each paneViews as view (view.paneId)}
          <!-- A press anywhere in a bar focuses its pane, so "+", Start/Restart act on that pane.
               Read at event time; focusPane is a no-op when it is already focused. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="pane-bar-slot"
            onpointerdown={() => commitLayout(focusPane(layout, view.paneId))}
            style:left="{view.rect.x}px"
            style:top="{view.rect.y}px"
            style:width="{view.rect.w}px"
            style:height="{BAR_HEIGHT}px"
          >
            <PaneTabBar
              items={view.items}
              activeIndex={view.activeIndex}
              focused={view.focused}
              onSelect={(i) => selectBarItem(view.items[i])}
              onClose={closeBarItem}
              onNewTerminal={newTerminalInSelection}
              onStartShell={startShellOnTab}
              onRestart={restartTab}
              onSplit={(dir) => splitActive(dir, view.paneId)}
              onTabPointerDown={startTabDrag}
            />
          </div>
          {#if view.items.length === 0}
            <div
              class="empty-state"
              style:left="{view.rect.x}px"
              style:top="{view.rect.y + BAR_HEIGHT}px"
              style:width="{view.rect.w}px"
              style:height="{Math.max(0, view.rect.h - BAR_HEIGHT)}px"
            >
              <p>No terminals in this worktree.</p>
              <button class="action-btn primary" onclick={newTerminalInSelection}>
                + Open Terminal
              </button>
            </div>
          {/if}
        {/each}
        {#each tabs as tab (tab.id)}
          {const session = $derived(sessions.get(tab.id))}
          {const placement = $derived(placements.get(tab.id))}
          {#if session}
            <TerminalView
              {session}
              isActive={placement?.active ?? false}
              focused={placement?.focused ?? false}
              rect={placement?.rect ?? null}
              onFocusIn={() => focusPaneOf(tab.id)}
            />
          {/if}
        {/each}
        {#each ephemeralList as [id, eph] (id)}
          {const placement = $derived(placements.get(id))}
          <TerminalView
            session={eph.session}
            isActive={placement?.active ?? false}
            focused={placement?.focused ?? false}
            rect={placement?.rect ?? null}
            onFocusIn={() => focusPaneOf(id)}
          />
        {/each}
        {#each viewers as { file, rect } (file.id)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="viewer-slot"
            onpointerdown={() => focusPaneOf(file.id)}
            style:left="{rect.x}px"
            style:top="{rect.y}px"
            style:width="{rect.w}px"
            style:height="{rect.h}px"
          >
            {#if file.mode === "commit" && file.oid}
              <CommitDiffViewer worktreePath={file.worktreePath} oid={file.oid} title={file.title ?? file.oid} />
            {:else if file.mode !== "commit"}
              <FileViewer
                worktreePath={file.worktreePath}
                path={file.path}
                mode={file.mode}
                cached={file.cached}
                reviewSession={reviewSessions[file.worktreePath] ?? null}
                onAddReviewComment={(line, side, comment) =>
                  addFileReviewComment(file.worktreePath, file.path, line, side, comment)}
                onUpdateReviewComment={(commentId, comment) =>
                  updateFileReviewComment(file.worktreePath, commentId, comment)}
                onRemoveReviewComment={(commentId) => removeFileReviewComment(file.worktreePath, commentId)}
                onClearAllReviewComments={() => clearFileReviewComments(file.worktreePath)}
                draft={fileDrafts[file.id] ?? null}
                onDraftChange={(draft) => updateFileDraft(file.id, draft)}
                scrollPositions={fileScrollPositions[file.id] ?? {}}
                onScrollPositionChange={(area, scrollTop) => updateFileScroll(file.id, area, scrollTop)}
              />
            {/if}
          </div>
        {/each}
        <SplitDividers
          dividers={computed.dividers}
          onResize={(splitId, ratio) => commitLayout(resizeSplit(layout, splitId, ratio))}
        />
        {#if tabDrag?.target}
          {const r = $derived(zoneRect(tabDrag.target))}
          <div
            class="drop-highlight"
            style:left="{r.x}px"
            style:top="{r.y}px"
            style:width="{r.w}px"
            style:height="{r.h}px"
          ></div>
        {/if}
      </div>
    </main>

    {#if showRight}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="resizer" onpointerdown={(e) => startResize("right", e)}></div>
      <aside class="panel right-panel" style:width="{rightWidth}px">
        <InspectorPanel
          worktreePath={projectStore.selectedWorktreePath}
          onOpenFile={openFileTab}
          onOpenCommit={openCommitTab}
        />
      </aside>
    {/if}
  </div>
  {#if tabDrag}
    <div class="drag-label" style:left="{tabDrag.x + 12}px" style:top="{tabDrag.y + 12}px">{tabDrag.label}</div>
  {/if}
</div>

<style>
  :global(body) {
    margin: 0;
    padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background-color: #11111b;
    color: #cdd6f4;
    overflow: hidden;
    user-select: none;
    color-scheme: dark;
  }

  :global(*), :global(*::before), :global(*::after) {
    box-sizing: border-box;
  }

  .app-container {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
  }

  .app-header {
    height: 38px;
    background-color: #181825;
    border-bottom: 1px solid #313244;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    font-size: 12px;
    z-index: 10;
  }

  .header-left, .header-center, .header-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .app-title {
    font-weight: 700;
    font-size: 14px;
    color: #cdd6f4;
    letter-spacing: 0.5px;
  }


  .toggle-btn {
    background: transparent;
    border: none;
    color: #a6adc8;
    padding: 4px 6px;
    border-radius: 4px;
    font-size: 11px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .toggle-btn:hover {
    color: #cdd6f4;
  }

  .toggle-btn.active {
    color: #cdd6f4;
  }


  .app-body {
    display: flex;
    flex: 1;
    height: calc(100vh - 38px);
    overflow: hidden;
  }

  .panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  .resizer {
    width: 5px;
    margin: 0 -2px;
    flex-shrink: 0;
    cursor: col-resize;
    z-index: 5;
    background: transparent;
  }

  .resizer:hover,
  :global(body.resizing) .resizer {
    background: var(--accent-subtle, rgba(148, 72, 248, 0.4));
  }

  :global(body.resizing) {
    cursor: col-resize;
  }

  .left-panel {
    flex-shrink: 0;
    min-width: 200px;
    background-color: #181825;
    border-right: 1px solid #313244;
  }

  .center-panel {
    flex: 1;
    background-color: #11111b;
    min-width: 320px;
  }

  .right-panel {
    flex-shrink: 0;
    min-width: 200px;
    background-color: #181825;
    border-left: 1px solid #313244;
  }

  .panel-content {
    flex: 1;
    overflow-y: auto;
    position: relative;
  }

  .center-content {
    background-color: #11111b;
    overflow: hidden;
  }

  .pane-bar-slot,
  .viewer-slot {
    position: absolute;
  }

  /* A narrow pane must not spill its split buttons into the neighbouring bar. */
  .pane-bar-slot {
    overflow: hidden;
  }

  /* Above the terminals, viewers and split dividers (z-index 3). */
  .drop-highlight {
    position: absolute;
    z-index: 4;
    pointer-events: none;
    background: var(--accent-subtle, rgba(148, 72, 248, 0.25));
    border: 2px solid var(--accent-primary, #9448f8);
    border-radius: 4px;
  }

  .drag-label {
    position: fixed;
    z-index: 100;
    pointer-events: none;
    padding: 3px 8px;
    border-radius: 4px;
    background: #313244;
    border: 1px solid var(--accent-primary, #9448f8);
    color: #cdd6f4;
    font-size: 12px;
    white-space: nowrap;
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(body.tab-dragging),
  :global(body.tab-dragging *) {
    cursor: grabbing !important;
  }

  .empty-state {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: #6c7086;
    gap: 12px;
  }

  .action-btn {
    background: #313244;
    border: 1px solid #45475a;
    color: #cdd6f4;
    padding: 6px 12px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .action-btn.primary {
    background: var(--accent-primary, #9448f8);
    color: #ffffff;
    border-color: var(--accent-primary, #9448f8);
    font-weight: 600;
  }

  .action-btn:hover {
    background: #45475a;
    color: var(--accent-primary, #9448f8);
  }

  .action-btn.primary:hover {
    background: var(--accent-hover, #aa6dfb);
    border-color: var(--accent-hover, #aa6dfb);
  }
</style>
