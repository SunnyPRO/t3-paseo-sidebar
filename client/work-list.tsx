import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "./text";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { Preferences } from "../shared/preferences";
import { formatRelative } from "../shared/state";
import { backgroundTasks, shownWork, workTitle, type BackgroundTask, type Thread } from "./model";
import type { UI } from "./ui";

/** The names of a chat's background tasks. Asked for only while its list is open; null until they arrive. */
function useBackgroundTasks({ ref, backgroundTasks: count }: Thread, wanted: boolean): readonly BackgroundTask[] | null | "failed" {
  const [tasks, setTasks] = useState<readonly BackgroundTask[] | null | "failed">(null);
  const { hostId, id } = ref;
  const live = wanted && count > 0;
  useEffect(() => {
    if (!live) return;
    let alive = true;
    const failed = () => void (alive && setTasks("failed"));
    let stop = () => {};
    try {
      stop = getPaseoClient(hostId).agents.ref(id).backgroundWork.subscribe(
        (items) => void (alive && setTasks(backgroundTasks(items))),
        { onError: failed },
      );
    } catch {
      // The host went away; its chats say so themselves.
      failed();
    }
    return () => {
      alive = false;
      setTasks(null);
      stop();
    };
  }, [hostId, id, live]);
  return tasks;
}

/** Under a chat: a line that opens, like a group, to the workflows, subagents and background tasks that run in it. */
export function WorkList({
  thread,
  show,
  open,
  now,
  bare = false,
  ui,
  onToggle,
  onOpenChat,
}: {
  thread: Thread;
  show: Preferences;
  open: boolean;
  now: number;
  /** Only the items: the line above them is somebody else's. */
  bare?: boolean;
  ui: UI;
  onToggle: () => void;
  onOpenChat: () => void;
}) {
  const { p } = ui;
  const [hover, setHover] = useState(false);
  const work = shownWork(thread, show);
  const tasks = useBackgroundTasks(thread, open && work.tasks);
  const title = workTitle(thread, work, Array.isArray(tasks) ? tasks.length : null);
  const unnamed = work.subagents ? thread.subagents - thread.subagentList.length : 0;
  const items = [
    ...(work.subagents ? thread.subagentList : []).map(({ id, name, kind, startedAt }) => ({
      id, name: name ?? "Name not known yet", startedAt, icon: kind === "Workflow" ? "Workflow" : "Bot",
    })),
    ...(work.tasks && Array.isArray(tasks) ? tasks : []).map((task) => ({ ...task, icon: "Terminal" })),
  ];
  const notes = [
    unnamed > 0 ? `${unnamed} without a name yet` : work.subagents && thread.moreSubagents ? "Maybe more that started earlier" : null,
    !work.tasks || Array.isArray(tasks) ? null : tasks === "failed" ? "Could not load the background tasks" : "Loading background tasks…",
  ].filter((note) => note !== null);
  const small = { color: p.secondaryLabel, fontSize: ui.font.small, lineHeight: 16 } as const;
  const line = { minHeight: ui.compact ? 32 : 24, flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 11 } as const;

  return (
    <View style={{ paddingLeft: 11 }}>
      {bare ? null : <Pressable
        testID={`t3-sidebar-work-${thread.agentId}`}
        accessibilityRole="button"
        accessibilityLabel={`${title} running in ${thread.title}`}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        onPress={onToggle}
        style={{ ...line, borderRadius: ui.radius, backgroundColor: hover && !ui.compact ? p.sidebarRowHover : "transparent" }}
      >
        <View style={{ width: 16, alignItems: "center", transform: [{ rotate: open ? "0deg" : "-90deg" }] }}>
          <Icon name="ChevronDown" size={12} color={p.iconMuted} />
        </View>
        <Icon name={work.subagents ? "Bot" : "Terminal"} size={14} color={p.iconMuted} />
        <Text numberOfLines={1} style={{ ...small, flex: 1, minWidth: 0 }}>{title}</Text>
      </Pressable>}
      {open
        ? items.map(({ id, name, icon, startedAt }) => (
            <Pressable
              key={`${icon}:${id}`}
              testID="t3-sidebar-work-item"
              accessibilityRole="button"
              accessibilityLabel={`${name}. Opens the chat.`}
              onPress={onOpenChat}
              style={{ ...line, paddingLeft: 22 }}
            >
              <Icon name={icon} size={13} color={p.iconMuted} />
              <Text numberOfLines={1} style={{ ...small, flex: 1, minWidth: 0, color: p.sidebarForeground }}>{name}</Text>
              {startedAt ? <Text style={{ ...small, fontVariant: ["tabular-nums"] }}>{formatRelative(startedAt, now)}</Text> : null}
            </Pressable>
          ))
        : null}
      {open
        ? notes.map((note) => (
            <View key={note} testID="t3-sidebar-work-more" style={{ ...line, paddingLeft: 22 }}>
              <Text numberOfLines={2} style={{ ...small, flex: 1 }}>{note}</Text>
            </View>
          ))
        : null}
    </View>
  );
}
