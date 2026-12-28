/// <reference lib="dom" />
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Platform, type View } from "react-native";
import {
  blockOf, canDrag, listFor, resolveDrop, slotsFor, slotTop, staysPut,
  type DragRow, type DragSource, type DropTarget, type Place, type Slot,
} from "../shared/drop";

export type DragView = {
  source: DragSource;
  section: Slot["section"] | "settled" | null;
  /** The group the row would be in. */
  group: string | null;
};

/** The section and group a drop there gives the row. */
export function whereIs(target: DropTarget | null): Pick<DragView, "section" | "group"> {
  if (!target) return { section: null, group: null };
  if (target.kind === "pin") return { section: "pinned", group: null };
  if (target.kind === "settle") return { section: "settled", group: null };
  return { section: target.slot.section, group: target.slot.group };
}

const DRAG_DISTANCE = 6;
const EDGE = 40;
const MOVE = "transform 150ms cubic-bezier(0.2, 0, 0, 1)";

type Measured = Place & { node: HTMLElement; shift: number };

export type DragConfig = {
  /** Every listed row, top to bottom. The inbox comes first, then the shelves. */
  rows: readonly DragRow[];
  canSettle: (source: DragSource) => boolean;
  verbFor: (source: DragSource, target: DropTarget) => string | null;
  onDrop: (source: DragSource, target: DropTarget) => void;
};

/**
 * Drag and drop for the sidebar on web, with T3 Code's behavior: the row lifts after 6px, follows
 * the pointer, and the rows around it part to show where it lands. Escape cancels. Touch has its
 * own way in touch-drag.tsx.
 */
export function useRowDrag(root: RefObject<View | null>, enabled: boolean, latest: RefObject<DragConfig>) {
  const [view, setView] = useState<DragView | null>(null);
  const dragging = useRef(false);
  const session = useRef<{ measure: () => void; clear: () => void } | null>(null);
  const active = view !== null;

  // The section labels are on screen now, and after the drop the new order is: both need to
  // happen before the browser paints.
  useLayoutEffect(() => {
    if (!active) return;
    session.current?.measure();
    return () => {
      session.current?.clear();
      session.current = null;
      dragging.current = false;
    };
  }, [active]);

  useEffect(() => {
    if (Platform.OS !== "web" || !enabled) return;
    const host = root.current as unknown as HTMLElement | null;
    if (!host) return;
    let stop: (() => void) | null = null;

    const press = (down: PointerEvent) => {
      if (down.button !== 0 || !down.isPrimary || down.pointerType === "touch" || dragging.current) return;
      const handle = (down.target as Element | null)?.closest?.<HTMLElement>("[data-t3-drag]");
      const key = handle?.dataset.t3Row;
      const source = latest.current.rows.find((row) => row.type !== "label" && row.key === key);
      if (!handle || !canDrag(source)) return;
      stop?.();
      stop = track(host, down, source);
    };

    const track = (host: HTMLElement, down: PointerEvent, source: DragSource) => {
      const doc = host.ownerDocument;
      const find = (selector: string) => host.querySelector<HTMLElement>(selector);
      const nodeOf = (row: DragRow) =>
        find(row.type === "label" ? `[data-t3-row="label:${row.section}"]` : `[data-t3-row="${CSS.escape(row.key)}"]`);
      const point = { x: down.clientX, y: down.clientY };
      let phase: "pending" | "dragging" | "landing" = "pending";
      let ghost: HTMLElement | null = null;
      let verb: HTMLElement | null = null;
      let home = { left: 0, top: 0 };
      let scroller: HTMLElement | null = null;
      let scrolledBy = 0;
      let measured: Measured[] = [];
      let blockHeight = 0;
      let slots: Slot[] = [];
      let target: DropTarget | null = null;
      let frame = 0;
      let gap: number | null = null;
      let rows: DragRow[] = [];
      let block: DragRow[] = [];
      let rest: DragRow[] = [];

      // The release of a drag also clicks, after Escape maybe much later. The next press is a new one.
      const suppressClick = (event: Event) => {
        event.stopPropagation();
        event.preventDefault();
        allowClick();
      };
      const allowClick = () => {
        doc.removeEventListener("click", suppressClick, true);
        doc.removeEventListener("pointerdown", allowClick, true);
      };
      const lift = () => {
        phase = "dragging";
        dragging.current = true;
        doc.addEventListener("click", suppressClick, true);
        doc.addEventListener("pointerdown", allowClick, true);
        scroller = find(`[data-testid="${source.section === "working" ? "t3-sidebar-shelf-working" : "t3-sidebar-scroll"}"]`);
        // The browser would scroll for the section labels too, on top of `measure`.
        if (scroller) scroller.style.setProperty("overflow-anchor", "none");
        doc.getSelection()?.removeAllRanges();
        rows = listFor(latest.current.rows, source);
        block = blockOf(latest.current.rows, source);
        rest = rows.filter((row) => !block.includes(row));
        slots = slotsFor(rest, source);
        const nodes = block.map(nodeOf).filter((node): node is HTMLElement => node !== null);
        const box = nodes[0]!.getBoundingClientRect();
        home = { left: box.left, top: box.top };
        ghost = doc.createElement("div");
        ghost.dataset.testid = "t3-sidebar-drag-ghost";
        for (const node of nodes) {
          const copy = node.cloneNode(true) as HTMLElement;
          copy.removeAttribute("data-t3-row");
          copy.style.transform = "none";
          copy
            .querySelectorAll('[data-testid^="t3-sidebar-snooze-"], [data-testid^="t3-sidebar-primary-"]')
            .forEach((part) => part.remove());
          copy
            .querySelectorAll<HTMLElement>('[data-testid^="t3-sidebar-row-"]')
            .forEach((part) => part.style.setProperty("opacity", "1", "important"));
          copy.querySelectorAll("[data-testid]").forEach((part) => part.removeAttribute("data-testid"));
          ghost.append(copy);
        }
        const surface = getComputedStyle(host).backgroundColor;
        Object.assign(ghost.style, {
          position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`,
          zIndex: "9999", pointerEvents: "none", borderRadius: "6px", overflow: "hidden",
          backgroundColor: surface, backgroundImage: "linear-gradient(#8882, #8882)",
          boxShadow: "0 10px 24px #0007, 0 0 0 1px #8884",
        });
        verb = doc.createElement("div");
        verb.dataset.testid = "t3-sidebar-drag-verb";
        Object.assign(verb.style, {
          position: "absolute", top: "6px", right: "8px", padding: "0 7px", height: "20px",
          font: "500 12px/20px system-ui, sans-serif", borderRadius: "5px", display: "none",
          maxWidth: "70%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          backgroundColor: "#426ae9", color: "#fff",
        });
        ghost.append(verb);
        doc.body.append(ghost);
        host.style.pointerEvents = "none";
        doc.body.style.cursor = "grabbing";
        session.current = { measure, clear };
        setView({ source, section: source.section === "snoozed" || source.section === "settled" ? null : source.section, group: null });
      };

      const measure = () => {
        if (!scroller) return;
        // The labels push the list down; scroll by as much, so it does not jump.
        const labels = source.section === "pinned" ? 24 : source.section === "active" ? 48 : 0;
        const start = scroller.scrollTop;
        scroller.scrollTop = start + labels;
        scrolledBy = scroller.scrollTop - start;
        const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
        const all = rows.flatMap((row) => {
          const node = nodeOf(row);
          return node ? [{ row, node }] : [];
        });
        const boxes = all.map(({ node }) => node.getBoundingClientRect());
        const tops = boxes.map((box) => box.top - origin);
        const end = tops.length ? tops.at(-1)! + boxes.at(-1)!.height + 4 : 0;
        const first = all.findIndex(({ row }) => block.includes(row));
        const count = all.filter(({ row }) => block.includes(row)).length;
        const card = all.find(({ row }) => row.type === "thread" && row.group === null);
        blockHeight =
          first >= 0
            ? (tops[first + count] ?? end) - tops[first]!
            : (card?.node.getBoundingClientRect().height ?? 78) + 4;
        measured = [];
        all.forEach(({ row, node }, index) => {
          if (block.includes(row)) {
            node.style.visibility = "hidden";
            return;
          }
          const shift = first >= 0 && index > first ? -blockHeight : 0;
          measured.push({ row, node, top: tops[index]! + shift, height: (tops[index + 1] ?? end) - tops[index]!, shift });
        });
        if (first < 0) for (const row of block) nodeOf(row)?.style.setProperty("opacity", "0.35");
        // Start from where the rows already are, then animate from there on.
        apply(first >= 0 ? first : null);
        requestAnimationFrame(() => {
          for (const item of measured) item.node.style.transition = MOVE;
        });
        update();
        frame = requestAnimationFrame(autoScroll);
      };

      /** Opens a gap at `index`, or closes the list when the row is on its way out. */
      const apply = (index: number | null) => {
        gap = index;
        measured.forEach((item, at) => {
          const y = item.shift + (index !== null && at >= index ? blockHeight : 0);
          item.node.style.transform = y ? `translateY(${y}px)` : "";
        });
      };

      const resolve = (): DropTarget | null => {
        if (!scroller || !ghost) return null;
        const bounds = host.getBoundingClientRect();
        const topOf = (id: string) => find(`[data-testid="${id}"]`)?.getBoundingClientRect().top ?? null;
        return resolveDrop({
          source, slots, places: measured, rest, point, gap,
          rowTop: ghost.getBoundingClientRect().top,
          rowHeight: blockHeight,
          frame: {
            left: bounds.left,
            right: bounds.right,
            list: scroller.getBoundingClientRect().top - scroller.scrollTop,
            shelves: topOf("t3-sidebar-shelves"),
            settled: topOf("t3-sidebar-section-settled"),
          },
          canSettle: latest.current.canSettle(source),
        });
      };

      const update = () => {
        if (!ghost || phase !== "dragging") return;
        ghost.style.transform = `translate(${(point.x - down.clientX) * 0.15}px, ${point.y - down.clientY}px)`;
        const next = resolve();
        target = next;
        const homeIndex = rows.indexOf(source);
        // Joining a closed group opens no gap: the heading lights up instead.
        if (next?.kind !== "join") apply(next?.kind === "slot" ? next.slot.index : next ? null : homeIndex >= 0 ? homeIndex : null);
        const text = next ? latest.current.verbFor(source, next) : null;
        if (verb) {
          verb.textContent = text ?? "";
          verb.style.display = text ? "block" : "none";
        }
        const { section, group } = whereIs(next);
        setView((current) =>
          current && (current.section !== section || current.group !== group) ? { ...current, section, group } : current,
        );
      };

      const autoScroll = () => {
        if (phase !== "dragging") return;
        frame = requestAnimationFrame(autoScroll);
        if (!scroller) return;
        const box = scroller.getBoundingClientRect();
        if (point.y > box.bottom || point.y < box.top - EDGE) return;
        const speed =
          point.y < box.top + EDGE ? point.y - box.top - EDGE : point.y > box.bottom - EDGE ? point.y - box.bottom + EDGE : 0;
        if (!speed) return;
        const before = scroller.scrollTop;
        scroller.scrollTop += speed / 4;
        if (scroller.scrollTop !== before) update();
      };

      const move = (event: PointerEvent) => {
        if (phase === "landing" || event.pointerId !== down.pointerId) return;
        point.x = event.clientX;
        point.y = event.clientY;
        if (phase === "pending") {
          if ((event.buttons & 1) === 0) return end();
          if (Math.hypot(point.x - down.clientX, point.y - down.clientY) <= DRAG_DISTANCE) return;
          return lift();
        }
        event.preventDefault();
        if ((event.buttons & 1) === 0) return release(false);
        update();
      };
      const release = (cancelled: boolean) => {
        if (phase === "pending") return end();
        if (phase === "landing") return;
        phase = "landing";
        cancelAnimationFrame(frame);
        const drop =
          cancelled || !target || (target.kind === "slot" && staysPut(rows, source, target.slot)) ? null : target;
        let top = home.top;
        if (scroller) {
          const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
          if (drop?.kind === "slot") top = origin + slotTop(measured, drop.slot.index);
          else if (drop?.kind === "join") top = measured[drop.slot.index - 1]!.node.getBoundingClientRect().top;
          else if (drop?.kind === "settle") top = find('[data-testid="t3-sidebar-section-settled"]')!.getBoundingClientRect().top;
          else if (drop?.kind === "pin") top = find('[data-testid="t3-sidebar-scroll"]')!.getBoundingClientRect().top;
          else if (rows.includes(source)) top = origin + slotTop(measured, rows.indexOf(source));
        }
        if (!drop) apply(rows.includes(source) ? rows.indexOf(source) : null);
        if (ghost) {
          ghost.style.transition = `${MOVE}, opacity 150ms ease`;
          ghost.style.transform = `translate(0px, ${top - home.top}px)`;
          if (drop && drop.kind !== "slot") ghost.style.opacity = "0";
        }
        setTimeout(() => {
          if (drop) latest.current.onDrop(source, drop);
          // The new order reaches the list in the next task; both land in one paint.
          setTimeout(end, 16);
        }, 150);
      };
      const up = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId) return;
        point.x = event.clientX;
        point.y = event.clientY;
        if (phase === "dragging") update();
        release(false);
      };
      const cancel = () => release(true);
      const keydown = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || phase !== "dragging") return;
        event.preventDefault();
        event.stopPropagation();
        release(true);
      };

      const clear = () => {
        for (const item of measured) {
          item.node.style.transition = "";
          item.node.style.transform = "";
        }
        for (const row of block) {
          const node = nodeOf(row);
          node?.style.removeProperty("visibility");
          node?.style.removeProperty("opacity");
        }
        if (scroller && scrolledBy) scroller.scrollTop -= scrolledBy;
        requestAnimationFrame(() => scroller?.style.removeProperty("overflow-anchor"));
        ghost?.remove();
        host.style.pointerEvents = "";
        doc.body.style.cursor = "";
      };
      const listeners = [
        ["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["keydown", keydown],
      ] as const;
      for (const [name, listener] of listeners) doc.addEventListener(name, listener as EventListener, true);
      const view = doc.defaultView;
      view?.addEventListener("blur", cancel);
      const end = () => {
        for (const [name, listener] of listeners) doc.removeEventListener(name, listener as EventListener, true);
        view?.removeEventListener("blur", cancel);
        cancelAnimationFrame(frame);
        stop = null;
        setView(null);
      };
      return end;
    };

    host.addEventListener("pointerdown", press);
    return () => {
      host.removeEventListener("pointerdown", press);
      stop?.();
    };
  }, [enabled, latest, root]);

  /** A slow drag can outlast the long press that opens the menu. */
  const isDragging = useCallback(() => dragging.current, []);
  return { view, isDragging };
}
