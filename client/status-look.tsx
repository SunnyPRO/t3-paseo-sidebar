import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Platform, View, type ViewStyle } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { StatusLook } from "../shared/preferences";
import type { StatusIcon } from "./status-icons";
import { Moving, SmoothContext } from "./turning";
import type { UI } from "./ui";

export type StatusMark = { icon: StatusIcon; color: string; /** Something runs, so the mark may move. */ busy: boolean; label: string };

const FADE_MS = 360;
const FILL = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;
/** React Native has no gradient of its own, so phones get thin steps. */
const STEPS = Array.from({ length: 20 }, (_, step) => ((step + 0.5) / 20) ** 1.5);
const GRADIENT_PART = "38%";

/** T3 Code's round marks with thinner lines: at this size the usual ones would be bars. */
const ring = (inside: string) => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"><circle cx="12" cy="12" r="11" stroke-dasharray="2.12 2.2"/>${inside}</svg>`,
});
const LARGE: Record<string, StatusIcon> = {
  CircleDashed: ring(""),
  CircleDotDashed: ring('<circle cx="12" cy="12" r="6.5" stroke-dasharray="1.6 1.803"/>'),
};

export const isLarge = (look: StatusLook) => look === "large-right" || look === "large-left";

function Picture({ look, mark, height, ui }: { look: StatusLook; mark: StatusMark; height: number; ui: UI }) {
  const { color, busy } = mark;
  const move = (kind: "spin" | "breathe" | "tide", children: ReactNode, style: ViewStyle, side?: "left" | "right") =>
    busy ? <Moving move={kind} style={style} side={side}>{children}</Moving> : <View style={style}>{children}</View>;
  if (look === "row") return move("breathe", <View style={{ ...FILL, backgroundColor: color, opacity: ui.light ? 0.16 : 0.2 }} />, FILL);
  const side = look.endsWith("left") ? "left" : "right";
  if (isLarge(look)) {
    // Larger than the row and centered on its edge: only the inner half shows, cut at the top and bottom.
    const size = Math.round(height * 1.4);
    const icon = typeof mark.icon === "string" ? (LARGE[mark.icon] ?? mark.icon) : mark.icon;
    const place = { position: "absolute", top: (height - size) / 2, [side]: -size / 2 + 5, width: size, height: size } as ViewStyle;
    const picture = typeof icon === "string" ? <Icon name={icon} size={size} color={color} /> : <Icon icon={icon} size={size} color={color} />;
    return <View style={{ ...FILL, opacity: busy ? 0.6 : 0.3 }}>{move("spin", picture, place)}</View>;
  }
  const strip = { position: "absolute", top: 0, bottom: 0, [side]: 0, width: GRADIENT_PART } as ViewStyle;
  const fade = side === "right" ? "90deg" : "270deg";
  return move(
    "tide",
    Platform.OS === "web" ? (
      <View style={{ flex: 1, opacity: 0.42, backgroundImage: `linear-gradient(${fade}, transparent, ${color})` } as object} />
    ) : (
      <View style={{ flex: 1, flexDirection: side === "right" ? "row" : "row-reverse", opacity: 0.42 }}>
        {STEPS.map((opacity, index) => <View key={index} style={{ flex: 1, backgroundColor: color, opacity }} />)}
      </View>
    ),
    strip,
    side,
  );
}

/** Behind a row's words: its status as a color, a gradient or a large mark. The usual look has none. */
export function StatusPicture({ look, mark, height, ui }: { look: StatusLook; mark: StatusMark | null; height: number; ui: UI }) {
  if (look === "mark" || !mark) return null;
  return (
    <View testID={`t3-sidebar-status-${look}`} pointerEvents="none" style={{ ...FILL, overflow: "hidden", borderRadius: ui.radius }}>
      <Picture look={look} mark={mark} height={height} ui={ui} />
    </View>
  );
}

type Shown = { id: string; node: ReactNode };
// A chat that changes state can also change its section, where its row starts anew. What it showed is kept
// here for a moment, so it still fades.
const last = new Map<string, Shown>();

/** Shows `children`; in the smooth style, another `id` fades in over the old one instead of replacing it at once. */
export function StatusFade({ name, id, fill = false, children }: { /** Tells the places apart, over all rows. */ name: string; id: string; fill?: boolean; children: ReactNode }) {
  const smooth = useContext(SmoothContext);
  const before = useRef<Shown | null>(last.get(name) ?? null);
  const [leaving, setLeaving] = useState<Shown | null>(() => (smooth && before.current && before.current.id !== id ? before.current : null));
  const [current, setCurrent] = useState(id);
  const value = useRef(new Animated.Value(leaving ? 0 : 1)).current;
  if (current !== id) {
    setCurrent(id);
    // Hidden before it is drawn, so the new state does not flash up first.
    value.setValue(smooth ? 0 : 1);
    setLeaving(smooth ? before.current : null);
  }
  useEffect(() => {
    const shown = { id, node: children };
    before.current = shown;
    last.set(name, shown);
  });
  useEffect(
    () => () => {
      const mine = before.current;
      setTimeout(() => void (last.get(name) === mine && last.delete(name)), 1000);
    },
    [name],
  );
  useEffect(() => {
    if (!leaving) return;
    const fade = Animated.timing(value, { toValue: 1, duration: FADE_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" });
    fade.start(({ finished }) => finished && setLeaving(null));
    return () => fade.stop();
  }, [leaving, value]);

  if (!smooth) return fill ? <View pointerEvents="none" style={FILL}>{children}</View> : <>{children}</>;
  const out = value.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const place = fill ? FILL : null;
  return (
    <View pointerEvents={fill ? "none" : "auto"} style={place}>
      {leaving ? (
        <Animated.View testID="t3-sidebar-status-leaving" pointerEvents="none" style={[fill ? FILL : { position: "absolute", right: 0, top: 0, bottom: 0, justifyContent: "center" }, { opacity: out }]}>
          {leaving.node}
        </Animated.View>
      ) : null}
      <Animated.View style={[place, { opacity: value }]}>{children}</Animated.View>
    </View>
  );
}
