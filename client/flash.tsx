import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, View } from "react-native";
import type { StateMotion } from "../shared/preferences";
import { unseenReply, type ReplyFacts } from "../shared/replies";
import { activityOf, type Activity, type Thread } from "./model";
import type { UI } from "./ui";

export type Flash = { activity: Activity; at: number };
export type FlashMotion = Exclude<StateMotion, "off">;

export const NO_FLASHES: ReadonlyMap<string, Flash> = new Map();
/** Long enough for three beats; then the row is still again. */
export const FLASH_MS = 3000;
const WAVE_STEPS = Array.from({ length: 24 }, (_, step) => 0.32 * Math.sin((Math.PI * (step + 0.5)) / 24) ** 2);

type Seen = { activity: Activity; facts: ReplyFacts };

// Kept outside the view, so closing and reopening the sidebar loses nothing.
let seen: Map<string, Seen> | null = null;
let known: ReadonlyMap<string, number> = new Map();

function factsOf(thread: Thread, openKey: string | null): ReplyFacts {
  return {
    turnId: thread.agent.activeTurn?.turnId ?? null,
    lastUserMessageAt: thread.agent.lastUserMessageAt ?? null,
    finishedAt: thread.finished ? (thread.agent.attentionTimestamp ?? null) : null,
    open: thread.key === openKey,
  };
}

/**
 * `flashes`: chats whose agent just changed state, such as Working to Done, or answered and went on.
 * What you do yourself (settle, snooze, pin, or read a finished chat) is not news.
 * `replies`: when each chat gave an answer you have not opened yet.
 */
export function useChatNews(threads: readonly Thread[] | undefined, openKey: string | null) {
  const [flashes, setFlashes] = useState(NO_FLASHES);
  const [replies, setReplies] = useState(known);

  useEffect(() => {
    if (!threads) return;
    const before = seen;
    const at = Date.now();
    const next = new Map<string, Seen>();
    const unseen = new Map<string, number>();
    const fresh: [string, Flash][] = [];
    for (const thread of threads) {
      const { key } = thread;
      const activity = activityOf(thread);
      const facts = factsOf(thread, openKey);
      next.set(key, { activity, facts });
      const previous = before?.get(key);
      const had = known.get(key) ?? null;
      const reply = unseenReply(previous?.facts, facts, had, at);
      if (reply !== null) unseen.set(key, reply);
      if (!previous || activity === "idle" || thread.lane === "settled" || thread.lane === "snoozed") continue;
      if (previous.activity !== activity) fresh.push([key, { activity, at }]);
      else if (activity === "working" && reply !== null && reply !== had) fresh.push([key, { activity: "done", at }]);
    }
    seen = next;
    if (unseen.size !== known.size || [...unseen].some(([key, value]) => known.get(key) !== value)) {
      known = unseen;
      setReplies(unseen);
    }
    if (fresh.length > 0) {
      setFlashes((current) => new Map([...[...current].filter(([, f]) => at - f.at < FLASH_MS), ...fresh]));
    }
  }, [openKey, threads]);

  useEffect(() => {
    if (flashes.size === 0) return;
    const last = Math.max(...[...flashes.values()].map((flash) => flash.at));
    const timer = setTimeout(() => setFlashes(NO_FLASHES), Math.max(0, last + FLASH_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [flashes]);

  return { flashes, replies };
}

/** The newest change among chats a closed heading or shelf hides. */
export function newestFlash(threads: readonly Thread[], flashes: ReadonlyMap<string, Flash>): Flash | null {
  let newest: Flash | null = null;
  for (const { key } of threads) {
    const flash = flashes.get(key);
    if (flash && (!newest || flash.at > newest.at)) newest = flash;
  }
  return newest;
}

/** Whether a working chat among these gave an answer you have not opened. */
export function hasReply(threads: readonly Thread[], replies: ReadonlyMap<string, number>): boolean {
  return threads.some((thread) => activityOf(thread) === "working" && replies.has(thread.key));
}

function flashColor(activity: Activity, ui: UI): string {
  const { p } = ui;
  if (activity === "approval") return p.warningForeground;
  if (activity === "failed") return p.errorForeground;
  if (activity === "done") return p.successForeground;
  if (activity === "working") return p.infoForeground;
  return p.indigo;
}

const beat = (value: Animated.Value, toValue: number, duration: number, easing = Easing.inOut(Easing.ease)) =>
  Animated.timing(value, { toValue, duration, easing, useNativeDriver: Platform.OS !== "web" });

/** Fills its parent with the new state's color, in the motion chosen in settings. */
export function StateFlash({ flash, motion, ui }: { flash: Flash | null | undefined; motion: FlashMotion; ui: UI }) {
  return flash ? <FlashLayer key={flash.at} flash={flash} motion={motion} ui={ui} /> : null;
}

function FlashLayer({ flash, motion, ui }: { flash: Flash; motion: FlashMotion; ui: UI }) {
  const value = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const color = flashColor(flash.activity, ui);
  const elapsed = useRef(Date.now() - flash.at).current;

  useEffect(() => {
    // The row remounts when the change moves it to another section; it must not start over late.
    if (elapsed > FLASH_MS / 2) return;
    let animation: Animated.CompositeAnimation | null = null;
    let gone = false;
    const start = (still: boolean) => {
      if (gone) return;
      if (still) {
        // Reduced motion: one quiet tint instead of movement.
        value.setValue(1);
        animation = Animated.sequence([Animated.delay(1600), beat(value, 0, 600)]);
      } else if (motion === "blink") {
        animation = Animated.loop(
          Animated.sequence([beat(value, 1, 60), Animated.delay(170), beat(value, 0, 60), Animated.delay(210)]),
          { iterations: 4 },
        );
      } else if (motion === "wave") {
        animation = Animated.loop(beat(value, 1, 1100), { iterations: 2 });
      } else {
        animation = Animated.loop(Animated.sequence([beat(value, 1, 380), beat(value, 0, 520)]), { iterations: 3 });
      }
      animation.start();
    };
    void AccessibilityInfo.isReduceMotionEnabled().then(start, () => start(false));
    return () => {
      gone = true;
      animation?.stop();
    };
  }, [elapsed, motion, value]);

  const fill = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;
  const band = Math.max(60, width * 0.45);
  return (
    <View
      testID={`t3-sidebar-flash-${motion}-${flash.activity}`}
      pointerEvents="none"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ ...fill, overflow: "hidden", borderRadius: ui.radius }}
    >
      {motion === "wave" ? (
        <Animated.View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            width: band,
            flexDirection: "row",
            opacity: width ? 1 : 0,
            transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [-band, width + band] }) }],
          }}
        >
          {/* A soft-edged band. React Native has no gradient of its own, so phones get thin steps. */}
          {Platform.OS === "web" ? (
            <View
              style={{ flex: 1, opacity: 0.34, backgroundImage: `linear-gradient(90deg, transparent, ${color}, transparent)` } as object}
            />
          ) : (
            WAVE_STEPS.map((opacity, index) => (
              <View key={index} style={{ flex: 1, backgroundColor: color, opacity }} />
            ))
          )}
        </Animated.View>
      ) : (
        <Animated.View style={{ ...fill, opacity: value }}>
          <View style={{ ...fill, backgroundColor: color, opacity: motion === "blink" ? 0.3 : 0.2 }} />
          <View style={{ ...fill, borderWidth: 1, borderColor: color, borderRadius: ui.radius, opacity: 0.8 }} />
        </Animated.View>
      )}
    </View>
  );
}
