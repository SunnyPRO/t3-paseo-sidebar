import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, Text, View } from "react-native";
import { Icon, ProjectIcon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { formatElapsed, formatRelative, formatWakeShort } from "../shared/state";
import { providerId, type PullRequestInfo, type Thread } from "./model";
import { withAlpha, type UI } from "./ui";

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
function projectLineOf(thread: Thread, multiHost: boolean): string {
  const project = thread.projectName?.trim();
  const workspace = thread.workspaceName?.trim();
  const title = thread.title.trim();
  const primary =
    project ||
    (workspace && normalizedName(workspace) !== normalizedName(title) ? workspace : null) ||
    workspace ||
    "No project";
  return multiHost ? `${thread.hostLabel} · ${primary}` : primary;
}

function prColor(pr: PullRequestInfo, ui: UI): string {
  const { p } = ui;
  if (pr.state.toLowerCase() === "merged" || pr.isMerged) return "#a78bfa";
  if (pr.state.toLowerCase() === "closed" || pr.checksStatus === "failure") return p.errorForeground;
  if (pr.checksStatus === "success") return p.successForeground;
  if (pr.isDraft) return p.secondaryLabel;
  return p.infoForeground;
}

/** Port of T3 Code's `status-pulse` keyframes: bright hold, step down to 0.5, then back. */
function useStatusPulse(active: boolean): Animated.Value {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active) {
      opacity.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.5,
          duration: 650,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.delay(620),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 430,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.delay(300),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, opacity]);
  return opacity;
}

function workingStart(thread: Thread): number {
  const lastUser = thread.agent.lastUserMessageAt
    ? Date.parse(thread.agent.lastUserMessageAt)
    : Number.NaN;
  for (const candidate of [thread.startedAt, lastUser, thread.activityAt]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  }
  return thread.activityAt;
}

function WorkingTimer({ thread, ui, label }: { thread: Thread; ui: UI; label: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const opacity = useStatusPulse(true);
  const elapsed = formatElapsed(workingStart(thread), now);
  const color = ui.p.infoForeground;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
      <Animated.View style={{ opacity }}>
        <Icon
          name={label === "Waiting" ? "CircleDotDashed" : "CircleDashed"}
          size={14}
          color={color}
        />
      </Animated.View>
      <Text
        numberOfLines={1}
        style={{
          color,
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
            color,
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
  trailing,
}: {
  icon: string;
  label: string;
  color: string;
  ui: UI;
  trailing?: string;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
      <Icon name={icon} size={14} color={color} />
      <Text
        numberOfLines={1}
        style={{
          color,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "500",
          flexShrink: 0,
        }}
      >
        {label}
      </Text>
      {trailing ? (
        <Text
          numberOfLines={1}
          style={{
            color,
            fontSize: ui.font.small,
            lineHeight: ui.line.small,
            fontVariant: ["tabular-nums"],
          }}
        >
          {trailing}
        </Text>
      ) : null}
    </View>
  );
}

/** T3 Code's top-right status slot: status wins over time; settled/snoozed recede. */
function StatusTrailing({
  thread,
  ui,
  now,
  variant,
}: {
  thread: Thread;
  ui: UI;
  now: number;
  variant: "card" | "slim";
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
  if (thread.lane === "settled") return relative;
  if (thread.pendingInput === "approval") {
    return <StatusLabel icon="ShieldAlert" label="Approval" color={p.warningForeground} ui={ui} />;
  }
  if (thread.pendingInput === "question") {
    return <StatusLabel icon="CircleHelp" label="Input" color={p.indigo} ui={ui} />;
  }
  if (thread.error) {
    return <StatusLabel icon="CircleAlert" label="Failed" color={p.errorForeground} ui={ui} />;
  }
  if (thread.working || thread.lane === "working") {
    return (
      <WorkingTimer
        thread={thread}
        ui={ui}
        label={thread.waiting ? "Waiting" : "Working"}
      />
    );
  }
  if (thread.finished) {
    return <StatusLabel icon="CircleCheck" label="Done" color={p.successForeground} ui={ui} />;
  }
  if (thread.attention) {
    return <StatusLabel icon="UserRound" label="Needs you" color={p.indigo} ui={ui} />;
  }
  if (variant === "slim") {
    return (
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
  }
  return relative;
}

function accessibilityStatus(thread: Thread, now: number): string {
  if (thread.lane === "snoozed") return `Snoozed ${formatWakeShort(thread.snoozeUntil, now)}`;
  if (thread.lane === "settled") return "Settled";
  if (thread.pendingInput === "question") return "Needs input";
  if (thread.pendingInput === "approval") return "Approval requested";
  if (thread.error) return "Error";
  if (thread.working || thread.lane === "working") {
    return thread.waiting ? "Waiting on background work" : "Working";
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

export type ThreadRowCallbacks = {
  openThread: (thread: Thread) => void;
  openMenu: (thread: Thread, position?: { x: number; y: number }) => void;
  settle: (thread: Thread) => void;
  restore: (thread: Thread) => void;
  openSnooze: (thread: Thread) => void;
  wake: (thread: Thread) => void;
};

export type ThreadRowProps = {
  thread: Thread;
  selected: boolean;
  multiHost: boolean;
  showBranch: boolean;
  now: number;
  ui: UI;
  /** Cards for Pinned/Active/Working; slim rows for the Snoozed and Settled shelves. */
  variant?: "card" | "slim";
  callbacks: ThreadRowCallbacks;
};

export const ThreadRow = memo(function ThreadRow({
  thread,
  selected,
  multiHost,
  showBranch,
  now,
  ui,
  variant = "card",
  callbacks,
}: ThreadRowProps) {
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const rowRef = useRef<View | null>(null);
  const { p } = ui;

  const resolvedNow = thread.working || thread.lane === "working" ? Date.now() : now;
  const projectLine = useMemo(() => projectLineOf(thread, multiHost), [thread, multiHost]);
  const settled = thread.lane === "settled";
  const snoozed = thread.lane === "snoozed";
  const receded = (settled || snoozed) && !hover && !focused && !selected;
  const showQuick = !ui.compact && (hover || focused);
  const pinned = thread.lane === "pinned";

  const openMenuAtPointer = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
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

  const primaryAction = settled
    ? { icon: "Undo2", text: undefined as string | undefined, label: `Restore ${thread.title}`, run: () => callbacks.restore(thread) }
    : snoozed
      ? { icon: "AlarmClockOff", text: undefined, label: `Wake ${thread.title}`, run: () => callbacks.wake(thread) }
      : { icon: "Check", text: "Settle", label: `Settle ${thread.title}`, run: () => callbacks.settle(thread) };
  const snoozeAction = { icon: "AlarmClock", label: `Snooze ${thread.title}`, run: () => callbacks.openSnooze(thread) };
  const moreAction = { icon: "MoreHorizontal", label: `More actions for ${thread.title}`, run: () => callbacks.openMenu(thread) };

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
      <RowAction
        ui={ui}
        icon={moreAction.icon}
        label={moreAction.label}
        onPress={moreAction.run}
        testID={`t3-sidebar-more-${thread.agentId}`}
      />
    </>
  );

  const quickSlot = showQuick ? (
    quickControls
  ) : (
    <>
      <StatusTrailing thread={thread} ui={ui} now={resolvedNow} variant={variant} />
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
    marginVertical: 1,
    borderRadius: ui.radius,
    backgroundColor: selected
      ? p.sidebarRowActive
      : hover
        ? p.sidebarRowHover
        : "transparent",
    // T3 Code only draws the inset hairline ring on light themes.
    borderWidth: 1,
    borderColor:
      ui.light && (selected || hover) ? withAlpha(p.sidebarBorder, 0.7) : "transparent",
  } as const;

  if (variant === "slim") {
    return (
      <View
        ref={rowRef}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        style={surface}
      >
        <Pressable
          testID={`t3-sidebar-row-${thread.agentId}`}
          accessibilityRole="button"
          accessibilityLabel={`${thread.title}. ${accessibilityStatus(thread, now)}`}
          accessibilityHint="Opens the chat. Right-click or long press for actions."
          accessibilityState={{ selected }}
          onPress={() => callbacks.openThread(thread)}
          onLongPress={() => callbacks.openMenu(thread)}
          delayLongPress={420}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={({ pressed }) => ({
            height: ui.compact ? 44 : 36,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 8,
            opacity: pressed ? 0.78 : 1,
          })}
        >
          {pinned ? <Icon name="Pin" size={12} color={p.secondaryLabel} /> : null}
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: receded ? p.secondaryLabel : p.sidebarForeground,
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
        </Pressable>
      </View>
    );
  }

  const branch = thread.branch?.trim();
  const diff = thread.diffStat;
  const hasDiff = diff !== null && (diff.additions > 0 || diff.deletions > 0);
  const pr = thread.pullRequest;

  return (
    <View
      ref={rowRef}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={surface}
    >
      <Pressable
        testID={`t3-sidebar-row-${thread.agentId}`}
        accessibilityRole="button"
        accessibilityLabel={`${thread.title}. ${projectLine}. ${accessibilityStatus(thread, resolvedNow)}`}
        accessibilityHint="Opens the chat. Right-click or long press for actions."
        accessibilityState={{ selected }}
        onPress={() => callbacks.openThread(thread)}
        onLongPress={() => callbacks.openMenu(thread)}
        delayLongPress={420}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          paddingHorizontal: 9,
          paddingVertical: ui.compact ? 9 : 8,
          opacity: pressed ? 0.78 : 1,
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
              gap: 5,
            }}
          >
            <View style={{ opacity: receded ? 0.55 : 1, width: 16, height: 16 }}>
              {thread.projectRef ? (
                <ProjectIcon
                  project={thread.projectRef}
                  size={16}
                  displayName={thread.projectName ?? undefined}
                />
              ) : (
                <Icon name="Folder" size={15} color={p.iconMuted} />
              )}
            </View>
            {pinned ? <Icon name="Pin" size={12} color={p.secondaryLabel} /> : null}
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
            height: ui.line.title,
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: receded ? p.secondaryLabel : p.sidebarForeground,
              fontSize: ui.font.title,
              lineHeight: ui.line.title,
              fontWeight: receded ? "400" : "500",
            }}
          >
            {thread.title}
          </Text>
        </View>

        {/* Line 3: branch, diff, labels on the left; PR and provider identity on the right. */}
        <View
          style={{
            marginTop: 2,
            height: 18,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            overflow: "hidden",
          }}
        >
          {showBranch && branch ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                flexShrink: 1,
                minWidth: 0,
                opacity: receded ? 0.75 : 1,
              }}
            >
              <Icon name="GitBranch" size={12} color={p.iconMuted} />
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
          ) : (
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                minWidth: 0,
                color: p.secondaryLabel,
                fontSize: ui.font.small,
                lineHeight: 16,
                opacity: receded ? 0.75 : 1,
              }}
            >
              {thread.model?.trim() || thread.provider}
            </Text>
          )}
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
          {thread.aheadBehind && (thread.aheadBehind.ahead > 0 || thread.aheadBehind.behind > 0) ? (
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
          {thread.isDirty ? (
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
          {thread.labels.length > 0 ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                flexShrink: 1,
                minWidth: 0,
              }}
            >
              <Icon name="Tag" size={11} color={p.iconMuted} />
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
          <View style={{ flex: 1, minWidth: 2 }} />
          {pr ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
                flexShrink: 0,
              }}
            >
              <Icon name="GitPullRequest" size={12} color={prColor(pr, ui)} />
              <Text
                numberOfLines={1}
                style={{
                  color: prColor(pr, ui),
                  fontSize: ui.font.small,
                  lineHeight: 16,
                  fontWeight: "500",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {pr.number !== null ? `#${pr.number}` : "PR"}
              </Text>
            </View>
          ) : null}
          <View style={{ opacity: 0.7, flexShrink: 0 }}>
            <ProviderIcon
              provider={providerId(thread.provider)}
              hostId={thread.serverId}
              size={14}
              color={p.secondaryLabel}
            />
          </View>
        </View>
      </Pressable>
    </View>
  );
});
