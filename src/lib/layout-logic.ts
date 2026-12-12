// Pure layout-tree model for terminal splits. Layouts are immutable data.

export type Rect = { x: number; y: number; w: number; h: number };

export type PaneTabRef =
  | { kind: "terminal"; id: string }
  | { kind: "file"; id: string }
  | { kind: "ephemeral"; id: string; parentId: string };

export type Pane = {
  type: "pane";
  id: string;
  tabs: PaneTabRef[];
  activeIndex: number;
};

export type Split = {
  type: "split";
  id: string;
  /** row = a left / b right, col = a top / b bottom */
  dir: "row" | "col";
  ratio: number;
  a: LayoutNode;
  b: LayoutNode;
};

export type LayoutNode = Pane | Split;

export type Layout = {
  root: LayoutNode;
  focusedPaneId: string;
  /** Counter used to generate ids `p<n>` / `s<n>`. */
  seq: number;
};

export type DropZone = "left" | "right" | "top" | "bottom" | "center";

export type PaneRect = { paneId: string; rect: Rect };
export type DividerRect = {
  splitId: string;
  dir: "row" | "col";
  rect: Rect;
  splitBounds: Rect;
};
export type Placement = {
  paneId: string;
  rect: Rect;
  active: boolean;
  focused: boolean;
};

export const MIN_RATIO = 0.15;
export const DIVIDER = 4;

export function createLayout(tabs: PaneTabRef[], activeId?: string): Layout {
  const found = activeId === undefined ? -1 : tabs.findIndex((t) => t.id === activeId);
  const activeIndex = found >= 0 ? found : Math.max(0, tabs.length - 1);
  const pane: Pane = { type: "pane", id: "p1", tabs: [...tabs], activeIndex };
  return { root: pane, focusedPaneId: pane.id, seq: 1 };
}

export function panesOf(node: LayoutNode): Pane[] {
  return node.type === "pane" ? [node] : [...panesOf(node.a), ...panesOf(node.b)];
}

export function findPane(layout: Layout, tabId: string): Pane | null {
  return panesOf(layout.root).find((p) => p.tabs.some((t) => t.id === tabId)) ?? null;
}

export function focusedPane(layout: Layout): Pane {
  const panes = panesOf(layout.root);
  return panes.find((p) => p.id === layout.focusedPaneId) ?? panes[0];
}

export function activeRef(layout: Layout): PaneTabRef | null {
  const pane = focusedPane(layout);
  return pane.tabs[pane.activeIndex] ?? null;
}

export function computeRects(
  layout: Layout,
  bounds: Rect,
): { panes: PaneRect[]; dividers: DividerRect[] } {
  const panes: PaneRect[] = [];
  const dividers: DividerRect[] = [];

  const walk = (node: LayoutNode, rect: Rect): void => {
    if (node.type === "pane") {
      panes.push({ paneId: node.id, rect });
      return;
    }
    const horizontal = node.dir === "row";
    const total = horizontal ? rect.w : rect.h;
    const available = Math.max(0, total - DIVIDER);
    const aSize = Math.max(0, Math.floor(available * node.ratio));
    const bSize = Math.max(0, available - aSize);
    if (horizontal) {
      const aRect = { x: rect.x, y: rect.y, w: aSize, h: Math.max(0, rect.h) };
      const dRect = { x: rect.x + aSize, y: rect.y, w: DIVIDER, h: Math.max(0, rect.h) };
      const bRect = { x: rect.x + aSize + DIVIDER, y: rect.y, w: bSize, h: Math.max(0, rect.h) };
      dividers.push({ splitId: node.id, dir: node.dir, rect: dRect, splitBounds: rect });
      walk(node.a, aRect);
      walk(node.b, bRect);
    } else {
      const aRect = { x: rect.x, y: rect.y, w: Math.max(0, rect.w), h: aSize };
      const dRect = { x: rect.x, y: rect.y + aSize, w: Math.max(0, rect.w), h: DIVIDER };
      const bRect = { x: rect.x, y: rect.y + aSize + DIVIDER, w: Math.max(0, rect.w), h: bSize };
      dividers.push({ splitId: node.id, dir: node.dir, rect: dRect, splitBounds: rect });
      walk(node.a, aRect);
      walk(node.b, bRect);
    }
  };

  walk(layout.root, bounds);
  return { panes, dividers };
}

export function placeTabs(
  layout: Layout,
  panes: PaneRect[],
  barHeight: number,
): Map<string, Placement> {
  const out = new Map<string, Placement>();
  const byId = new Map(panesOf(layout.root).map((p) => [p.id, p]));
  for (const { paneId, rect } of panes) {
    const pane = byId.get(paneId);
    if (!pane) continue;
    const body: Rect = {
      x: rect.x,
      y: rect.y + barHeight,
      w: rect.w,
      h: Math.max(0, rect.h - barHeight),
    };
    pane.tabs.forEach((tab, i) => {
      out.set(tab.id, {
        paneId,
        rect: body,
        active: i === pane.activeIndex,
        focused: paneId === layout.focusedPaneId,
      });
    });
  }
  return out;
}

export function resizeSplit(layout: Layout, splitId: string, ratio: number): Layout {
  const clamped = Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio));
  let changed = false;
  const walk = (node: LayoutNode): LayoutNode => {
    if (node.type === "pane") return node;
    if (node.id === splitId) {
      changed = true;
      return { ...node, ratio: clamped };
    }
    const a = walk(node.a);
    const b = walk(node.b);
    return a === node.a && b === node.b ? node : { ...node, a, b };
  };
  const root = walk(layout.root);
  return changed ? { ...layout, root } : layout;
}

/**
 * Inverse of computeRects for one split: the ratio that puts the divider's centre under `point`
 * (same coordinate space as `splitBounds`). Unclamped (resizeSplit clamps) but always finite.
 */
export function ratioFromPointer(divider: DividerRect, point: { x: number; y: number }): number {
  const { splitBounds, dir } = divider;
  const horizontal = dir === "row";
  const available = (horizontal ? splitBounds.w : splitBounds.h) - DIVIDER;
  if (!(available > 0)) return 0.5;
  const offset = (horizontal ? point.x - splitBounds.x : point.y - splitBounds.y) - DIVIDER / 2;
  const ratio = offset / available;
  return Number.isFinite(ratio) ? ratio : 0.5;
}

export function ephemeralId(parentId: string, n: number): string {
  return `eph-${parentId}-${n}`;
}

function paneHolding(node: LayoutNode, tabId: string): Pane | null {
  return panesOf(node).find((p) => p.tabs.some((t) => t.id === tabId)) ?? null;
}

function mapPane(node: LayoutNode, paneId: string, fn: (p: Pane) => Pane): LayoutNode {
  if (node.type === "pane") return node.id === paneId ? fn(node) : node;
  const a = mapPane(node.a, paneId, fn);
  const b = mapPane(node.b, paneId, fn);
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

/** Removes `paneId` from the tree, replacing its parent split by the sibling. */
function removePane(node: LayoutNode, paneId: string): { node: LayoutNode; sibling: LayoutNode | null } {
  if (node.type === "pane") return { node, sibling: null };
  if (node.a.type === "pane" && node.a.id === paneId) return { node: node.b, sibling: node.b };
  if (node.b.type === "pane" && node.b.id === paneId) return { node: node.a, sibling: node.a };
  const ra = removePane(node.a, paneId);
  if (ra.sibling) return { node: { ...node, a: ra.node }, sibling: ra.sibling };
  const rb = removePane(node.b, paneId);
  if (rb.sibling) return { node: { ...node, b: rb.node }, sibling: rb.sibling };
  return { node, sibling: null };
}

/** Shared by closeTab, dropTab and reconcileLayout. Returns the same layout if the tab is absent. */
function removeTabAndCollapse(layout: Layout, tabId: string): Layout {
  const holder = paneHolding(layout.root, tabId);
  if (!holder) return layout;
  const idx = holder.tabs.findIndex((t) => t.id === tabId);
  const tabs = holder.tabs.filter((t) => t.id !== tabId);
  if (tabs.length === 0 && panesOf(layout.root).length > 1) {
    const { node, sibling } = removePane(layout.root, holder.id);
    const focusedPaneId =
      layout.focusedPaneId === holder.id && sibling ? panesOf(sibling)[0].id : layout.focusedPaneId;
    return { ...layout, root: node, focusedPaneId };
  }
  const activeIndex =
    idx < holder.activeIndex ? holder.activeIndex - 1 : Math.max(0, Math.min(holder.activeIndex, tabs.length - 1));
  const root = mapPane(layout.root, holder.id, (p) => ({ ...p, tabs, activeIndex }));
  return { ...layout, root };
}

export function activateTab(layout: Layout, tabId: string): Layout {
  const holder = paneHolding(layout.root, tabId);
  if (!holder) return layout;
  const idx = holder.tabs.findIndex((t) => t.id === tabId);
  if (holder.activeIndex === idx && layout.focusedPaneId === holder.id) return layout;
  const root = mapPane(layout.root, holder.id, (p) => ({ ...p, activeIndex: idx }));
  return { ...layout, root, focusedPaneId: holder.id };
}

/** Moves an existing tab to `paneId` and activates it, collapsing its previous pane if emptied. */
export function activateTabInPane(layout: Layout, tabId: string, paneId: string): Layout {
  const holder = paneHolding(layout.root, tabId);
  const movingTab = holder?.tabs.find((tab) => tab.id === tabId);
  const target = panesOf(layout.root).find((p) => p.id === paneId);
  if (!holder || !movingTab || !target) return layout;
  if (holder.id === target.id) return activateTab(layout, tabId);

  const removed = removeTabAndCollapse(layout, tabId);
  const destination = panesOf(removed.root).find((p) => p.id === paneId);
  if (!destination) return layout;
  const root = mapPane(removed.root, paneId, (p) => ({
    ...p,
    tabs: [...p.tabs, movingTab],
    activeIndex: p.tabs.length,
  }));
  return { ...removed, root, focusedPaneId: paneId };
}

export function focusPane(layout: Layout, paneId: string): Layout {
  if (layout.focusedPaneId === paneId) return layout;
  if (!panesOf(layout.root).some((p) => p.id === paneId)) return layout;
  return { ...layout, focusedPaneId: paneId };
}

export function closeTab(layout: Layout, tabId: string): Layout {
  return removeTabAndCollapse(layout, tabId);
}

function splitPane(
  layout: Layout,
  targetId: string,
  newTab: PaneTabRef,
  dir: "row" | "col",
  newFirst: boolean,
): Layout {
  const newPane: Pane = { type: "pane", id: `p${layout.seq + 1}`, tabs: [newTab], activeIndex: 0 };
  const splitId = `s${layout.seq + 1}`;
  const replace = (node: LayoutNode): LayoutNode => {
    if (node.type === "pane") {
      if (node.id !== targetId) return node;
      return {
        type: "split",
        id: splitId,
        dir,
        ratio: 0.5,
        a: newFirst ? newPane : node,
        b: newFirst ? node : newPane,
      };
    }
    const a = replace(node.a);
    const b = replace(node.b);
    return a === node.a && b === node.b ? node : { ...node, a, b };
  };
  return { root: replace(layout.root), focusedPaneId: newPane.id, seq: layout.seq + 1 };
}

export function dropTab(
  layout: Layout,
  tab: PaneTabRef,
  targetPaneId: string,
  zone: DropZone,
): Layout {
  const target = panesOf(layout.root).find((p) => p.id === targetPaneId);
  if (!target) return layout;
  if (target.tabs.length === 1 && target.tabs[0].id === tab.id) return layout;
  if (zone === "center" && target.tabs.at(-1)?.id === tab.id) return activateTab(layout, tab.id);
  const removed = removeTabAndCollapse(layout, tab.id);
  if (zone === "center") {
    const root = mapPane(removed.root, targetPaneId, (p) => ({
      ...p,
      tabs: [...p.tabs, tab],
      activeIndex: p.tabs.length,
    }));
    return { ...removed, root, focusedPaneId: targetPaneId };
  }
  const dir = zone === "left" || zone === "right" ? "row" : "col";
  return splitPane(removed, targetPaneId, tab, dir, zone === "left" || zone === "top");
}

/** Edge band of a pane, as a fraction of its width (left/right) or height (top/bottom). */
const EDGE_BAND = 0.25;

/**
 * The drop zone of `p` inside `rect` (same coordinate space): the nearest side by normalised
 * distance when that distance is strictly below the edge band, otherwise the centre.
 */
export function hitTestDropZone(rect: Rect, p: { x: number; y: number }): DropZone {
  if (!(rect.w > 0 && rect.h > 0)) return "center";
  const edges: [DropZone, number][] = [
    ["left", (p.x - rect.x) / rect.w],
    ["right", (rect.x + rect.w - p.x) / rect.w],
    ["top", (p.y - rect.y) / rect.h],
    ["bottom", (rect.y + rect.h - p.y) / rect.h],
  ];
  let best: [DropZone, number] = ["center", EDGE_BAND];
  for (const edge of edges) if (edge[1] < best[1]) best = edge;
  return best[0];
}

/** Drop zone over a whole pane: its tab bar (top `barHeight` px) always joins the pane. */
export function paneDropZone(rect: Rect, p: { x: number; y: number }, barHeight: number): DropZone {
  return p.y < rect.y + barHeight ? "center" : hitTestDropZone(rect, p);
}

export function addEphemeral(
  layout: Layout,
  fromTabId: string,
  eph: PaneTabRef,
  dir: "row" | "col",
): Layout {
  const holder = paneHolding(layout.root, fromTabId);
  if (!holder) return layout;
  return splitPane(layout, holder.id, eph, dir, false);
}

export function reconcileLayout(layout: Layout, valid: PaneTabRef[]): Layout {
  const ids = new Set(valid.map((v) => v.id));
  let next = layout;
  for (const pane of panesOf(layout.root)) {
    for (const ref of pane.tabs) {
      const ok = ids.has(ref.id) && (ref.kind !== "ephemeral" || ids.has(ref.parentId));
      if (!ok) next = removeTabAndCollapse(next, ref.id);
    }
  }
  const present = new Set(panesOf(next.root).flatMap((p) => p.tabs.map((t) => t.id)));
  const missing = valid.filter((v) => v.kind !== "ephemeral" && !present.has(v.id));
  if (missing.length > 0) {
    const fid = focusedPane(next).id;
    const root = mapPane(next.root, fid, (p) => ({ ...p, tabs: [...p.tabs, ...missing] }));
    next = { ...next, root, focusedPaneId: fid };
  }
  return next;
}
