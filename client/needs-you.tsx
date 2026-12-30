import { useState } from "react";
import { Pressable } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text } from "./text";
import { webTitle, withAlpha, type UI } from "./ui";

/** Set by the sidebar while it is mounted, for the shortcut, which runs outside of it. */
export const nextChat: { go: (() => void) | null } = { go: null };

/** Leaves only the chats that wait for you, and says how many there are. */
export function NeedsYouButton({ count, on, ui, onPress }: { count: number; on: boolean; ui: UI; onPress: () => void }) {
  const [hover, setHover] = useState(false);
  const { p } = ui;
  const color = count > 0 ? p.warningForeground : on ? p.sidebarForeground : p.iconMuted;
  const label = `Needs you: ${count} ${count === 1 ? "chat" : "chats"}. ${on ? "Show all chats" : "Show only these"}`;
  return (
    <Pressable
      testID="t3-sidebar-needs-you"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      aria-pressed={on}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={onPress}
      {...webTitle(label)}
      style={({ pressed }) => ({
        height: ui.smallHit, minWidth: ui.smallHit, paddingHorizontal: 5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3,
        borderRadius: ui.innerRadius, opacity: pressed ? 0.62 : 1,
        backgroundColor: on ? withAlpha(p.warningForeground, 0.18) : hover ? ui.hover : "transparent",
      })}
    >
      <Icon name="BellDot" size={ui.compact ? 20 : 16} color={color} />
      {count > 0 ? <Text style={{ color, fontSize: ui.font.small, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count > 99 ? "99+" : count}</Text> : null}
    </Pressable>
  );
}
