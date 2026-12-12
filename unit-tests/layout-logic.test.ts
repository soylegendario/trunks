import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIVIDER,
  activateTab,
  activateTabInPane,
  addEphemeral,
  closeTab,
  dropTab,
  focusPane,
  findPane,
  hitTestDropZone,
  paneDropZone,
  reconcileLayout,
  MIN_RATIO,
  computeRects,
  createLayout,
  ephemeralId,
  placeTabs,
  resizeSplit,
  ratioFromPointer,
  type PaneTabRef,
  type Layout,
  type Pane,
  type Split,
} from "../src/lib/layout-logic.ts";

const t = (id: string) => ({ kind: "terminal" as const, id });
const f = (id: string) => ({ kind: "file" as const, id });
const pane = (id: string, ids: string[], activeIndex = 0): Pane => ({
  type: "pane",
  id,
  tabs: ids.map(t),
  activeIndex,
});

test("createLayout puts every tab in one pane, active defaults to the last", () => {
  const layout = createLayout([t("a"), t("b"), t("c")]);
  assert.equal(layout.root.type, "pane");
  const p = layout.root as Pane;
  assert.deepEqual(p.tabs.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(p.activeIndex, 2);
  assert.equal(layout.focusedPaneId, p.id);
});

test("createLayout honours activeId", () => {
  const layout = createLayout([t("a"), t("b"), t("c")], "b");
  assert.equal((layout.root as Pane).activeIndex, 1);
});

test("computeRects of a single pane returns the bounds and no dividers", () => {
  const layout = createLayout([t("a")]);
  const bounds = { x: 5, y: 6, w: 100, h: 50 };
  const { panes, dividers } = computeRects(layout, bounds);
  assert.equal(panes.length, 1);
  assert.deepEqual(panes[0].rect, bounds);
  assert.equal(dividers.length, 0);
});

test("computeRects row split: a.w + DIVIDER + b.w === bounds.w, b.x === a.w + DIVIDER, one divider whose splitBounds equals bounds", () => {
  const split: Split = {
    type: "split",
    id: "s1",
    dir: "row",
    ratio: 0.5,
    a: pane("p1", ["a"]),
    b: pane("p2", ["b"]),
  };
  const layout: Layout = { root: split, focusedPaneId: "p1", seq: 3 };
  const bounds = { x: 0, y: 0, w: 1004, h: 600 };
  const { panes, dividers } = computeRects(layout, bounds);
  const [a, b] = panes;
  assert.equal(a.rect.w + DIVIDER + b.rect.w, bounds.w);
  assert.equal(b.rect.x, a.rect.w + DIVIDER);
  assert.equal(a.rect.h, 600);
  assert.equal(dividers.length, 1);
  assert.deepEqual(dividers[0].splitBounds, bounds);
  assert.equal(dividers[0].splitId, "s1");
  assert.equal(dividers[0].dir, "row");
  assert.equal(dividers[0].rect.x, a.rect.w);
  assert.equal(dividers[0].rect.w, DIVIDER);
});

test("computeRects col split divides heights", () => {
  const split: Split = {
    type: "split",
    id: "s1",
    dir: "col",
    ratio: 0.5,
    a: pane("p1", ["a"]),
    b: pane("p2", ["b"]),
  };
  const layout: Layout = { root: split, focusedPaneId: "p1", seq: 3 };
  const bounds = { x: 0, y: 0, w: 800, h: 1004 };
  const { panes, dividers } = computeRects(layout, bounds);
  const [a, b] = panes;
  assert.equal(a.rect.h + DIVIDER + b.rect.h, bounds.h);
  assert.equal(b.rect.y, a.rect.h + DIVIDER);
  assert.equal(a.rect.w, 800);
  assert.equal(dividers[0].rect.h, DIVIDER);
  assert.deepEqual(dividers[0].splitBounds, bounds);
});

test("computeRects never yields negative sizes", () => {
  const inner: Split = {
    type: "split",
    id: "s3",
    dir: "row",
    ratio: 0.9,
    a: pane("p3", ["c"]),
    b: pane("p4", ["d"]),
  };
  const mid: Split = { type: "split", id: "s2", dir: "col", ratio: 0.1, a: pane("p2", ["b"]), b: inner };
  const root: Split = { type: "split", id: "s1", dir: "row", ratio: 0.5, a: mid, b: pane("p1", ["a"]) };
  const layout: Layout = { root, focusedPaneId: "p1", seq: 5 };
  const { panes, dividers } = computeRects(layout, { x: 0, y: 0, w: 10, h: 10 });
  assert.equal(panes.length, 4);
  for (const r of [...panes.map((p) => p.rect), ...dividers.map((d) => d.rect), ...dividers.map((d) => d.splitBounds)]) {
    assert.ok(r.w >= 0 && r.h >= 0, JSON.stringify(r));
  }
});

test("placeTabs: body rect starts barHeight below the pane; only the activeIndex tab is active; only the focused pane is focused", () => {
  const split: Split = {
    type: "split",
    id: "s1",
    dir: "row",
    ratio: 0.5,
    a: pane("p1", ["a", "b"], 1),
    b: pane("p2", ["c"], 0),
  };
  const layout: Layout = { root: split, focusedPaneId: "p2", seq: 3 };
  const { panes } = computeRects(layout, { x: 0, y: 0, w: 1004, h: 600 });
  const placed = placeTabs(layout, panes, 30);
  const a = placed.get("a")!;
  const b = placed.get("b")!;
  const c = placed.get("c")!;
  assert.equal(a.rect.y, 30);
  assert.equal(a.rect.h, 570);
  assert.equal(a.paneId, "p1");
  assert.equal(a.active, false);
  assert.equal(b.active, true);
  assert.equal(c.active, true);
  assert.equal(a.focused, false);
  assert.equal(b.focused, false);
  assert.equal(c.focused, true);
});

test("placeTabs clamps body height at zero", () => {
  const layout = createLayout([t("a")]);
  const { panes } = computeRects(layout, { x: 0, y: 0, w: 100, h: 10 });
  assert.equal(placeTabs(layout, panes, 30).get("a")!.rect.h, 0);
});

test("resizeSplit clamps 0.01 to MIN_RATIO and 0.99 to 1 - MIN_RATIO", () => {
  const split: Split = {
    type: "split",
    id: "s1",
    dir: "row",
    ratio: 0.5,
    a: pane("p1", ["a"]),
    b: pane("p2", ["b"]),
  };
  const layout: Layout = { root: split, focusedPaneId: "p1", seq: 3 };
  assert.equal((resizeSplit(layout, "s1", 0.01).root as Split).ratio, MIN_RATIO);
  assert.equal((resizeSplit(layout, "s1", 0.99).root as Split).ratio, 1 - MIN_RATIO);
  assert.equal((layout.root as Split).ratio, 0.5);
});

test("resizeSplit with an unknown split id returns the same object", () => {
  const layout = createLayout([t("a")]);
  assert.strictEqual(resizeSplit(layout, "nope", 0.3), layout);
});

test("ephemeralId is distinct per counter and prefixed eph-", () => {
  assert.notEqual(ephemeralId("t1", 1), ephemeralId("t1", 2));
  assert.ok(ephemeralId("t1", 1).startsWith("eph-"));
  assert.equal(ephemeralId("t1", 7), "eph-t1-7");
});

const sp = (id: string, dir: "row" | "col", a: Pane | Split, b: Pane | Split): Split => ({
  type: "split",
  id,
  dir,
  ratio: 0.5,
  a,
  b,
});
const twoPanes = (): Layout => ({
  root: sp("s1", "row", pane("p1", ["a", "b"], 1), pane("p2", ["c"])),
  focusedPaneId: "p2",
  seq: 3,
});
const ids = (n: Layout["root"]): string[] =>
  n.type === "pane" ? [n.id] : [n.id, ...ids(n.a), ...ids(n.b)];

test("activateTab focuses the holding pane and sets activeIndex; no-ops keep identity", () => {
  const l = twoPanes();
  const r = activateTab(l, "a");
  assert.equal(r.focusedPaneId, "p1");
  assert.equal(((r.root as Split).a as Pane).activeIndex, 0);
  assert.strictEqual(activateTab(r, "a"), r);
  assert.strictEqual(activateTab(l, "zzz"), l);
});

test("activateTabInPane moves a file out of an ephemeral pane and activates it with its primary terminal", () => {
  const layout = addEphemeral(
    createLayout([t("main")]),
    "main",
    { kind: "ephemeral", id: "eph-main-1", parentId: "main" },
    "row"
  );
  const withFile = reconcileLayout(layout, [t("main"), f("file-1"), {
    kind: "ephemeral",
    id: "eph-main-1",
    parentId: "main",
  }]);

  const result = activateTabInPane(withFile, "file-1", "p1");
  const mainPane = findPane(result, "main");
  const ephemeralPane = findPane(result, "eph-main-1");

  assert.ok(mainPane);
  assert.ok(ephemeralPane);
  assert.deepEqual(mainPane.tabs.map((tab) => tab.id), ["main", "file-1"]);
  assert.equal(mainPane.activeIndex, 1);
  assert.deepEqual(ephemeralPane.tabs.map((tab) => tab.id), ["eph-main-1"]);
  assert.equal(result.focusedPaneId, mainPane.id);
});

test("activateTabInPane collapses the old pane and preserves identity for no-op cases", () => {
  const withFilePane = dropTab(createLayout([t("main"), f("file-1")]), f("file-1"), "p1", "right");
  const result = activateTabInPane(withFilePane, "file-1", "p1");

  assert.equal(result.root.type, "pane");
  assert.strictEqual(activateTabInPane(result, "file-1", "p1"), result);
  assert.strictEqual(activateTabInPane(result, "missing", "p1"), result);
  assert.strictEqual(activateTabInPane(result, "file-1", "missing"), result);
});

test("focusPane changes focus; same or unknown pane returns same object", () => {
  const l = twoPanes();
  assert.equal(focusPane(l, "p1").focusedPaneId, "p1");
  assert.strictEqual(focusPane(l, "p2"), l);
  assert.strictEqual(focusPane(l, "nope"), l);
});

test("closeTab removes the ref and clamps activeIndex", () => {
  const l = createLayout([t("a"), t("b"), t("c")], "c");
  const r = closeTab(l, "c");
  const p = r.root as Pane;
  assert.deepEqual(p.tabs.map((x) => x.id), ["a", "b"]);
  assert.equal(p.activeIndex, 1);
});

test("closeTab last tab of a non-root pane collapses the split", () => {
  const r = closeTab(twoPanes(), "c");
  assert.equal(r.root.type, "pane");
  assert.equal(r.root.id, "p1");
  assert.equal(r.focusedPaneId, "p1");
});

test("closeTab last tab of the only pane leaves one empty pane", () => {
  const r = closeTab(createLayout([t("a")]), "a");
  assert.deepEqual((r.root as Pane).tabs, []);
  assert.equal(r.focusedPaneId, "p1");
});

test("closeTab keeps a three-pane nesting valid after closing the middle pane", () => {
  const l: Layout = {
    root: sp("s1", "row", pane("p1", ["a"]), sp("s2", "col", pane("p2", ["b"]), pane("p3", ["c"]))),
    focusedPaneId: "p2",
    seq: 4,
  };
  const r = closeTab(l, "b");
  const root = r.root as Split;
  assert.equal(root.id, "s1");
  assert.equal((root.a as Pane).id, "p1");
  assert.equal((root.b as Pane).id, "p3");
  assert.equal(r.focusedPaneId, "p3");
});

test("closeTab unknown id returns the same object", () => {
  const l = twoPanes();
  assert.strictEqual(closeTab(l, "nope"), l);
});

test("dropTab center moves the tab and collapses an emptied source", () => {
  const r = dropTab(twoPanes(), t("c"), "p1", "center");
  const p = r.root as Pane;
  assert.equal(r.root.type, "pane");
  assert.deepEqual(p.tabs.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(p.activeIndex, 2);
  assert.equal(r.focusedPaneId, "p1");
});

test("dropTab edges: right/bottom put the new pane in b, left/top in a, with the right dir", () => {
  const cases = [
    ["right", "row", false],
    ["bottom", "col", false],
    ["left", "row", true],
    ["top", "col", true],
  ] as const;
  for (const [zone, dir, first] of cases) {
    const r = dropTab(twoPanes(), t("c"), "p1", zone);
    const s = r.root as Split;
    assert.equal(s.dir, dir, zone);
    assert.equal(s.ratio, 0.5);
    const fresh = (first ? s.a : s.b) as Pane;
    const old = (first ? s.b : s.a) as Pane;
    assert.deepEqual(fresh.tabs.map((x) => x.id), ["c"], zone);
    assert.deepEqual(old.tabs.map((x) => x.id), ["a", "b"], zone);
    assert.equal(r.focusedPaneId, fresh.id);
  }
});

test("dropTab edge on a multi-tab pane splits it leaving the rest in the original pane", () => {
  const l = twoPanes();
  const r = dropTab(l, t("b"), "p1", "right");
  assert.equal(r.focusedPaneId, "p4");
  const found = (r.root as Split).a as Split;
  assert.equal((found.a as Pane).id, "p1");
  assert.deepEqual((found.a as Pane).tabs.map((x) => x.id), ["a"]);
  assert.deepEqual((found.b as Pane).tabs.map((x) => x.id), ["b"]);
});

test("dropTab sole tab on its own pane is unchanged; unknown target is unchanged", () => {
  const l = twoPanes();
  for (const z of ["center", "left", "right", "top", "bottom"] as const) {
    assert.strictEqual(dropTab(l, t("c"), "p2", z), l);
  }
  assert.strictEqual(dropTab(l, t("a"), "nope", "center"), l);
});

test("addEphemeral splits the parent's pane: parent in a, ephemeral in b, focus on the new pane", () => {
  const eph: PaneTabRef = { kind: "ephemeral", id: ephemeralId("c", 1), parentId: "c" };
  const l = createLayout([t("c")]);
  const r = addEphemeral(l, "c", eph, "col");
  const s = r.root as Split;
  assert.equal(s.dir, "col");
  assert.equal((s.a as Pane).tabs[0].id, "c");
  assert.equal((s.b as Pane).tabs[0].id, eph.id);
  assert.equal(r.focusedPaneId, (s.b as Pane).id);
});

test("addEphemeral from an ephemeral id splits that ephemeral's pane; unknown id unchanged", () => {
  const e1: PaneTabRef = { kind: "ephemeral", id: "eph-c-1", parentId: "c" };
  const e2: PaneTabRef = { kind: "ephemeral", id: "eph-eph-c-1-1", parentId: "eph-c-1" };
  const l1 = addEphemeral(createLayout([t("c")]), "c", e1, "row");
  const l2 = addEphemeral(l1, "eph-c-1", e2, "col");
  const outer = l2.root as Split;
  assert.equal((outer.a as Pane).tabs[0].id, "c");
  const inner = outer.b as Split;
  assert.equal(inner.dir, "col");
  assert.equal((inner.b as Pane).tabs[0].id, e2.id);
  assert.strictEqual(addEphemeral(l2, "nope", e2, "row"), l2);
});

test("reconcileLayout removes absent refs, including an ephemeral whose parent is missing", () => {
  const eph: PaneTabRef = { kind: "ephemeral", id: "eph-c-1", parentId: "c" };
  const l = addEphemeral(createLayout([t("c"), t("d")]), "c", eph, "row");
  const r = reconcileLayout(l, [t("d"), eph]);
  assert.equal(r.root.type, "pane");
  assert.deepEqual((r.root as Pane).tabs.map((x) => x.id), ["d"]);
});

test("reconcileLayout appends new tabs to the focused pane and never adds ephemerals", () => {
  const l = twoPanes();
  const eph: PaneTabRef = { kind: "ephemeral", id: "eph-x-1", parentId: "x" };
  const r = reconcileLayout(l, [t("a"), t("b"), t("c"), t("n"), eph, { kind: "file", id: "f" }]);
  const focused = (r.root as Split).b as Pane;
  assert.deepEqual(focused.tabs.map((x) => x.id), ["c", "n", "f"]);
  assert.ok(!ids(r.root).includes("eph-x-1"));
});

test("reconcileLayout drops refs from other worktrees and is idempotent by identity", () => {
  const l = twoPanes();
  const r = reconcileLayout(l, [t("c"), t("new")]);
  assert.deepEqual((r.root as Pane).tabs.map((x) => x.id), ["c", "new"]);
  assert.equal(r.focusedPaneId, "p2");
  assert.strictEqual(reconcileLayout(r, [t("c"), t("new")]), r);
});

test("pane and split ids stay unique after several operations", () => {
  let l = createLayout([t("a"), t("b"), t("c"), t("d")]);
  l = dropTab(l, t("b"), "p1", "right");
  l = dropTab(l, t("c"), "p1", "bottom");
  l = addEphemeral(l, "d", { kind: "ephemeral", id: "eph-d-1", parentId: "d" }, "row");
  l = closeTab(l, "b");
  l = dropTab(l, t("d"), "p1", "left");
  const all = ids(l.root);
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.includes(l.focusedPaneId));
});

test("dropTab center of the last, active tab onto its focused own pane returns the same object", () => {
  const l: Layout = { root: pane("p1", ["a", "b"], 1), focusedPaneId: "p1", seq: 1 };
  assert.strictEqual(dropTab(l, t("b"), "p1", "center"), l);
});

test("dropTab center of the last tab onto its own pane activates it and focuses the pane when needed", () => {
  const l: Layout = {
    root: sp("s1", "row", pane("p1", ["a", "b"], 0), pane("p2", ["c"])),
    focusedPaneId: "p2",
    seq: 3,
  };
  const r = dropTab(l, t("b"), "p1", "center");
  assert.equal(r.focusedPaneId, "p1");
  assert.equal(((r.root as Split).a as Pane).activeIndex, 1);
  assert.deepEqual(((r.root as Split).a as Pane).tabs.map((x) => x.id), ["a", "b"]);
});

const centre = (r: { x: number; y: number; w: number; h: number }) => ({
  x: r.x + r.w / 2,
  y: r.y + r.h / 2,
});

for (const dir of ["row", "col"] as const) {
  for (const ratio of [0.3, 0.5]) {
    test(`ratioFromPointer at the divider centre returns the split ratio (${dir}, ${ratio})`, () => {
      const root: Split = { ...sp("s1", dir, pane("p1", ["a"]), pane("p2", ["b"])), ratio };
      const layout: Layout = { root, focusedPaneId: "p1", seq: 2 };
      const { dividers } = computeRects(layout, { x: 10, y: 20, w: 803, h: 601 });
      const result = ratioFromPointer(dividers[0], centre(dividers[0].rect));
      assert.ok(Math.abs(result - ratio) < 0.01, `${result} vs ${ratio}`);
    });
  }
}

test("ratioFromPointer beyond the bounds yields a value resizeSplit clamps", () => {
  const root = sp("s1", "row", pane("p1", ["a"]), pane("p2", ["b"]));
  const layout: Layout = { root, focusedPaneId: "p1", seq: 2 };
  const [divider] = computeRects(layout, { x: 0, y: 0, w: 400, h: 300 }).dividers;
  const far = resizeSplit(layout, "s1", ratioFromPointer(divider, { x: 5000, y: 0 }));
  const near = resizeSplit(layout, "s1", ratioFromPointer(divider, { x: -5000, y: 0 }));
  assert.equal((far.root as Split).ratio, 1 - MIN_RATIO);
  assert.equal((near.root as Split).ratio, MIN_RATIO);
});

test("ratioFromPointer stays finite for zero-size split bounds", () => {
  const root = sp("s1", "col", pane("p1", ["a"]), pane("p2", ["b"]));
  const layout: Layout = { root, focusedPaneId: "p1", seq: 2 };
  const [divider] = computeRects(layout, { x: 0, y: 0, w: 0, h: 0 }).dividers;
  const r = ratioFromPointer(divider, { x: 3, y: 9 });
  assert.ok(Number.isFinite(r));
  const ratio = (resizeSplit(layout, "s1", r).root as Split).ratio;
  assert.ok(ratio >= MIN_RATIO && ratio <= 1 - MIN_RATIO);
});

const dropRect = { x: 0, y: 0, w: 1000, h: 600 };
for (const [x, y, zone] of [
  [500, 300, "center"],
  [10, 300, "left"],
  [990, 300, "right"],
  [500, 10, "top"],
  [500, 590, "bottom"],
  [5, 5, "left"],
  [250, 300, "center"],
] as const) {
  test(`hitTestDropZone (${x}, ${y}) on 1000x600 is ${zone}`, () => {
    assert.equal(hitTestDropZone(dropRect, { x, y }), zone);
  });
}

test("hitTestDropZone honours the rect origin", () => {
  const r = { x: 300, y: 200, w: 400, h: 400 };
  assert.equal(hitTestDropZone(r, { x: 310, y: 400 }), "left");
  assert.equal(hitTestDropZone(r, { x: 500, y: 590 }), "bottom");
  assert.equal(hitTestDropZone(r, { x: 500, y: 400 }), "center");
});

test("paneDropZone joins the pane when the point is on its tab bar", () => {
  const r = { x: 0, y: 100, w: 1000, h: 600 };
  assert.equal(paneDropZone(r, { x: 500, y: 110 }, 38), "center");
  assert.equal(paneDropZone(r, { x: 5, y: 137 }, 38), "center");
});

test("paneDropZone below the bar uses the full-rect hit test", () => {
  const r = { x: 0, y: 100, w: 1000, h: 600 };
  assert.equal(paneDropZone(r, { x: 500, y: 138 }, 38), "top");
  assert.equal(paneDropZone(r, { x: 500, y: 400 }, 38), "center");
  assert.equal(paneDropZone(r, { x: 990, y: 400 }, 38), "right");
});
