import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIVIDER,
  MIN_RATIO,
  computeRects,
  createLayout,
  ephemeralId,
  placeTabs,
  resizeSplit,
  type Layout,
  type Pane,
  type Split,
} from "../src/lib/layout-logic.ts";

const t = (id: string) => ({ kind: "terminal" as const, id });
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
