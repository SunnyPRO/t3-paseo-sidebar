import { useState } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { OpenTab, Thread } from "./model";
import { Text } from "./text";
import { webTitle, type UI } from "./ui";

function TabRow({ tab, last, active, ui, onOpen }: { tab: OpenTab; last: boolean; active: boolean; ui: UI; onOpen: () => void }) {
  const { p } = ui;
  const [hover, setHover] = useState(false);
  const height = ui.compact ? 40 : 28;
  const line = { position: "absolute", left: 0, top: 0, width: 1, backgroundColor: p.sidebarForeground } as const;
  return (
    <View style={{ paddingLeft: 20 }}>
      <View pointerEvents="none" style={{ position: "absolute", left: 14, top: 0, bottom: 0, width: 8, opacity: active ? 0.4 : 0.2 }}>
        {last ? null : <View style={{ ...line, bottom: 0 }} />}
        <View
          style={{
            position: "absolute", left: 0, top: 0, width: 8, height: height / 2, borderColor: p.sidebarForeground,
            borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: 4,
          }}
        />
      </View>
      <Pressable
        testID="t3-sidebar-tab"
        accessibilityRole="button"
        accessibilityLabel={`${tab.kind}: ${tab.title}`}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        onPress={onOpen}
        {...webTitle(tab.title === tab.kind ? tab.kind : `${tab.kind}: ${tab.title}`)}
        style={({ pressed }) => ({
          height, flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 2, paddingLeft: 9, paddingRight: 11,
          borderRadius: ui.radius, opacity: pressed ? 0.78 : 1, backgroundColor: hover && !ui.compact ? p.sidebarRowHover : "transparent",
        })}
      >
        <Icon name={tab.icon} size={14} color={p.iconMuted} />
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: p.secondaryLabel, fontSize: ui.font.small, lineHeight: 16 }}>{tab.title}</Text>
      </Pressable>
    </View>
  );
}

/** Under a group's chats: the terminals and other tabs open in their workspaces. */
export function TabRows({ threads, active, ui, onOpen }: { threads: readonly Thread[]; active: boolean; ui: UI; onOpen: (thread: Thread, tab: OpenTab) => void }) {
  const rows = threads.flatMap((thread) => thread.openTabs.map((tab) => ({ thread, tab })));
  return (
    <>
      {rows.map(({ thread, tab }, index) => (
        <TabRow key={`${thread.key}:${tab.key}`} tab={tab} last={index === rows.length - 1} active={active} ui={ui} onOpen={() => onOpen(thread, tab)} />
      ))}
    </>
  );
}
