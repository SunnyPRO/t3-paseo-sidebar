import test from "node:test";
import assert from "node:assert/strict";
import { blockOf, canDrag, listFor, planDropRanks, resolveDrop, slotsFor, staysPut, type DragRow, type DragSource } from "../shared/drop.ts";
import { orderValue, parseOrder, planRanks } from "../shared/order.ts";

const label = (section: "pinned" | "active"): DragRow => ({ type: "label", section });
const chat = (key: string, section: any = "active", group: string | null = null) =>
  ({ type: "thread", key, section, group }) as DragSource;
const heading = (group: string, section: any = "active", collapsed = false) =>
  ({ type: "group", key: `group:${section}:${group}`, section, group, collapsed }) as DragSource;

// Pinned: p. Active: group G (g1, g2), closed group C, then a and b.
const p = chat("p", "pinned");
const g1 = chat("g1", "active", "G");
const g2 = chat("g2", "active", "G");
const a = chat("a");
const b = chat("b");
const G = heading("G");
const C = heading("C", "active", true);
const rows: DragRow[] = [label("pinned"), p, label("active"), G, g1, g2, C, a, b];
const without = (source: DragSource) => rows.filter((row) => !blockOf(rows, source).includes(row));
const show = (source: DragSource) => slotsFor(without(source), source).map((s) => `${s.index}:${s.section}:${s.group ?? "-"}`);

test("a single chat lands in Pinned, in an open group, or below every group", () => {
  assert.deepEqual(show(a), ["1:pinned:-", "2:pinned:-", "4:active:G", "5:active:G", "7:active:-", "8:active:-"]);
});

test("the last chat of a group can stay last or leave", () => {
  const slots = slotsFor(without(g2), g2);
  assert.ok(slots.some((s) => s.index === 5 && s.group === "G"));
  const only = [label("pinned"), label("active"), G, g1, g2] as DragRow[];
  const out = slotsFor(only.filter((row) => row !== g2), g2).filter((s) => s.section === "active" && s.group === null);
  assert.deepEqual(out, [{ index: 4, section: "active", group: null, past: true }]);
});

test("a group moves as a block among the groups of its section", () => {
  assert.deepEqual(blockOf(rows, G).map((row) => (row as DragSource).key), ["group:active:G", "g1", "g2"]);
  assert.deepEqual(show(G), ["3:active:G", "4:active:G"]);
});

test("parked groups stay, a drop on its own place does nothing", () => {
  assert.equal(canDrag(heading("G", "settled")), false);
  assert.equal(canDrag(chat("s", "settled")), true);
  assert.equal(staysPut(rows, a, { index: 7, section: "active", group: null }), true);
  assert.equal(staysPut(rows, a, { index: 8, section: "active", group: null }), false);
});

test("a chat from a shelf keeps its group, so it only takes places outside groups", () => {
  const s = chat("s", "settled", "G");
  assert.ok(slotsFor(rows, s).every((slot) => slot.group === null));
});

const values: Record<string, number> = { p: 900, g1: 800, g2: 700, c1: 750, a: 600, b: 500 };
const members: Record<string, string[]> = { G: ["g1", "g2"], C: ["c1"] };
const plan = (source: DragSource, moved: string[], index: number, group: string | null, section: any = "active") =>
  planDropRanks({
    rest: without(source), source, moved, slot: { index, section, group },
    membersOf: (id) => members[id] ?? [], valueOf: (key) => values[key]!, now: 1000,
  });

test("drop ranks write only what moved and land between the neighbors", () => {
  const down = plan(a, ["a"], 8, null);
  assert.deepEqual([...down.keys()], ["a"]);
  assert.ok(down.get("a")! < values.b!);
  const join = plan(a, ["a"], 5, "G");
  assert.ok(join.get("a")! < values.g1! && join.get("a")! > values.g2!);
  const block = plan(G, ["g1", "g2"], 4, "G");
  assert.ok(block.get("g1")! < values.c1! && block.get("g1")! > block.get("g2")!);
});

test("a group keeps its place when its first chat leaves", () => {
  const out = plan(g1, ["g1"], 8, null);
  assert.equal(out.get("g2"), values.g1);
});

test("planRanks makes room when neighbors tie", () => {
  const ranks = planRanks([{ key: "x", value: 5 }, { key: "m", value: 0 }, { key: "y", value: 5 }], new Set(["m"]), 0);
  assert.ok(ranks.get("x")! > ranks.get("m")! && ranks.get("m")! > 5);
});

test("a dragged place holds until something new happens", () => {
  const order = parseOrder({ "t3-sidebar.order": { section: "active", rank: 42, at: 100 } });
  assert.equal(orderValue(order, "active", 90, 90), 42);
  assert.equal(orderValue(order, "active", 110, 110), 110);
  assert.equal(orderValue(order, "pinned", 90, 90), 90);
  for (const bad of [null, {}, { section: "settled", rank: 1, at: 1 }, { section: "active", rank: NaN, at: 1 }]) {
    assert.equal(parseOrder({ "t3-sidebar.order": bad }), null);
  }
});

test("working chats move among themselves, or onto Pinned", () => {
  const [w1, w2] = [chat("w1", "working"), chat("w2", "working")];
  const all = [...rows, { type: "label", section: "working" }, w1, w2] as DragRow[];
  assert.equal(canDrag(w1), true);
  const list = listFor(all, w1);
  assert.equal(list.length, 3);
  const rest = list.filter((row) => row !== w1);
  const slots = slotsFor(rest, w1);
  assert.deepEqual(slots.map((s) => `${s.index}:${s.section}`), ["1:working", "2:working"]);
  const at = (y: number) =>
    resolveDrop({
      source: w1, slots, rest, rowTop: y, rowHeight: 80, gap: 0, point: { x: 50, y }, canSettle: false,
      places: [{ row: rest[0]!, top: 0, height: 0 }, { row: w2, top: 0, height: 80 }],
      frame: { left: 0, right: 300, list: 500, shelves: 480, settled: 700 },
    });
  assert.deepEqual(at(200), { kind: "pin" });
  assert.equal(at(720), null);
  const below = at(590);
  assert.equal(below?.kind === "slot" && below.slot.index, 2);
  assert.equal(orderValue(parseOrder({ "t3-sidebar.order": { section: "working", rank: 5, at: 9 } }), "working", 90, 8), 5);
});
