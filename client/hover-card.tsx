/// <reference lib="dom" />
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, View } from "react-native";
import { Text } from "./text";
import { Icon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { machineIcon } from "../shared/machine";
import { backgroundText, providerId, subagentsText, type Thread } from "./model";
import { formatElapsed } from "../shared/state";
import { accessibilityStatus, ProjectMark, projectLineOf, providerColor, workingStart } from "./row";
import type { Peek } from "./touch-drag";
import { withAlpha, type UI } from "./ui";

export type HoverTarget = { key: string; top: number; right: number };

const WIDTH = 300;

const isRunning = (thread: Thread) => thread.lane !== "settled" && thread.lane !== "snoozed" && !thread.pendingInput && !thread.error && (thread.working || thread.lane === "working");

/** The time, moving on each second while the chat works. */
function useSeconds(thread: Thread): number {
  const [now, setNow] = useState(() => Date.now());
  const running = isRunning(thread);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

/** The status in words, with how long a working chat has been at it. */
function statusLine(thread: Thread, now: number, repliedAt: number | null): string {
  const status = accessibilityStatus(thread, now, repliedAt);
  if (isRunning(thread)) return `${status} · ${formatElapsed(workingStart(thread), now)}`;
  return /^\d+[a-z]+$/.test(status) ? `Last active ${status} ago` : status;
}

/**
 * T3 Code's thread hover card: everything the row has to cut short, in full.
 * Drawn hidden in the sidebar and shown as a copy on the page body, where nothing can clip it.
 */
export function HoverCard({
  thread,
  target,
  repliedAt,
  ui,
}: {
  thread: Thread;
  target: HoverTarget;
  repliedAt: number | null;
  ui: UI;
}) {
  const ref = useRef<View | null>(null);
  // Here and not in the details: each second needs a new copy.
  const now = useSeconds(thread);
  useLayoutEffect(() => {
    const node = ref.current as unknown as HTMLElement | null;
    if (!node?.cloneNode) return;
    const copy = node.cloneNode(true) as HTMLElement;
    const view = node.ownerDocument.defaultView!;
    const left = Math.min(target.right + 8, view.innerWidth - WIDTH - 8);
    const top = Math.max(8, Math.min(target.top, view.innerHeight - node.offsetHeight - 8));
    Object.assign(copy.style, { position: "fixed", left: `${left}px`, top: `${top}px`, opacity: "1", zIndex: "9998" });
    copy.dataset.testid = "t3-sidebar-hover-card";
    node.ownerDocument.body.append(copy);
    return () => copy.remove();
  });

  const { p } = ui;
  return (
    <View
      ref={ref}
      pointerEvents="none"
      aria-hidden
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: WIDTH,
        opacity: 0,
        padding: 10,
        gap: 6,
        backgroundColor: p.surfaceOverlay,
        borderColor: p.border,
        borderWidth: 1,
        borderRadius: ui.outerRadius,
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
      }}
    >
      <ThreadDetails thread={thread} now={now} repliedAt={repliedAt} ui={ui} />
    </View>
  );
}

/** The same card on a phone, while a finger holds the row. Above the row if it fits, where the hand hides nothing, else below. */
export function PeekCard({ thread, peek, repliedAt, ui }: { thread: Thread; peek: Peek; repliedAt: number | null; ui: UI }) {
  const shown = useRef(new Animated.Value(0)).current;
  /** Known after the first, invisible, drawing. */
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (height > 0) Animated.timing(shown, { toValue: 1, duration: 120, useNativeDriver: Platform.OS !== "web" }).start();
  }, [height, shown]);
  const { p } = ui;
  const { root, row } = peek;
  const above = row.y - root.y;
  const under = above + row.height + 8;
  const last = root.height - height - 8;
  // In a sidebar too short for either, the card covers the row: it names the chat itself.
  const top = above - height >= 16 ? above - height - 8 : Math.max(8, Math.min(under, last));
  return (
    <Animated.View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 30, opacity: shown }}>
      <View
        style={{
          position: "absolute", left: row.x - root.x, top: above, width: row.width, height: row.height,
          borderRadius: ui.radius, borderWidth: 2, borderColor: withAlpha(p.sidebarForeground, 0.35),
        }}
      />
      <Animated.View
        testID="t3-sidebar-peek"
        onLayout={(event) => {
          const { height: drawn } = event.nativeEvent.layout;
          setHeight((known) => known || drawn);
        }}
        style={{
          position: "absolute", left: 8, right: 8, top, padding: 14, gap: 6,
          backgroundColor: p.surfaceOverlay, borderColor: p.border, borderWidth: 1, borderRadius: 14, elevation: 12,
          transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
        }}
      >
        <Text style={{ color: p.sidebarForeground, fontSize: ui.font.body, lineHeight: ui.line.body, fontWeight: "600" }}>{thread.title}</Text>
        <LiveDetails thread={thread} repliedAt={repliedAt} ui={ui} large />
      </Animated.View>
    </Animated.View>
  );
}

/** The details with a running clock. */
export function LiveDetails(props: Omit<Parameters<typeof ThreadDetails>[0], "now">) {
  return <ThreadDetails {...props} now={useSeconds(props.thread)} />;
}

/** Everything a row cuts short, one fact per line. Phones also show it in the chat's menu. */
function ThreadDetails({
  thread,
  now,
  repliedAt,
  ui,
  large = false,
}: {
  thread: Thread;
  now: number;
  repliedAt: number | null;
  ui: UI;
  /** For touch: bigger text, and the title is drawn by whoever shows it. */
  large?: boolean;
}) {
  const { p } = ui;
  const provider = providerId(thread.provider);
  const project = projectLineOf(thread);
  const text = { flex: 1, minWidth: 0, color: withAlpha(p.sidebarForeground, 0.8), fontSize: large ? ui.font.body : 12, lineHeight: large ? ui.line.body : 16 } as const;
  const line = (key: string, icon: React.ReactNode, value: string) => (
    <View key={key} style={{ flexDirection: "row", gap: 8 }}>
      <View style={{ width: 16, height: large ? ui.line.body : 16, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      <Text style={text}>{value}</Text>
    </View>
  );
  const icon = (name: string) => <Icon name={name} size={13} color={p.secondaryLabel} />;
  const { diffStat: diff, aheadBehind: sync, pullRequest: pr } = thread;
  const changes = [
    diff && (diff.additions || diff.deletions) ? `+${diff.additions} −${diff.deletions} lines` : null,
    sync?.ahead ? `${sync.ahead} to push` : null,
    sync?.behind ? `${sync.behind} to pull` : null,
    thread.isDirty ? "uncommitted changes" : null,
  ].filter(Boolean);
  const agent = [thread.model ?? provider, thread.ultracode ? "Ultracode" : null].filter(Boolean).join(" · ");

  return (
    <>
      {large ? null : <Text style={{ color: p.sidebarForeground, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>{thread.title}</Text>}
      {line("status", icon("Activity"), statusLine(thread, now, repliedAt))}
      {line("project", <ProjectMark thread={thread} name={project} ui={ui} />, project)}
      {line("machine", icon(machineIcon(thread.hostLabel)), thread.hostLabel)}
      {thread.branch ? line("branch", icon("GitBranch"), thread.branch) : null}
      {thread.directory ? line("folder", icon("Folder"), thread.directory) : null}
      {changes.length > 0 ? line("changes", icon("FileDiff"), changes.join(" · ")) : null}
      {pr ? line("pr", icon("GitPullRequestArrow"), `#${pr.number ?? ""} ${pr.title}`) : null}
      {thread.labels.length > 0 ? line("labels", icon("Tag"), thread.labels.join(", ")) : null}
      {line("agent", <ProviderIcon provider={provider} hostId={thread.serverId} size={13} color={providerColor(provider, ui)} />, agent)}
      {thread.subagents > 0 ? line("tasks", icon("Bot"), subagentsText(thread)) : null}
      {thread.backgroundTasks > 0 ? line("background", icon("Terminal"), backgroundText(thread)) : null}
    </>
  );
}
