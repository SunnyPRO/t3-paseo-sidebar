import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, View, type GestureResponderEvent } from "react-native";
import { Text } from "./text";
import { Icon, ProjectIcon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { canSettle, formatElapsed, formatRelative, formatWakeShort } from "../shared/state";
import { projectColor, projectMonogram } from "../shared/project-identity";
import { useEverySecond } from "./second";
import { Turning } from "./turning";
import { StatusFade, StatusPicture, type StatusMark } from "./status-look";
import { providerId, backgroundText, shownWork, subagentsLabel, subagentsText, type OpenTab, type PullRequestInfo, type Thread } from "./model";
import { StateFlash, type Flash, type FlashMotion } from "./flash";
import { machineIcon } from "../shared/machine";
import { statusIcons, type StatusIcon } from "./status-icons";
import { DragBox, TouchDragContext, type Swipe } from "./touch-drag";
import { webTitle, withAlpha, type UI } from "./ui";
import type { Preferences } from "../shared/preferences";

function formatCount(value: number): string {
  if (value < 1000) return String(value);
  if (value < 1_000_000) {
    const rounded = value / 1000;
    return `${rounded >= 100 ? Math.round(rounded) : rounded.toFixed(1).replace(/\.0$/, "")}k`;
  }
  const rounded = value / 1_000_000;
  return `${rounded >= 100 ? Math.round(rounded) : rounded.toFixed(1).replace(/\.0$/, "")}M`;
}

function normalizedName(value: string): string {
  return value.toLowerCase().replace(/[\s!-/:-@[-`{-~]+/g, "");
}

/** Project name on the card's top line, as T3 Code shows it. */
export function projectLineOf(thread: Thread): string {
  const project = thread.projectName?.trim();
  const workspace = thread.workspaceName?.trim();
  const title = thread.title.trim();
  return (
    project ||
    (workspace && normalizedName(workspace) !== normalizedName(title) ? workspace : null) ||
    workspace ||
    "No project"
  );
}

/** T3 Code's own logo colors; every other mark is black or white. */
export function providerColor(provider: string, ui: UI): string {
  if (provider === "claude") return "#d97757";
  if (provider === "antigravity") return "#5b87bf";
  return ui.light ? "#000000" : "#ffffff";
}

/**
 * The project's own icon, or T3 Code's tinted two-letter monogram. Paseo's ProjectIcon draws a
 * solid tile when a project has no image, so on web a style rule in web.ts shows whichever of the
 * two applies, and phone apps ask the host.
 */
export function ProjectMark({ thread, name, ui, gray = false }: { thread: Thread; name: string; ui: UI; gray?: boolean }) {
  const web = Platform.OS === "web";
  // Browsers gray it with a style rule, pictures too.
  const color = gray && !web ? ui.p.sidebarForeground : projectColor(name, ui.light ? "light" : "dark");
  const monogram = (
    <View
      testID="t3-sidebar-monogram"
      style={{
        width: 16,
        height: 16,
        borderRadius: { square: 0, soft: 4, round: 8 }[ui.corners],
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: withAlpha(color, ui.own ? 0.3 : 0.14),
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          color: ui.own ? ui.p.sidebarForeground : color,
          fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
          fontSize: 8.25,
          lineHeight: 16,
          fontWeight: "700",
        }}
      >
        {projectMonogram(name)}
      </Text>
    </View>
  );
  if (!thread.projectRef || (!web && thread.projectPicture === false)) return monogram;
  const icon = <ProjectIcon project={thread.projectRef} size={16} displayName={name} />;
  if (!web) return icon;
  return (
    <View testID="t3-sidebar-project-mark" style={{ width: 16, height: 16 }}>
      {monogram}
      <View testID="t3-sidebar-project-image" style={{ position: "absolute", top: 0, left: 0 }}>
        {icon}
      </View>
    </View>
  );
}

/** T3 Code's shouldRecedeThreadListRow: busy rows and read rows step back. */
function recedes(thread: Thread): boolean {
  if (thread.pendingInput === "question") return false;
  if (thread.pendingInput === "approval") return !thread.finished;
  if (thread.error) return false;
  if (thread.working || thread.lane === "working") return true;
  return !thread.finished && !thread.attention;
}

/** T3 Code's pull request states: each has its own icon and color. */
function pullRequestLook(pr: PullRequestInfo, ui: UI): { icon: string; color: string; label: string } {
  const { p } = ui;
  const state = pr.state.toLowerCase();
  if (state === "merged" || pr.isMerged) {
    return { icon: "GitMerge", color: ui.light ? "#7c3aed" : "#c4b5fd", label: "merged" };
  }
  if (state === "closed") return { icon: "GitPullRequestClosed", color: p.errorForeground, label: "closed" };
  if (pr.isDraft) return { icon: "GitPullRequestDraft", color: p.secondaryLabel, label: "draft" };
  return { icon: "GitPullRequestArrow", color: p.successForeground, label: "open" };
}

function PullRequestBadge({ pr, ui }: { pr: PullRequestInfo; ui: UI }) {
  const look = pullRequestLook(pr, ui);
  return (
    <View
      testID="t3-sidebar-pr"
      accessibilityLabel={`Pull request ${pr.number ?? ""} ${look.label}`}
      style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 }}
    >
      <Icon name={look.icon} size={12} color={look.color} />
      <Text
        numberOfLines={1}
        style={{
          color: look.color,
          fontSize: ui.font.small,
          lineHeight: 16,
          fontWeight: "500",
          fontVariant: ["tabular-nums"],
        }}
      >
        {pr.number ?? "PR"}
      </Text>
    </View>
  );
}

export function workingStart(thread: Thread): number {
  const lastUser = thread.agent.lastUserMessageAt
    ? Date.parse(thread.agent.lastUserMessageAt)
    : Number.NaN;
  for (const candidate of [thread.startedAt, lastUser, thread.activityAt]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  }
  return thread.activityAt;
}

/** With a large mark the small one is left out; words over a picture in their own color take the usual text color. */
const WordsContext = createContext<{ large: boolean; over: boolean }>({ large: false, over: false });

const WORDS: Record<Preferences["statusLook"], { large: boolean; over: boolean }> = {
  mark: { large: false, over: false },
  row: { large: false, over: true },
  "gradient-right": { large: false, over: true },
  "gradient-left": { large: false, over: false },
  "large-right": { large: true, over: true },
  "large-left": { large: true, over: false },
};

function WorkingTimer({
  thread,
  ui,
  label,
  iconOnly,
  repliedAt,
}: {
  thread: Thread;
  ui: UI;
  label: string;
  iconOnly?: boolean;
  repliedAt: number | null;
}) {
  const start = workingStart(thread);
  const textAt = (now: number) => (iconOnly ? "" : formatElapsed(repliedAt ?? start, now));
  // The text and not the time is kept, so a second that changes nothing on screen draws nothing.
  const [, setShown] = useState("");
  useEverySecond(() => setShown(textAt(Date.now())));
  const now = Date.now();
  const elapsed = formatElapsed(start, now);
  const color = label === "Waiting" ? ui.p.secondaryLabel : ui.p.infoForeground;
  // Still unless the settings say so, as in T3 Code since August 2026: a mark that moves keeps the screen redrawing.
  const { large, over } = useContext(WordsContext);
  const ink = over ? ui.p.sidebarForeground : color;
  const mark = large ? null : (
    <Turning>
      <Icon
        name={label === "Waiting" ? statusIcons(ui.p.sidebar).waiting : statusIcons(ui.p.sidebar).working}
        size={14}
        color={color}
      />
    </Turning>
  );
  if (repliedAt !== null) {
    // An answer you have not seen is the news; the turning icon still says it is working.
    return (
      <View
        testID="t3-sidebar-replied"
        {...webTitle(`Replied ${formatElapsed(repliedAt, now)} ago, still ${label.toLowerCase()}`)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}
      >
        <StatusLabel
          icon={statusIcons(ui.p.sidebar).replied}
          label={`Replied ${formatElapsed(repliedAt, now).split(" ")[0]} ago`}
          color={ui.p.successForeground}
          ui={ui}
          iconOnly={iconOnly}
          always
        />
        {mark}
      </View>
    );
  }
  if (iconOnly) return mark;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
      {mark}
      <Text
        numberOfLines={1}
        style={{
          color: ink,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "500",
          flexShrink: 0,
        }}
      >
        {label}
      </Text>
      {elapsed ? (
        <Text
          numberOfLines={1}
          style={{
            color: ink,
            fontSize: ui.font.small,
            lineHeight: ui.line.small,
            fontVariant: ["tabular-nums"],
            flexShrink: 1,
          }}
        >
          {elapsed}
        </Text>
      ) : null}
    </View>
  );
}

function StatusLabel({
  icon,
  label,
  color,
  ui,
  iconOnly,
  always = false,
}: {
  icon: StatusIcon;
  /** Not what the large mark says. */
  always?: boolean;
  label: string;
  color: string;
  ui: UI;
  iconOnly?: boolean;
}) {
  const { large, over } = useContext(WordsContext);
  const ink = over ? ui.p.sidebarForeground : color;
  const mark =
    large && !always ? null : typeof icon === "string" ? (
      <Icon name={icon} size={14} color={color} />
    ) : (
      <Icon icon={icon} size={14} color={color} />
    );
  if (iconOnly) return mark;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
      {mark}
      <Text
        numberOfLines={1}
        style={{
          color: ink,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "500",
          flexShrink: 0,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** T3 Code's top-right status slot: status wins over time; settled/snoozed recede. */
function StatusTrailing({
  thread,
  ui,
  now,
  nested,
  iconOnly,
  repliedAt,
}: {
  repliedAt: number | null;
  thread: Thread;
  ui: UI;
  now: number;
  /** Rows in a group show no time. */
  nested: boolean;
  /** Rows of one or two lines have no room for the status in words. */
  iconOnly: boolean;
}) {
  const { p } = ui;
  const muted = p.secondaryLabel;
  const relative = (
    <Text
      numberOfLines={1}
      style={{
        color: muted,
        fontSize: ui.font.small,
        lineHeight: ui.line.small,
        fontVariant: ["tabular-nums"],
      }}
    >
      {formatRelative(new Date(thread.activityAt).toISOString(), now)}
    </Text>
  );

  if (thread.lane === "snoozed") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
        <Icon name="AlarmClock" size={13} color={p.infoForeground} />
        <Text
          numberOfLines={1}
          style={{
            color: p.infoForeground,
            fontSize: ui.font.small,
            lineHeight: ui.line.small,
            fontVariant: ["tabular-nums"],
          }}
        >
          {formatWakeShort(thread.snoozeUntil, now)}
        </Text>
      </View>
    );
  }
  if (thread.lane === "settled") return nested ? null : relative;
  if (thread.pendingInput === "approval") {
    return <StatusLabel icon={statusIcons(ui.p.sidebar).approval} label="Approval" color={p.warningForeground} ui={ui} iconOnly={iconOnly} />;
  }
  if (thread.pendingInput === "question") {
    return <StatusLabel icon={statusIcons(ui.p.sidebar).input} label="Input" color={p.indigo} ui={ui} iconOnly={iconOnly} />;
  }
  if (thread.error) {
    return <StatusLabel icon={statusIcons(ui.p.sidebar).failed} label="Failed" color={p.errorForeground} ui={ui} iconOnly={iconOnly} />;
  }
  if (thread.working || thread.lane === "working") {
    return (
      <WorkingTimer
        thread={thread}
        ui={ui}
        label={thread.waiting ? "Waiting" : "Working"}
        iconOnly={iconOnly}
        repliedAt={repliedAt}
      />
    );
  }
  if (thread.finished) {
    return <StatusLabel icon={statusIcons(ui.p.sidebar).done} label="Done" color={p.successForeground} ui={ui} iconOnly={iconOnly} />;
  }
  if (thread.attention) {
    return <StatusLabel icon={statusIcons(ui.p.sidebar).needsYou} label="Needs you" color={p.indigo} ui={ui} iconOnly={iconOnly} />;
  }
  return nested ? null : relative;
}

export function accessibilityStatus(thread: Thread, now: number, repliedAt: number | null): string {
  if (thread.lane === "snoozed") return `Snoozed ${formatWakeShort(thread.snoozeUntil, now)}`;
  if (thread.lane === "settled") return "Settled";
  if (thread.pendingInput === "question") return "Needs input";
  if (thread.pendingInput === "approval") return "Approval requested";
  if (thread.error) return "Error";
  if (thread.working || thread.lane === "working") {
    const status = thread.waiting ? "Waiting on background work" : "Working";
    return repliedAt === null ? status : `Replied ${formatElapsed(repliedAt, now)} ago, still going. ${status}`;
  }
  if (thread.finished) return "Done, unread";
  if (thread.attention) return "Needs you";
  return formatRelative(new Date(thread.activityAt).toISOString(), now);
}

/** A T3 Code card hover control: ghost text/icon button, 24px tall, 12px type. */
function RowAction({
  ui,
  icon,
  label,
  text,
  onPress,
  testID,
}: {
  ui: UI;
  icon: string;
  label: string;
  text?: string;
  onPress: () => void;
  testID?: string;
}) {
  const [hover, setHover] = useState(false);
  const { p } = ui;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={(event) => {
        event?.stopPropagation?.();
        onPress();
      }}
      hitSlop={ui.compact ? 4 : 2}
      style={({ pressed }) => ({
        height: ui.compact ? 32 : 24,
        minWidth: ui.compact ? 32 : 24,
        paddingHorizontal: text ? 6 : 5,
        borderRadius: 5,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        backgroundColor: pressed || hover ? p.accentSurface : "transparent",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon
        name={icon}
        size={ui.compact ? 16 : 13}
        color={hover ? p.sidebarForeground : p.secondaryLabel}
      />
      {text ? (
        <Text
          numberOfLines={1}
          style={{
            color: hover ? p.sidebarForeground : p.secondaryLabel,
            fontSize: ui.font.small,
            lineHeight: ui.line.small,
            fontWeight: "500",
          }}
        >
          {text}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Says that a chat or group is pinned. */
export function PinIcon({ ui }: { ui: UI }) {
  return (
    <View testID="t3-sidebar-pinned" accessible accessibilityLabel="Pinned" pointerEvents="none">
      <Icon name="Pin" size={13} color={ui.p.sidebarForeground} />
    </View>
  );
}

/**
 * T3 Code's pin: shows the chat is pinned, and unpins it. Stronger here than the project name. Under a
 * finger it is too easy to hit by mistake, so on phones it only shows, unless a
 * setting says otherwise, and holding the row unpins.
 */
function PinMark({ ui, title, onPress }: { ui: UI; title: string; onPress: (() => void) | null }) {
  const [hover, setHover] = useState(false);
  if (!onPress) return <PinIcon ui={ui} />;
  return (
    <Pressable
      testID="t3-sidebar-pin"
      accessibilityRole="button"
      accessibilityLabel={`Pinned. Unpin ${title}`}
      hitSlop={6}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={(event) => {
        event?.stopPropagation?.();
        onPress();
      }}
    >
      {/* The icon changes on hover. Were it the click target, a quick click would be lost. */}
      <View pointerEvents="none">
        <Icon name={hover ? "PinOff" : "Pin"} size={13} color={ui.p.sidebarForeground} />
      </View>
    </Pressable>
  );
}

export type ThreadRowCallbacks = {
  openThread: (thread: Thread, event?: GestureResponderEvent) => void;
  /** The mouse rests on a row, or left it. */
  inspect: (thread: Thread, row: View | null) => void;
  openMenu: (thread: Thread, position?: { x: number; y: number }) => void;
  settle: (thread: Thread) => void;
  restore: (thread: Thread) => void;
  openSnooze: (thread: Thread) => void;
  wake: (thread: Thread) => void;
  unpin: (thread: Thread) => void;
  /** Opens or closes the list of running subagents under a chat. */
  toggleWork: (thread: Thread) => void;
  /** Goes to a terminal or other tab in the chat's workspace. */
  openTab: (thread: Thread, tab: OpenTab) => void;
};

export type ThreadRowProps = {
  flash?: Flash | null;
  motion?: FlashMotion;
  /** When a chat that is still working gave an answer you have not opened. */
  repliedAt?: number | null;
  /** Part of a selection of several chats. */
  marked?: boolean;
  /** Phones: a tap selects, so the row shows a check circle. */
  picking?: boolean;
  thread: Thread;
  selected: boolean;
  /** Which fields to show. */
  show: Preferences;
  now: number;
  ui: UI;
  /** Cards for Pinned/Active/Working; slim rows for the Snoozed and Settled shelves. */
  variant?: "card" | "slim";
  /** Sits under a group heading: indented, with the machine and branch on a second line. */
  nested?: boolean;
  /** Ends the group's connector rail. */
  last?: boolean;
  /** The group holds the open chat, so its rail is stronger. */
  groupActive?: boolean;
  /** A line that belongs to the chat and moves with it. */
  below?: React.ReactNode;
  /** Another chat that would be settled along with it is not ready. */
  settleBlocked?: boolean;
  /** Can be picked up and moved. */
  draggable?: boolean;
  callbacks: ThreadRowCallbacks;
};

/** A row draws again when something it shows changed; the clock alone counts only if its text did. */
/** The state of a chat as its status label has it. Null for one with nothing new. */
function statusMark(thread: Thread, ui: UI): StatusMark | null {
  const { p } = ui;
  const icons = statusIcons(p.sidebar);
  const mark = (icon: StatusIcon, color: string, label: string, busy = false) => ({ icon, color, label, busy });
  if (thread.lane === "settled" || thread.lane === "snoozed") return null;
  if (thread.pendingInput === "approval") return mark(icons.approval, p.warningForeground, "Approval");
  if (thread.pendingInput === "question") return mark(icons.input, p.indigo, "Input");
  if (thread.error) return mark(icons.failed, p.errorForeground, "Failed");
  if (thread.waiting) return mark(icons.waiting, p.secondaryLabel, "Waiting", true);
  if (thread.working || thread.lane === "working") return mark(icons.working, p.infoForeground, "Working", true);
  if (thread.finished) return mark(icons.done, p.successForeground, "Done");
  return thread.attention ? mark(icons.needsYou, p.indigo, "Needs you") : null;
}

export function StatusEdge({ color, ui }: { color: string; ui: UI }) {
  // Round corners curve away from it, so there it is shorter and further in.
  const round = ui.corners === "round";
  const end = round ? ui.radius - 5 : ui.corners === "square" ? 0 : 7;
  return (
    <View
      testID="t3-sidebar-edge"
      pointerEvents="none"
      style={{ position: "absolute", left: round ? 4 : ui.corners === "square" ? 0 : 3, top: end, bottom: end, width: 3, borderRadius: ui.corners === "square" ? 0 : 2, backgroundColor: color }}
    />
  );
}

function sameRow(before: ThreadRowProps, after: ThreadRowProps): boolean {
  for (const key of Object.keys({ ...before, ...after }) as (keyof ThreadRowProps)[]) {
    if (key !== "now" && before[key] !== after[key]) return false;
  }
  const text = ({ thread, now, repliedAt = null }: ThreadRowProps) => accessibilityStatus(thread, now, repliedAt);
  return before.now === after.now || text(before) === text(after);
}

export const ThreadRow = memo(function ThreadRow({
  thread,
  selected,
  show,
  now,
  ui,
  variant = "card",
  nested = false,
  last = false,
  groupActive = false,
  draggable = false,
  settleBlocked = false,
  below = null,
  flash = null,
  motion = "pulse",
  repliedAt = null,
  marked = false,
  picking = false,
  callbacks,
}: ThreadRowProps) {
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const rowRef = useRef<View | null>(null);
  const touch = useContext(TouchDragContext);
  const { p } = ui;

  // The shelves and groups are never taller than T3 Code draws them.
  const lines = nested ? (show.rowSize === "one" ? 1 : 2) : variant === "slim" || show.rowSize === "one" ? 1 : show.rowSize === "two" ? 2 : 3;
  const resolvedNow = thread.working || thread.lane === "working" ? Date.now() : now;
  const projectLine = useMemo(() => projectLineOf(thread), [thread]);
  const settled = thread.lane === "settled";
  const snoozed = thread.lane === "snoozed";
  const pinned = thread.lane === "pinned";
  const receded = !selected && !marked && (settled || snoozed || (recedes(thread) && !(thread.working && repliedAt !== null)));
  const lit = hover || focused;
  // A pinned chat was put there on purpose, so it never fades out, also while it works.
  const busy = receded && !pinned && !settled && !snoozed && (thread.working || thread.lane === "working");
  const titleColor = receded && !lit ? withAlpha(p.sidebarForeground, 0.75) : p.sidebarForeground;
  const showQuick = !ui.compact && (hover || focused);

  const openMenuAtPointer = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      // Holding a finger on a row is the touch drag's, which opens the menu itself.
      if ((event as PointerEvent).pointerType === "touch") return;
      callbacks.openMenu(thread, { x: event.clientX, y: event.clientY });
    },
    [callbacks, thread],
  );

  useEffect(() => {
    const node = rowRef.current as unknown as {
      addEventListener?: (type: string, listener: (event: MouseEvent) => void) => void;
      removeEventListener?: (type: string, listener: (event: MouseEvent) => void) => void;
    } | null;
    if (Platform.OS !== "web" || !node?.addEventListener) return;
    node.addEventListener("contextmenu", openMenuAtPointer);
    return () => node.removeEventListener?.("contextmenu", openMenuAtPointer);
  }, [openMenuAtPointer]);

  // With a mouse, holding still is the start of a drag; the menu is on the right button.
  const longPress = Platform.OS === "web" && !ui.compact ? undefined : (event: GestureResponderEvent) => {
    const menu = () => callbacks.openMenu(thread);
    if (touch) touch.press(thread.key, event, menu);
    else menu();
  };

  const primaryAction = settled
    ? { icon: "Undo2", text: undefined as string | undefined, label: `Restore ${thread.title}`, run: () => callbacks.restore(thread) }
    : snoozed
      ? { icon: "AlarmClockOff", text: undefined, label: `Wake ${thread.title}`, run: () => callbacks.wake(thread) }
      : { icon: "Check", text: lines < 3 ? undefined : "Settle", label: `Settle ${thread.title}`, run: () => callbacks.settle(thread) };
  const snoozeAction = { icon: "AlarmClock", label: `Snooze ${thread.title}`, run: () => callbacks.openSnooze(thread) };
  const moreAction = { icon: "Ellipsis", label: `More actions for ${thread.title}`, run: () => callbacks.openMenu(thread) };

  const quickControls = (
    <>
      {!settled && !snoozed ? (
        <RowAction
          ui={ui}
          icon={snoozeAction.icon}
          label={snoozeAction.label}
          onPress={snoozeAction.run}
          testID={`t3-sidebar-snooze-${thread.agentId}`}
        />
      ) : null}
      <RowAction
        ui={ui}
        icon={primaryAction.icon}
        text={primaryAction.text}
        label={primaryAction.label}
        onPress={primaryAction.run}
        testID={`t3-sidebar-primary-${thread.agentId}`}
      />
    </>
  );

  const status = statusMark(thread, ui);
  const quickSlot = picking ? (
    <View testID={`t3-sidebar-check-${thread.agentId}`} style={{ width: 36, height: 28, alignItems: "center", justifyContent: "center" }}>
      <Icon name={marked ? "CircleCheck" : "Circle"} size={20} color={marked ? p.infoForeground : p.secondaryLabel} />
    </View>
  ) : showQuick ? (
    quickControls
  ) : (
    <>
      <StatusFade name={`words:${thread.key}`} id={status?.label ?? "none"}>
        <WordsContext.Provider value={WORDS[show.statusLook]}>
          <StatusTrailing thread={thread} ui={ui} now={resolvedNow} nested={nested} iconOnly={lines < 3} repliedAt={repliedAt} />
        </WordsContext.Provider>
      </StatusFade>
      {ui.compact ? (
        <RowAction
          ui={ui}
          icon={moreAction.icon}
          label={moreAction.label}
          onPress={moreAction.run}
          testID={`t3-sidebar-more-${thread.agentId}`}
        />
      ) : null}
    </>
  );

  const surface = {
    marginHorizontal: 2,
    marginVertical: show.cardRows ? 3 : lines < 3 ? 0 : 2,
    borderRadius: ui.radius,
    userSelect: "none",
    backgroundColor: marked
      ? withAlpha(p.infoForeground, hover ? 0.24 : 0.17)
      : selected
      ? p.sidebarRowActive
      : hover
        ? p.sidebarRowHover
        : show.cardRows ? p.surfaceRaised : "transparent",
    // T3 Code only draws the inset hairline ring on light themes.
    borderWidth: 1,
    borderColor:
      marked ? withAlpha(p.infoForeground, 0.45) : ui.light && (selected || hover) ? withAlpha(p.sidebarBorder, 0.7) : show.cardRows ? p.sidebarBorder : "transparent",
  } as const;
  const rowHeight = lines === 3 ? (ui.compact ? 82 : 78) : lines === 2 ? (ui.compact ? 54 : 46) : ui.compact ? 44 : 36;
  const edgeMark =
    show.statusEdge || show.statusLook !== "mark" ? (
      <StatusFade fill name={`picture:${thread.key}`} id={`${status?.label}:${show.statusLook}`}>
        <StatusPicture look={show.statusLook} mark={status} height={rowHeight} ui={ui} />
        {show.statusEdge && status ? <StatusEdge color={status.color} ui={ui} /> : null}
      </StatusFade>
    ) : null;
  // All rows move with the setting, so titles stay in line.
  const inset = { paddingLeft: show.statusEdge ? 13 : 9, paddingRight: 9 };

  const branch = thread.branch?.trim();
  const machineMark = show.showMachine ? (
    <View
      testID="t3-sidebar-machine"
      // The machine gives way last: the branch and labels are cut first.
      style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}
    >
      <Icon name={machineIcon(thread.hostLabel)} size={14} color={p.iconMuted} />
      <Text
        numberOfLines={1}
        style={{ flexShrink: 1, color: p.secondaryLabel, fontSize: ui.font.small, lineHeight: 16 }}
      >
        {thread.hostLabel}
      </Text>
    </View>
  ) : null;
  const branchMark = show.showBranch && branch ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                flexShrink: 100000,
                minWidth: 12,
                overflow: "hidden",
              }}
            >
              <View style={{ flexShrink: 0 }}><Icon name="GitBranch" size={12} color={p.iconMuted} /></View>
              <Text
                numberOfLines={1}
                style={{
                  color: p.secondaryLabel,
                  fontSize: ui.font.small,
                  lineHeight: 16,
                  maxWidth: 132,
                }}
              >
                {branch}
              </Text>
            </View>
          ) : null;
  const provider = providerId(thread.provider);
  const providerMark = (
    <View style={{ opacity: 0.6, flexShrink: 0 }}>
      <ProviderIcon
        provider={provider}
        hostId={thread.serverId}
        size={14}
        color={providerColor(provider, ui)}
      />
    </View>
  );

  const diff = thread.diffStat;
  const hasDiff = show.showChanges && diff !== null && (diff.additions > 0 || diff.deletions > 0);
  const pr = show.showPullRequest ? thread.pullRequest : null;

  const changeMarks = (
    <>
      {hasDiff && diff ? (
        <Text
          numberOfLines={1}
          style={{
            fontSize: ui.font.small,
            lineHeight: 16,
            fontWeight: "500",
            fontVariant: ["tabular-nums"],
            flexShrink: 0,
          }}
        >
          <Text style={{ color: p.successForeground }}>+{formatCount(diff.additions)}</Text>
          <Text style={{ color: p.secondaryLabel }}> </Text>
          <Text style={{ color: p.errorForeground }}>-{formatCount(diff.deletions)}</Text>
        </Text>
      ) : null}
      {show.showCommits && thread.aheadBehind && (thread.aheadBehind.ahead > 0 || thread.aheadBehind.behind > 0) ? (
        <Text
          numberOfLines={1}
          style={{
            color: p.secondaryLabel,
            fontSize: ui.font.small,
            lineHeight: 16,
            fontVariant: ["tabular-nums"],
            flexShrink: 0,
          }}
        >
          {thread.aheadBehind.ahead > 0 ? `↑${thread.aheadBehind.ahead}` : ""}
          {thread.aheadBehind.ahead > 0 && thread.aheadBehind.behind > 0 ? " " : ""}
          {thread.aheadBehind.behind > 0 ? `↓${thread.aheadBehind.behind}` : ""}
        </Text>
      ) : null}
      {show.showCommits && thread.isDirty ? (
        <View
          accessibilityLabel="Uncommitted changes"
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: p.warning,
            flexShrink: 0,
          }}
        />
      ) : null}
      {show.showLabels && thread.labels.length > 0 ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            flexShrink: 100000,
            minWidth: 11,
          overflow: "hidden",
          }}
        >
          <View style={{ flexShrink: 0 }}><Icon name="Tag" size={11} color={p.iconMuted} /></View>
          <Text
            numberOfLines={1}
            style={{
              color: p.secondaryLabel,
              fontSize: ui.font.tiny,
              lineHeight: 15,
              maxWidth: 74,
            }}
          >
            {thread.labels[0]}
            {thread.labels.length > 1 ? ` +${thread.labels.length - 1}` : ""}
          </Text>
        </View>
      ) : null}
    </>
  );
  // One number: the subagents, or the background tasks when nothing else runs. The details tell both.
  // What the line under the chat counts is left out.
  const listed = shownWork(thread, show);
  const subagents = listed.subagents ? 0 : thread.subagents;
  const backgroundTasks = listed.tasks ? 0 : thread.backgroundTasks;
  const agentMarks = !show.showAgents ? null : (
    <>
      {subagents > 0 || backgroundTasks > 0 ? (
        <View
          testID={subagents > 0 ? "t3-sidebar-tasks" : "t3-sidebar-background"}
          {...webTitle(subagents > 0 ? subagentsText(thread) : backgroundText(thread))}
          style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 }}
        >
          <Icon name={subagents > 0 ? "Bot" : "Terminal"} size={14} color={p.iconMuted} />
          <Text style={{ color: p.secondaryLabel, fontSize: ui.font.small, lineHeight: 16, fontVariant: ["tabular-nums"] }}>
            {subagents > 0 ? subagentsLabel(thread) : backgroundTasks}
          </Text>
        </View>
      ) : null}
      {thread.ultracode ? (
        <View testID="t3-sidebar-ultracode" {...webTitle("Ultracode is on")} style={{ flexShrink: 0 }}>
          <Icon name="Workflow" size={13} color={p.indigo} />
        </View>
      ) : null}
    </>
  );
  const pinMark = pinned ? (
    <PinMark ui={ui} title={thread.title} onPress={ui.compact && !show.tapToUnpin ? null : () => callbacks.unpin(thread)} />
  ) : null;

  const swipe: Swipe | undefined = !ui.compact
    ? undefined
    : settled
      ? { verb: "Restore", icon: "Undo2", color: "#426ae9", blocked: false, run: () => callbacks.restore(thread) }
      : { verb: "Settle", icon: "Check", color: "#07835c", blocked: settleBlocked || !canSettle(thread.agent).ok, run: () => callbacks.settle(thread) };
  // The outer box carries the drag key and, in a group, the connector to the heading.
  const frame = (row: React.ReactNode) => (
    <DragBox rowKey={thread.key} draggable={draggable} swipe={swipe} style={nested ? { paddingLeft: 20 } : undefined}>
      {nested ? (
        <View
          testID="t3-sidebar-rail"
          pointerEvents="none"
          style={{ position: "absolute", left: 14, top: 0, bottom: 0, width: 8, opacity: groupActive ? 0.4 : 0.2 }}
        >
          {last ? null : (
            <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 1, backgroundColor: p.sidebarForeground }} />
          )}
          <View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 8,
              height: lines === 2 ? 17 : ui.compact ? 22 : 18,
              borderColor: p.sidebarForeground,
              borderLeftWidth: 1,
              borderBottomWidth: 1,
              borderBottomLeftRadius: 4,
            }}
          />
        </View>
      ) : null}
      {row}
      {below}
    </DragBox>
  );

  if (lines < 3) {
    return frame(
      <View
        ref={rowRef}
        onPointerEnter={() => {
        setHover(true);
        callbacks.inspect(thread, rowRef.current);
      }}
        onPointerLeave={() => {
        setHover(false);
        callbacks.inspect(thread, null);
      }}
        style={surface}
      >
        {edgeMark}
      <StateFlash flash={flash} motion={motion} ui={ui} />
        <Pressable
          testID={`t3-sidebar-row-${thread.agentId}`}
          accessibilityRole="button"
          accessibilityLabel={`${thread.title}. ${accessibilityStatus(thread, now, repliedAt)}`}
          accessibilityHint="Opens the chat. Right-click or long press for actions."
          accessibilityState={{ selected: selected || marked }}
          aria-selected={selected || marked}
          onPress={(event) => callbacks.openThread(thread, event)}
          onLongPress={longPress}
          onPressOut={touch?.letGo}
          delayLongPress={420}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={({ pressed }) => ({
            height: lines === 2 ? (ui.compact ? 54 : 46) : ui.compact ? 44 : 36,
            justifyContent: "center",
            ...inset,
            opacity: pressed ? 0.78 : busy && !nested && !lit && !ui.own ? 0.7 : 1,
          })}
        >
          <View style={{ height: lines === 2 ? 22 : 28, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View
            testID={lit || selected || !(settled || snoozed) ? undefined : "t3-sidebar-dimmed-mark"}
            style={{ opacity: lit || selected || !(settled || snoozed) ? 1 : 0.4 }}
          >
            <ProjectMark thread={thread} name={projectLine} ui={ui} gray={(settled || snoozed) && !lit && !selected} />
          </View>
          {pinMark}
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: settled || snoozed ? (receded && !lit ? p.secondaryLabel : p.sidebarForeground) : titleColor,
              fontSize: ui.font.title,
              lineHeight: ui.line.title,
              fontWeight: receded ? "400" : "500",
            }}
          >
            {thread.title}
          </Text>
          <View
            style={{
              height: 28,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 1,
              marginRight: -4,
              flexShrink: 0,
            }}
          >
            {quickSlot}
          </View>
          </View>
          {lines === 2 ? (
            <View style={{ height: 16, flexDirection: "row", alignItems: "center", gap: 6, overflow: "hidden" }}>
              {machineMark}
              {branchMark}
              {changeMarks}
              <View style={{ flex: 1, minWidth: 2 }} />
              {pr ? <PullRequestBadge pr={pr} ui={ui} /> : null}
          {agentMarks}
              {providerMark}
            </View>
          ) : null}
        </Pressable>
      </View>,
    );
  }

  return frame(
    <View
      ref={rowRef}
      onPointerEnter={() => {
        setHover(true);
        callbacks.inspect(thread, rowRef.current);
      }}
      onPointerLeave={() => {
        setHover(false);
        callbacks.inspect(thread, null);
      }}
      style={surface}
    >
      {edgeMark}
      <StateFlash flash={flash} motion={motion} ui={ui} />
      <Pressable
        testID={`t3-sidebar-row-${thread.agentId}`}
        accessibilityRole="button"
        accessibilityLabel={`${thread.title}. ${projectLine}. ${accessibilityStatus(thread, resolvedNow, repliedAt)}`}
        accessibilityHint="Opens the chat. Right-click or long press for actions."
        accessibilityState={{ selected: selected || marked }}
          aria-selected={selected || marked}
        onPress={(event) => callbacks.openThread(thread, event)}
        onLongPress={longPress}
        onPressOut={touch?.letGo}
        delayLongPress={420}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          ...inset,
          paddingVertical: ui.compact ? 9 : 7,
          opacity: pressed ? 0.78 : busy && !lit && !ui.own ? 0.7 : 1,
        })}
      >
        {/* Line 1: project icon, project name, pin, and the status/hover slot. */}
        <View style={{ height: 20, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            }}
          >
            <ProjectMark thread={thread} name={projectLine} ui={ui} />
            {pinMark}
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: p.secondaryLabel,
                fontSize: ui.font.small,
                lineHeight: 16,
                fontWeight: "400",
              }}
            >
              {projectLine}
            </Text>
            {thread.isSubagent ? (
              <View
                style={{
                  paddingHorizontal: 4,
                  borderRadius: 4,
                  borderWidth: 1,
                  borderColor: p.sidebarBorder,
                }}
              >
                <Text
                  style={{
                    color: p.secondaryLabel,
                    fontSize: Math.max(9, ui.font.tiny - 1),
                    lineHeight: ui.line.tiny,
                    fontWeight: "500",
                  }}
                >
                  subagent
                </Text>
              </View>
            ) : null}
          </View>
          <View
            style={{
              height: 28,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 1,
              marginRight: -6,
              flexShrink: 0,
            }}
          >
            {quickSlot}
          </View>
        </View>

        {/* Line 2: title. */}
        <View
          style={{
            marginTop: 4,
            height: 20,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: titleColor,
              fontSize: ui.font.title,
              lineHeight: ui.line.title,
              fontWeight: receded ? "400" : "500",
            }}
          >
            {thread.title}
          </Text>
        </View>

        {/* Line 3: machine, branch, diff and labels on the left; PR and provider on the right.
            T3 Code shows the machine on every chat, so this line is always there. */}
        <View
          style={{
            marginTop: 2,
            height: 16,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            overflow: "hidden",
          }}
        >
          {machineMark}
          {branchMark}
          {changeMarks}
          <View style={{ flex: 1, minWidth: 2 }} />
          {pr ? <PullRequestBadge pr={pr} ui={ui} /> : null}
          {agentMarks}
          {providerMark}
        </View>
      </Pressable>
    </View>,
  );
}, sameRow);
