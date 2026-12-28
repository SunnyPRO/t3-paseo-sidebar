/**
 * Manual order from dragging. A dragged chat stores a rank on the same scale as the value its
 * section sorts by (milliseconds, highest first), so it can sit between two chats that were
 * never moved. Only the chats a drop has to move are written.
 */
export const ORDER_KEY = "t3-sidebar.order";

export type OrderSection = "pinned" | "active" | "working";
export type Order = { section: OrderSection; rank: number; at: number };
export type Ranked = { key: string; value: number };

const STEP = 1000;
/** Below this gap repeated halving would run out of precision, so rows above make room. */
const MIN_GAP = 0.01;

export function parseOrder(metadata?: Readonly<Record<string, unknown>> | null): Order | null {
  const raw = metadata?.[ORDER_KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const { section, rank, at } = raw as Record<string, unknown>;
  if (section !== "pinned" && section !== "active" && section !== "working") return null;
  if (typeof rank !== "number" || !Number.isFinite(rank)) return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  return { section, rank, at };
}

/**
 * What a chat sorts by. In Active a place holds until the chat has something new, which brings
 * it back to the top; in Working until you send the chat something; in Pinned until it is pinned again.
 */
export function orderValue(
  order: Order | null,
  section: OrderSection,
  natural: number,
  changedAt: number,
): number {
  return order && order.section === section && changedAt <= order.at ? order.rank : natural;
}

/**
 * Ranks that put `moved` where `rows` shows them. `rows` is the wanted order, highest first, and
 * the moved rows are next to each other in it. Rows above are lifted only when there is no gap.
 */
export function planRanks(rows: readonly Ranked[], moved: ReadonlySet<string>, now: number): Map<string, number> {
  const ranks = new Map<string, number>();
  const first = rows.findIndex((row) => moved.has(row.key));
  if (first < 0) return ranks;
  let last = first;
  while (rows[last + 1] && moved.has(rows[last + 1]!.key)) last += 1;
  const count = last - first + 1;
  const above = rows[first - 1]?.value ?? null;
  const below = rows[last + 1]?.value ?? null;

  if (above === null || below === null || (above - below) / (count + 1) >= MIN_GAP) {
    for (let index = 0; index < count; index += 1) {
      ranks.set(
        rows[first + index]!.key,
        above !== null && below !== null
          ? above - ((above - below) / (count + 1)) * (index + 1)
          : above !== null
            ? above - STEP * (index + 1)
            : (below ?? now) + STEP * (count - index),
      );
    }
    return ranks;
  }
  let floor = below;
  for (let index = last; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (!moved.has(row.key) && row.value > floor) break;
    floor += 1;
    ranks.set(row.key, floor);
  }
  return ranks;
}
