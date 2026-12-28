/**
 * Where a dragged chat or group may land, following T3 Code:
 * - chats move within and between Pinned and Active, and onto Settled;
 * - a drop between two chats of a group, or on its heading, joins the group;
 * - a drop elsewhere leaves the group, except for a chat coming back from Snoozed or Settled;
 * - a group moves as one block inside its own section;
 * - Active lists groups before single chats, so nothing lands across that line;
 * - Snoozed takes no drops;
 * - unlike T3 Code, Working chats move too: among themselves, or onto Pinned.
 */
import { planRanks, type OrderSection, type Ranked } from "./order.ts";

export type SourceSection = OrderSection | "snoozed" | "settled";

export type DragRow =
  | { type: "label"; section: OrderSection }
  | { type: "group"; key: string; section: SourceSection; group: string; collapsed: boolean }
  | { type: "thread"; key: string; section: SourceSection; group: string | null };

export type DragSource = Extract<DragRow, { type: "group" | "thread" }>;

/** `index` counts the rows left once the dragged block is lifted out. */
export type Slot = {
  index: number;
  section: OrderSection;
  group: string | null;
  /** Shares its place with the end of the source's own group; needs a pull past it. */
  past?: true;
};

export function canDrag(row: DragRow | undefined): row is DragSource {
  if (!row || row.type === "label") return false;
  return row.type === "thread" || (row.section !== "snoozed" && row.section !== "settled");
}

/** The rows a dragged one moves among: its shelf for a working chat, else the inbox. */
export function listFor(rows: readonly DragRow[], source: DragSource): DragRow[] {
  const working = source.section === "working";
  return rows.filter((row) => (working ? row.section === "working" : row.section === "pinned" || row.section === "active"));
}

/** The dragged row, and for a heading the listed rows under it. */
export function blockOf(rows: readonly DragRow[], source: DragSource): DragRow[] {
  const start = rows.indexOf(source);
  if (start < 0) return [];
  const block: DragRow[] = [source];
  if (source.type === "group") {
    for (const row of rows.slice(start + 1)) {
      if (row.type !== "thread" || row.group !== source.group) break;
      block.push(row);
    }
  }
  return block;
}

const inGroup = (row: DragRow | undefined, group: string) => row?.type === "thread" && row.group === group;

/** Every place the source can land. `rest` is its list without the dragged block. */
export function slotsFor(rest: readonly DragRow[], source: DragSource): Slot[] {
  const slots: Slot[] = [];
  const returning = source.section === "snoozed" || source.section === "settled";
  const own = source.type === "thread" ? source.group : null;
  for (let index = 1; index <= rest.length; index += 1) {
    const before = rest[index - 1]!;
    const after = rest[index];
    const section = before.section as OrderSection;
    const next = after && after.type !== "label" ? after : undefined;
    const beforeGroup = before.type === "label" ? null : before.group;
    const inside = beforeGroup !== null && inGroup(next, beforeGroup);

    if (source.type === "group") {
      if (section !== source.section || inside) continue;
      if (section === "active" && before.type === "thread" && before.group === null) continue;
      slots.push({ index, section, group: source.group });
      continue;
    }
    // The heading of a group this chat is the only listed member of: dropping there stays.
    const emptied = before.type === "group" && !inside && !before.collapsed;
    const ownEnd = beforeGroup !== null && beforeGroup === own && !inside && before.type === "thread";
    if (!returning && beforeGroup !== null && (inside || emptied || ownEnd)) {
      slots.push({ index, section, group: beforeGroup });
      if (!ownEnd && !(emptied && beforeGroup === own)) continue;
    } else if (inside) {
      continue;
    }
    // A single chat in Active goes below every group.
    if (section === "active" && next && next.group !== null) continue;
    slots.push({ index, section, group: null, ...(ownEnd || emptied ? { past: true as const } : {}) });
  }
  return slots;
}

/** Where a release would put the dragged row. Null leaves it where it was. */
export type DropTarget =
  | { kind: "slot"; slot: Slot; rest: readonly DragRow[] }
  | { kind: "join"; group: string; slot: Slot; rest: readonly DragRow[] }
  | { kind: "pin" }
  | { kind: "settle" };

/** A row left in the list, measured from the list's start with the dragged block taken out. */
export type Place = { row: DragRow; top: number; height: number };

export function slotTop(places: readonly Place[], index: number): number {
  const last = places.at(-1);
  return places[index]?.top ?? (last ? last.top + last.height : 0);
}

/** What lies under the dragged row. Every `y` is on the same scale, such as the window's. */
export function resolveDrop(input: {
  source: DragSource;
  slots: readonly Slot[];
  places: readonly Place[];
  rest: readonly DragRow[];
  point: { x: number; y: number };
  /** Top edge of the dragged row. */
  rowTop: number;
  rowHeight: number;
  /** Where the list has its gap now. */
  gap: number | null;
  frame: { left: number; right: number; list: number; shelves: number | null; settled: number | null };
  canSettle: boolean;
}): DropTarget | null {
  const { source, slots, places, rest, point, rowHeight, gap, frame } = input;
  if (point.x < frame.left - 60 || point.x > frame.right + 60) return null;
  if (frame.settled !== null && point.y >= frame.settled) {
    return source.section !== "settled" && source.type === "thread" && input.canSettle ? { kind: "settle" } : null;
  }
  const fromShelf = source.section === "snoozed" || source.section === "settled";
  if (frame.shelves !== null) {
    if (fromShelf && point.y >= frame.shelves) return null;
    if (source.section === "working" && point.y < frame.shelves) return source.type === "thread" ? { kind: "pin" } : null;
  }
  if (!fromShelf && source.type === "thread") {
    for (const [index, { row, top, height }] of places.entries()) {
      if (row.type !== "group" || !row.collapsed || row.group === source.group) continue;
      const start = frame.list + top + (gap !== null && index >= gap ? rowHeight : 0);
      if (point.y < start + 5 || point.y > start + height - 9) continue;
      const slot: Slot = { index: index + 1, section: row.section as Slot["section"], group: row.group };
      return { kind: "join", group: row.group, slot, rest };
    }
  }
  const y = input.rowTop - frame.list;
  // The section under the row decides first: between groups a single chat has no place, and it
  // must not jump to Pinned because that is nearer than the first place below the groups.
  const divider = places.find(({ row }) => row.type === "label" && row.section === "active");
  const over = divider && y > divider.top + 12 ? "active" : "pinned";
  const here = slots.filter((slot) => slot.section === over);
  let best: Slot | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const slot of here.length > 0 ? here : slots) {
    const next = Math.abs(slotTop(places, slot.index) + (slot.past ? rowHeight * 0.6 : 0) - y);
    if (next < distance) [best, distance] = [slot, next];
  }
  return best ? { kind: "slot", slot: best, rest } : null;
}

/** True when a drop there changes nothing. */
export function staysPut(rows: readonly DragRow[], source: DragSource, slot: Slot): boolean {
  return slot.section === source.section && slot.group === source.group && slot.index === rows.indexOf(source);
}

/**
 * Ranks to write for a drop. `membersOf` lists a group's chats in the target section, also the
 * ones a closed heading hides; `valueOf` is what a chat sorts by there now.
 */
export function planDropRanks(input: {
  rest: readonly DragRow[];
  source: DragSource;
  moved: readonly string[];
  slot: Slot;
  membersOf: (group: string) => readonly string[];
  valueOf: (key: string) => number;
  now: number;
}): Map<string, number> {
  const { rest, source, slot, membersOf, now } = input;
  const moved = new Set(input.moved);
  // A group sits at its first chat. When that chat leaves the front, the next one takes its
  // place in the order, so the group itself stays where it was.
  const heirs = new Map<string, number>();
  if (source.type === "thread" && source.group !== null && source.section === slot.section) {
    const members = membersOf(source.group);
    const landsFirst =
      slot.group === source.group && rest[slot.index - 1]?.type === "group";
    if (members[0] === source.key && members[1] && !landsFirst) {
      heirs.set(members[1], input.valueOf(source.key));
    }
  }
  const ranked = (key: string): Ranked => ({ key, value: heirs.get(key) ?? input.valueOf(key) });
  const lead = (group: string) => membersOf(group).find((key) => !moved.has(key));

  const units: { row: DragRow; index: number; lead: string }[] = [];
  rest.forEach((row, index) => {
    if (row.type === "label" || row.section !== slot.section) return;
    const key = row.type === "group" ? lead(row.group) : row.group === null ? row.key : undefined;
    if (key) units.push({ row, index, lead: key });
  });

  const block = input.moved.map((key) => ({ key, value: 0 }));
  let rows: Ranked[];
  if (source.type === "thread" && slot.group !== null) {
    const members = membersOf(slot.group).filter((key) => !moved.has(key));
    const before = rest[slot.index - 1];
    const at = before?.type === "thread" ? members.indexOf(before.key) + 1 : 0;
    const unit = units.findIndex(({ row }) => row.type === "group" && row.group === slot.group);
    const prior = unit > 0 ? units[unit - 1] : undefined;
    // In Active a group is only compared with groups, in Pinned with everything.
    const bound = at === 0 && prior && prior.row.type !== "label" ? [ranked(prior.lead)] : [];
    rows = [...bound, ...members.slice(0, at).map(ranked), ...block, ...members.slice(at).map(ranked)];
  } else {
    const peers =
      slot.section === "active"
        ? units.filter(({ row }) => (row.type === "group") === (source.type === "group"))
        : units;
    const at = peers.filter(({ index }) => index < slot.index).length;
    const line = peers.map((unit) => ranked(unit.lead));
    rows = [...line.slice(0, at), ...block, ...line.slice(at)];
  }
  return new Map([...heirs, ...planRanks(rows, moved, now)]);
}
