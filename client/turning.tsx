import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, View, type ViewStyle } from "react-native";
import { useEverySecond, useSidebarShown } from "./second";

/** Whether the marks of working chats move: chosen in the settings, and only while the sidebar shows. */
export const TurnContext = createContext(false);
/** Smooth motion and fades between states, instead of small steps and an instant switch. */
export const SmoothContext = createContext(false);

/**
 * How each look of a status moves: the small mark turns, a large one turns slowly, a colored row
 * breathes, and a gradient comes in and goes out like a tide. A smooth motion redraws the screen on
 * every frame; `steps` a round cost less.
 */
const MOVES = {
  turning: { ms: 1200, steps: 12 },
  spin: { ms: 12_000, steps: 120 },
  breathe: { ms: 3200, steps: 16 },
  tide: { ms: 3600, steps: 24 },
} as const;
export type Move = keyof typeof MOVES;
const BREATHE_LOW = 0.35;
/** How far a gradient withdraws, as a part of its width. */
const TIDE_OUT = 0.4;

/** Style rules for the browser, which moves the marks without any script. */
export function moveRules(): string[] {
  const rule = (move: Move, timing: string, smooth: boolean) =>
    `[data-testid="t3-sidebar-${move}${smooth ? "-smooth" : ""}"] { animation: t3-sidebar-${move === "spin" ? "turning" : move} ${MOVES[move].ms}ms ${timing} infinite; }`;
  return [
    // A round is one turn, or out and back; steps count per half there.
    ...(["turning", "spin"] as const).flatMap((move) => [rule(move, `steps(${MOVES[move].steps})`, false), rule(move, "linear", true)]),
    ...(["breathe", "tide"] as const).flatMap((move) => [rule(move, `steps(${MOVES[move].steps / 2})`, false), rule(move, "ease-in-out", true)]),
    "@keyframes t3-sidebar-turning { to { transform: rotate(360deg); } }",
    `@keyframes t3-sidebar-breathe { 50% { opacity: ${BREATHE_LOW}; } }`,
    `@keyframes t3-sidebar-tide { 50% { transform: translateX(calc(var(--t3-tide, 1) * ${TIDE_OUT * 100}%)); } }`,
    `@media (prefers-reduced-motion: reduce) { ${(Object.keys(MOVES) as Move[]).map((move) => `[data-testid^="t3-sidebar-${move}"]`).join(", ")} { animation: none; } }`,
  ];
}

// One animation for all marks of a kind. The phone's own animation driver runs it, so busy app code
// cannot make it stutter and it takes no time from the app code either.
type Shared = { value: Animated.Value; users: number; loop: Animated.CompositeAnimation | null };
const shared = new Map<string, Shared>();
function sharedOf(move: Move, smooth: boolean): Shared {
  const key = `${move}:${smooth}`;
  let found = shared.get(key);
  if (!found) shared.set(key, (found = { value: new Animated.Value(0), users: 0, loop: null }));
  return found;
}
function join(move: Move, smooth: boolean): () => void {
  const one = sharedOf(move, smooth);
  const { ms, steps } = MOVES[move];
  one.users += 1;
  if (!one.loop) {
    one.value.setValue(0);
    one.loop = Animated.loop(
      Animated.timing(one.value, { toValue: 1, duration: ms, easing: smooth ? Easing.linear : (t) => Math.floor(t * steps) / steps, useNativeDriver: true }),
    );
    one.loop.start();
  }
  return () => {
    one.users -= 1;
    if (one.users > 0) return;
    one.loop?.stop();
    one.loop = null;
  };
}

/** Says whether marks move. They rest while the sidebar is out of sight; a browser does that by itself. */
export function TurnGate({ on, smooth, children }: { on: boolean; smooth: boolean; children: ReactNode }) {
  const native = Platform.OS !== "web";
  const shown = useSidebarShown();
  useEverySecond(() => {}, on && native);
  return (
    <SmoothContext.Provider value={smooth}>
      <TurnContext.Provider value={on && (shown || !native)}>{children}</TurnContext.Provider>
    </SmoothContext.Provider>
  );
}

type MovingProps = { move: Move; style?: ViewStyle; /** The side a gradient withdraws to. */ side?: "left" | "right"; children: ReactNode };

/** Moves what is inside while the setting is on. In a browser a style rule does it, without any script. */
export function Moving({ move, style, side = "right", children }: MovingProps) {
  const on = useContext(TurnContext);
  const smooth = useContext(SmoothContext);
  if (!on) return style ? <View style={style}>{children}</View> : <>{children}</>;
  if (Platform.OS !== "web") return <NativeMoving move={move} smooth={smooth} style={style} side={side}>{children}</NativeMoving>;
  const tide = move === "tide" ? ({ "--t3-tide": side === "right" ? 1 : -1 } as object) : null;
  return <View testID={`t3-sidebar-${move}${smooth ? "-smooth" : ""}`} style={[style, tide]}>{children}</View>;
}
export const Turning = ({ children }: { children: ReactNode }) => <Moving move="turning">{children}</Moving>;

function NativeMoving({ move, smooth, style, side, children }: MovingProps & { smooth: boolean }) {
  const [still, setStill] = useState(true);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    let live = true;
    const update = (reduced: boolean) => void (live && setStill(reduced));
    void AccessibilityInfo.isReduceMotionEnabled().then(update, () => update(false));
    const changes = AccessibilityInfo.addEventListener("reduceMotionChanged", update);
    return () => {
      live = false;
      changes.remove();
    };
  }, []);
  useEffect(() => (still ? undefined : join(move, smooth)), [move, smooth, still]);
  const { value } = sharedOf(move, smooth);
  // Out and back, softly at both ends.
  const swing = (to: number, from: number) => {
    const points = Array.from({ length: 13 }, (_, index) => index / 12);
    return value.interpolate({ inputRange: points, outputRange: points.map((t) => from + (to - from) * Math.sin(Math.PI * t) ** 2) });
  };
  const motion =
    move === "breathe"
      ? { opacity: swing(BREATHE_LOW, 1) }
      : move === "tide"
        ? { transform: [{ translateX: swing((side === "right" ? 1 : -1) * width * TIDE_OUT, 0) }] }
        : { transform: [{ rotate: value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] };
  return (
    <Animated.View onLayout={move === "tide" ? (event) => setWidth(event.nativeEvent.layout.width) : undefined} style={still ? style : [style, motion]}>
      {children}
    </Animated.View>
  );
}
