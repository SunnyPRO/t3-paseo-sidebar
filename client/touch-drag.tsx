/// <reference lib="dom" />
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Dimensions, Easing, Platform, View, type GestureResponderEvent, type ScrollView, type ViewProps, type ViewStyle } from "react-native";
import { Text } from "./text";
import {
  blockOf, canDrag, listFor, resolveDrop, slotsFor, slotTop, staysPut,
  type DragRow, type DragSource, type DropTarget, type Place, type Slot,
} from "../shared/drop";
import { whereIs, type DragConfig, type DragView } from "./drag";
import { Icon } from "@getpaseo/plugin/client/ui";
import { tick } from "./haptics";
import { webData } from "./ui";

/**
 * Dragging with a finger, on phones in the browser and in the iOS and Android apps. Holding a row
 * lifts it and shows its details; moving then drags it, and letting go without moving opens its menu.
 * Swiping a row to the right settles it. To the left is Paseo's own swipe, which closes the sidebar. Built from React
 * Native parts only, with the same landing rules as the mouse drag in drag.ts.
 */

/** Parts of the sidebar the drag measures, besides the rows. */
export type Landmark = "inbox" | "working" | "shelves" | "settled";
const landmark = (name: Landmark | `${Landmark}-list`) => `@${name}`;

/** What swiping a row to the right does. */
export type Swipe = {
  verb: string;
  icon: string;
  color: string;
  /** It cannot be done now: the row holds back, and `run` tells why. */
  blocked: boolean;
  run: () => void;
};
type Part = {
  node: View | null; shift: Animated.Value; opacity: Animated.Value; slide: Animated.Value;
  /** Draws the strip beside the row: hidden, following the finger, or far enough to act. */
  show?: (state: SwipeState) => void;
};
type SwipeState = "off" | "pulled" | "armed";
type Api = {
  part: (key: string) => Part;
  /** A long press on a row. `menu` opens its menu. */
  press: (key: string, event: GestureResponderEvent, menu: () => void) => void;
  /** A finger came down on a row that can be swiped. */
  touch: (part: Part, event: GestureResponderEvent, swipe: Swipe) => void;
  /** The finger left the row. */
  letGo: () => void;
};
export const TouchDragContext = createContext<Api | null>(null);

/** A row or heading that can move aside. It carries the keys both ways of dragging look for. */
export function DragBox({
  rowKey,
  draggable = false,
  style,
  children,
  boxRef,
  swipe,
  ...rest
}: { rowKey: string; draggable?: boolean; swipe?: Swipe; boxRef?: RefObject<View | null>; style?: ViewStyle; children: ReactNode } & ViewProps) {
  const api = useContext(TouchDragContext);
  const part = api?.part(rowKey);
  const [pulled, setPulled] = useState<SwipeState>("off");
  const ref = useCallback(
    (node: View | null) => {
      if (part) {
        part.node = node;
        part.show = node ? setPulled : undefined;
      }
      if (boxRef) boxRef.current = node;
    },
    [boxRef, part],
  );
  const data = webData({ t3Row: rowKey, ...(draggable ? { t3Drag: "" } : {}) });
  if (!part) return <View ref={ref} {...rest} {...data} style={style}>{children}</View>;
  return (
    <Animated.View
      ref={ref}
      collapsable={false}
      onTouchStart={swipe ? (event) => api!.touch(part, event, swipe) : undefined}
      {...rest}
      {...data}
      style={[style, { opacity: part.opacity, transform: [{ translateY: part.shift }, { translateX: part.slide }] }]}
    >
      {swipe && pulled !== "off" ? (
        // Left of the row, out of sight until the row moves over.
        <View
          testID="t3-sidebar-swipe"
          pointerEvents="none"
          style={{
            position: "absolute", top: 0, bottom: 0, right: "100%", width: "100%", paddingRight: 14, borderRadius: 8,
            flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6,
            backgroundColor: pulled === "armed" ? swipe.color : "rgba(127,127,127,0.28)",
          }}
        >
          <Icon name={swipe.icon} size={18} color={pulled === "armed" ? "#ffffff" : "#8b8b8b"} />
          <Text style={{ color: pulled === "armed" ? "#ffffff" : "#8b8b8b", fontSize: 14, fontWeight: "600" }}>{swipe.verb}</Text>
        </View>
      ) : null}
      {children}
    </Animated.View>
  );
}

/** Marks a part of the sidebar that a drag measures. */
export function DragLandmark({ name, list = false, children, ...rest }: { name: Landmark; list?: boolean; children?: ReactNode } & ViewProps) {
  const part = useContext(TouchDragContext)?.part(landmark(list ? `${name}-list` : name));
  const ref = useCallback((node: View | null) => void (part && (part.node = node)), [part]);
  return <View ref={ref} collapsable={false} {...rest}>{children}</View>;
}

/** A list the drag can scroll. */
export type Scroller = { view: RefObject<ScrollView | null>; offset: RefObject<number> };

export type TouchView = DragView & {
  /** Where the lifted row starts, inside the sidebar. */
  home: { left: number; top: number; width: number };
  verb: string | null;
  x: Animated.Value;
  y: Animated.Value;
  opacity: Animated.Value;
};

type Box = { x: number; y: number; width: number; height: number };
/** The chat held by a finger that has not moved, and where it is on the screen. */
export type Peek = { key: string; root: Box; row: Box };
const measure = (node: View | null | undefined) =>
  new Promise<Box | null>((resolve) => {
    if (!node) return resolve(null);
    node.measure((_x, _y, width, height, x, y) => resolve(Number.isFinite(y) ? { x, y, width, height } : null));
  });
const pointOf = (event: GestureResponderEvent) => {
  const native = event.nativeEvent;
  const touch = native.touches?.[0] ?? native.changedTouches?.[0] ?? native;
  return { x: touch.pageX, y: touch.pageY };
};
const glide = (value: Animated.Value, toValue: number) =>
  Animated.timing(value, { toValue, duration: 150, easing: Easing.bezier(0.2, 0, 0, 1), useNativeDriver: Platform.OS !== "web" });

const DISTANCE = 6;
const EDGE = 48;
/** A swipe starts here, and acts from ARM on. */
const SWIPE = 12;
const ARM = 96;

type Session = {
  phase: "held" | "dragging" | "landing";
  /** Rows cannot be sorted now, so moving does nothing. */
  fixed: boolean;
  source: DragSource;
  menu: () => void;
  start: { x: number; y: number };
  point: { x: number; y: number };
  home: Promise<(Box | null)[]>;
  /** Set once the drag has started and everything is measured. */
  live: {
    rows: DragRow[]; block: DragRow[]; rest: DragRow[]; slots: Slot[]; places: Place[];
    rowHeight: number; gap: number | null; home: Box; root: Box; inbox: Box; frame: Box;
    shelves: number | null; settled: number | null; maxOffset: number;
    /** How far the inbox was scrolled when measured, if the shelves scroll with it. */
    shelvesFrom: number | null;
  } | null;
  view: TouchView | null;
  target: DropTarget | null;
  timer: number;
};

export function useTouchDrag(
  root: RefObject<View | null>,
  enabled: boolean,
  config: RefObject<DragConfig>,
  scrollers: { inbox: Scroller; working: Scroller },
  /** The shelves stand still under the inbox. Otherwise they scroll with it. */
  docked: boolean,
  /** Rows can be swiped. Not while a tap selects chats. */
  swipeable: boolean,
) {
  const [view, setView] = useState<TouchView | null>(null);
  /** A row is lifted or in the air, so the lists must not scroll by themselves. */
  const [held, setHeld] = useState(false);
  const [peek, setPeek] = useState<Peek | null>(null);
  const parts = useRef(new Map<string, Part>());
  const session = useRef<Session | null>(null);
  const allowed = useRef(enabled);
  allowed.current = enabled;
  const swiping = useRef<{ part: Part; swipe: Swipe; start: { x: number; y: number }; state: SwipeState; phase: "touched" | "moving" | "leaving" } | null>(null);
  const canSwipe = useRef(swipeable);
  canSwipe.current = swipeable;
  const lists = useRef(scrollers);
  lists.current = scrollers;

  const part = useCallback((key: string) => {
    let found = parts.current.get(key);
    if (!found) parts.current.set(key, (found = { node: null, shift: new Animated.Value(0), opacity: new Animated.Value(1), slide: new Animated.Value(0) }));
    return found;
  }, []);
  const partOf = useCallback((row: DragRow) => part(row.type === "label" ? `label:${row.section}` : row.key), [part]);
  const scrollerOf = (source: DragSource) => lists.current[source.section === "working" ? "working" : "inbox"];

  const end = useCallback(() => {
    const s = session.current;
    if (s) cancelAnimationFrame(s.timer);
    session.current = null;
    setHeld(false);
    setPeek(null);
    setView(null);
  }, []);
  useEffect(() => end, [end]);

  const api = useMemo<Api>(
    () => ({
      part,
      press(key, event, menu) {
        const rows = config.current.rows;
        const source = rows.find((row) => row.type !== "label" && row.key === key);
        // A mouse in a narrow window drags at once, without a long press.
        const mouse = Platform.OS === "web" && !event.nativeEvent.touches;
        if (swiping.current && swiping.current.phase !== "touched") return;
        if (mouse || session.current) return menu();
        tick();
        if (!canDrag(source)) return menu();
        const start = pointOf(event);
        const s: Session = {
          phase: "held", fixed: !allowed.current, source, menu, start, point: start, live: null, view: null, target: null, timer: 0,
          home: Promise.all([measure(root.current), ...blockOf(rows, source).map((row) => measure(partOf(row).node))]),
        };
        session.current = s;
        setHeld(true);
        if (source.type !== "thread") return;
        void s.home.then(([rootBox, row]) => {
          if (session.current === s && s.phase === "held" && rootBox && row) setPeek({ key, root: rootBox, row });
        });
      },
      touch(at, event, swipe) {
        if (swiping.current && swiping.current.phase !== "touched") return;
        const alone = canSwipe.current && !session.current && event.nativeEvent.touches.length === 1;
        swiping.current = alone ? { part: at, swipe, start: pointOf(event), state: "off", phase: "touched" } : null;
      },
      letGo() {
        const s = session.current;
        if (s?.phase !== "held") return;
        end();
        s.menu();
      },
    }),
    [config, end, part, partOf, root],
  );

  /** Opens a gap at `index`, or closes the list when the row is on its way out. */
  const apply = (s: Session, index: number | null, still = false) => {
    const live = s.live!;
    const before = live.gap;
    live.gap = index;
    const inList = live.rows.includes(s.source);
    const first = live.rows.indexOf(s.source);
    live.places.forEach(({ row }, at) => {
      const own = inList && at >= first ? -live.rowHeight : 0;
      const y = own + (index !== null && at >= index ? live.rowHeight : 0);
      const { shift } = partOf(row);
      if (still) shift.setValue(y);
      else if (index !== before) glide(shift, y).start();
    });
  };

  const shelfShift = (live: NonNullable<Session["live"]>) =>
    live.shelvesFrom === null ? 0 : live.shelvesFrom - lists.current.inbox.offset.current;

  const update = (s: Session) => {
    if (!s.live || !s.view || s.phase !== "dragging") return;
    const { live } = s;
    const dy = s.point.y - s.start.y;
    s.view.x.setValue((s.point.x - s.start.x) * 0.15);
    s.view.y.setValue(dy);
    const next = resolveDrop({
      source: s.source, slots: live.slots, places: live.places, rest: live.rest, point: s.point,
      rowTop: live.home.y + dy, rowHeight: live.rowHeight, gap: live.gap,
      frame: {
        left: live.root.x, right: live.root.x + live.root.width,
        list: live.frame.y - scrollerOf(s.source).offset.current,
        shelves: live.shelves === null ? null : live.shelves + shelfShift(live),
        settled: live.settled === null ? null : live.settled + shelfShift(live),
      },
      canSettle: config.current.canSettle(s.source),
    });
    s.target = next;
    const own = live.rows.indexOf(s.source);
    // Joining a closed group opens no gap: the heading lights up instead.
    if (next?.kind !== "join") apply(s, next?.kind === "slot" ? next.slot.index : next || own < 0 ? null : own);
    const place = { ...whereIs(next), verb: next ? config.current.verbFor(s.source, next) : null };
    if (place.section !== s.view.section || place.group !== s.view.group || place.verb !== s.view.verb) {
      s.view = { ...s.view, ...place };
      setView(s.view);
    }
  };

  const autoScroll = (s: Session) => {
    if (s.phase !== "dragging" || !s.live) return;
    s.timer = requestAnimationFrame(() => autoScroll(s));
    const { frame, maxOffset } = s.live;
    const { y } = s.point;
    const bottom = frame.y + frame.height;
    if (y > bottom || y < frame.y - EDGE) return;
    const speed = y < frame.y + EDGE ? y - frame.y - EDGE : y > bottom - EDGE ? y - bottom + EDGE : 0;
    const { view: list, offset } = scrollerOf(s.source);
    const next = Math.max(0, Math.min(maxOffset, offset.current + speed / 4));
    if (Math.abs(next - offset.current) < 0.5) return;
    offset.current = next;
    list.current?.scrollTo({ y: next, animated: false });
    update(s);
  };

  const begin = async (s: Session) => {
    const [rootBox, first] = await s.home;
    if (session.current !== s || s.phase !== "dragging") return;
    if (!rootBox || !first) return end();
    const section = s.source.section;
    s.view = {
      source: s.source, group: null, verb: null,
      section: section === "snoozed" || section === "settled" ? null : section,
      home: { left: first.x - rootBox.x, top: first.y - rootBox.y, width: first.width },
      x: new Animated.Value(0), y: new Animated.Value(s.point.y - s.start.y), opacity: new Animated.Value(1),
    };
    setView(s.view);
  };

  // The section labels are on screen now: measure the list as the row will move through it.
  const lifted = view !== null;
  useLayoutEffect(() => {
    if (lifted) {
      if (session.current) void measureList(session.current);
      return;
    }
    // Not in a cleanup: rows that draw again in the same step would miss these values.
    for (const { shift, opacity } of parts.current.values()) {
      shift.stopAnimation();
      shift.setValue(0);
      opacity.setValue(1);
    }
    // Runs when a drag starts and ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifted]);

  const measureList = async (s: Session) => {
    // The rows were listed again since the press.
    const listed = config.current.rows.find((row) => row.type !== "label" && row.key === s.source.key);
    if (!canDrag(listed)) return end();
    s.source = listed;
    const working = s.source.section === "working";
    const name: Landmark = working ? "working" : "inbox";
    const rows = listFor(config.current.rows, s.source);
    const block = blockOf(config.current.rows, s.source);
    const at = (key: Parameters<typeof landmark>[0]) => measure(part(landmark(key)).node);
    const [home, frame, list, inbox, shelves, settled, ...boxes] = await Promise.all([
      s.home, at(name), at(`${name}-list`), at("inbox"), at("shelves"), at("settled"), ...rows.map((row) => measure(partOf(row).node)),
    ]);
    if (session.current !== s || !s.view) return;
    const [rootBox, homeBox] = home;
    if (!rootBox || !homeBox || !frame || !list || !inbox) return end();
    const known = rows.flatMap((row, index) => (boxes[index] ? [{ row, box: boxes[index]! }] : []));
    const tops = known.map(({ box }) => box.y - list.y);
    const finish = known.length ? tops.at(-1)! + known.at(-1)!.box.height + 4 : 0;
    const first = known.findIndex(({ row }) => block.includes(row));
    const count = known.filter(({ row }) => block.includes(row)).length;
    const card = known.find(({ row }) => row.type === "thread" && row.group === null);
    const rowHeight = first >= 0 ? (tops[first + count] ?? finish) - tops[first]! : (card?.box.height ?? 86) + 4;
    const places = known.flatMap(({ row }, index): Place[] =>
      block.includes(row)
        ? []
        : [{ row, top: tops[index]! - (first >= 0 && index > first ? rowHeight : 0), height: (tops[index + 1] ?? finish) - tops[index]! }],
    );
    const rest = rows.filter((row) => !block.includes(row));
    s.live = {
      rows, block, rest, slots: slotsFor(rest, s.source), places, rowHeight, gap: null,
      home: homeBox, root: rootBox, inbox, frame, shelves: shelves?.y ?? null, settled: settled?.y ?? null,
      shelvesFrom: docked ? null : lists.current.inbox.offset.current,
      maxOffset: Math.max(0, list.height + (docked || working ? 0 : (shelves?.height ?? 0)) - frame.height),
    };
    for (const row of block) partOf(row).opacity.setValue(first >= 0 ? 0 : 0.35);
    apply(s, first >= 0 ? first : null, true);
    // The labels pushed the list down; scroll by as much, so it does not jump.
    const labels = s.source.section === "pinned" ? 24 : s.source.section === "active" ? 48 : 0;
    const { view: scroll, offset } = scrollerOf(s.source);
    const next = Math.min(s.live.maxOffset, offset.current + labels);
    if (next > offset.current) {
      offset.current = next;
      scroll.current?.scrollTo({ y: next, animated: false });
    }
    // Let go while this was measured.
    if (s.phase !== "dragging") return end();
    update(s);
    s.timer = requestAnimationFrame(() => autoScroll(s));
  };

  const release = (cancelled: boolean) => {
    const s = session.current;
    if (!s || s.phase !== "dragging") return;
    s.phase = "landing";
    cancelAnimationFrame(s.timer);
    const { live } = s;
    if (!live || !s.view) return end();
    const { rows, home } = live;
    const { target } = s;
    const drop = cancelled || !target || (target.kind === "slot" && staysPut(rows, s.source, target.slot)) ? null : target;
    const list = live.frame.y - scrollerOf(s.source).offset.current;
    const own = rows.indexOf(s.source);
    const top =
      drop?.kind === "slot" ? list + slotTop(live.places, drop.slot.index)
      : drop?.kind === "join" ? list + live.places[drop.slot.index - 1]!.top
      : drop?.kind === "settle" ? (live.settled === null ? home.y : live.settled + shelfShift(live))
      : drop?.kind === "pin" ? live.inbox.y
      : own >= 0 ? list + slotTop(live.places, own)
      : home.y;
    if (!drop) apply(s, own >= 0 ? own : null);
    glide(s.view.x, 0).start();
    glide(s.view.y, top - home.y).start();
    if (drop && drop.kind !== "slot") glide(s.view.opacity, 0).start();
    setTimeout(() => {
      if (session.current !== s) return;
      if (drop) config.current.onDrop(s.source, drop);
      // The new order reaches the list in the next task; both land in one paint.
      setTimeout(() => session.current === s && end(), 16);
    }, 160);
  };

  const pull = (event: GestureResponderEvent) => {
    const s = swiping.current;
    if (s?.phase !== "moving") return;
    const dx = Math.max(0, pointOf(event).x - s.start.x - SWIPE);
    s.part.slide.setValue(s.swipe.blocked ? 90 * (1 - Math.exp(-dx / 160)) : dx);
    const state = !s.swipe.blocked && dx >= ARM ? "armed" : "pulled";
    if (state === s.state) return;
    if (state === "armed") tick();
    s.state = state;
    s.part.show?.(state);
  };

  const letFly = (event: GestureResponderEvent | null) => {
    const s = swiping.current;
    if (s?.phase !== "moving") return;
    s.phase = "leaving";
    const far = event !== null && pointOf(event).x - s.start.x - SWIPE >= ARM;
    const leaves = far && !s.swipe.blocked;
    glide(s.part.slide, leaves ? Dimensions.get("window").width : 0).start();
    if (far && !leaves) s.swipe.run();
    const rest = () => {
      s.part.slide.stopAnimation();
      s.part.slide.setValue(0);
      s.part.show?.("off");
      if (swiping.current === s) swiping.current = null;
      setHeld(false);
    };
    setTimeout(() => {
      if (!leaves) return rest();
      s.swipe.run();
      // The list without the row arrives in the next task.
      setTimeout(rest, 16);
    }, 160);
  };

  // On the web a page scrolls by touch unless each move is refused, and letting go sends a click
  // that would close the menu a hold just opened. React cannot refuse either.
  useEffect(() => {
    const node = root.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    const refuse = (event: Event) => {
      if ((session.current || (swiping.current && swiping.current.phase !== "touched")) && event.cancelable) event.preventDefault();
    };
    const events = ["touchmove", "touchend"] as const;
    for (const name of events) node.addEventListener(name, refuse, { passive: false });
    return () => {
      for (const name of events) node.removeEventListener(name, refuse);
    };
  }, [root]);

  const handlers: ViewProps = {
    onMoveShouldSetResponderCapture: (event) => {
      const s = session.current;
      const swipe = swiping.current;
      if (!s && swipe?.phase === "touched") {
        const { x, y } = pointOf(event);
        const dx = x - swipe.start.x;
        const dy = Math.abs(y - swipe.start.y);
        // Scrolling, Paseo's swipe to the left, or a second finger.
        if (dx < -SWIPE || (dy > 8 && dy > dx) || event.nativeEvent.touches?.length !== 1) swiping.current = null;
        else if (dx > SWIPE && dx > dy * 1.5) {
          swipe.phase = "moving";
          swipe.state = "pulled";
          swipe.part.show?.("pulled");
          setHeld(true);
          return true;
        }
        return false;
      }
      if (s?.phase !== "held" || s.fixed) return false;
      const point = pointOf(event);
      if (Math.hypot(point.x - s.start.x, point.y - s.start.y) <= DISTANCE) return false;
      s.point = point;
      s.phase = "dragging";
      setPeek(null);
      return true;
    },
    onResponderGrant: () => {
      if (session.current?.phase === "dragging") void begin(session.current);
    },
    onResponderMove: (event) => {
      pull(event);
      const s = session.current;
      if (s?.phase !== "dragging") return;
      s.point = pointOf(event);
      if (s.view && !s.live) s.view.y.setValue(s.point.y - s.start.y);
      update(s);
    },
    onResponderRelease: (event) => {
      letFly(event);
      release(false);
    },
    onResponderTerminate: () => {
      letFly(null);
      release(true);
    },
    onResponderTerminationRequest: () => false,
  };

  const isTouching = useCallback(() => session.current !== null || (swiping.current !== null && swiping.current.phase !== "touched"), []);
  return { api, view, held, peek, handlers, isTouching };
}
