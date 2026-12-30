import { useState } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { Preferences } from "../shared/preferences";
import { StateFlash, type Flash, type FlashMotion } from "./flash";
import { headingStatus } from "./group";
import { insideText, type Thread } from "./model";
import { statusIcons } from "./status-icons";
import { Text } from "./text";
import { Turning } from "./turning";
import { type UI } from "./ui";

/** Under the first chat of a workspace: what else is in there. It opens; the chat above opens itself. */
export function InsideLine({ top, inside, show, open, active, replied, flash, motion, ui, onToggle }: {
  top: Thread;
  /** The other chats. */
  inside: readonly Thread[];
  show: Preferences;
  open: boolean;
  /** The open chat is one of them. */
  active: boolean;
  replied: boolean;
  flash: Flash | null;
  motion: FlashMotion;
  ui: UI;
  onToggle: () => void;
}) {
  const { p } = ui;
  const [hover, setHover] = useState(false);
  // While it is open the rows tell their own state.
  const status = open ? null : headingStatus(inside, ui);
  const text = insideText(top, inside, show);
  const small = { fontSize: ui.font.small, lineHeight: 16 } as const;
  return (
    <View style={{ marginHorizontal: 2, borderRadius: ui.radius, backgroundColor: active && !open ? p.sidebarRowActive : hover && !ui.compact ? p.sidebarRowHover : "transparent" }}>
      <StateFlash flash={open ? null : flash} motion={motion} ui={ui} />
      <Pressable
        testID={`t3-sidebar-inside-${top.agentId}`}
        accessibilityRole="button"
        accessibilityLabel={`${text} in the workspace of ${top.title}${status ? `, ${status.label}` : ""}${replied && !open ? ", new reply" : ""}`}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        onPress={onToggle}
        style={{ minHeight: ui.compact ? 40 : 26, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 9, paddingRight: 9 }}
      >
        <View style={{ width: 16, alignItems: "center", transform: [{ rotate: open ? "0deg" : "-90deg" }] }}>
          <Icon name="ChevronDown" size={12} color={p.iconMuted} />
        </View>
        <Text numberOfLines={1} style={{ ...small, flex: 1, minWidth: 0, color: active && !open ? p.sidebarForeground : p.secondaryLabel }}>{text}</Text>
        {replied && !open ? <Icon icon={statusIcons(p.sidebar).replied} size={14} color={p.successForeground} /> : null}
        {status ? (
          <View testID="t3-sidebar-inside-status" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {typeof status.icon === "string" ? (
              <Turning><Icon name={status.icon} size={14} color={status.color} /></Turning>
            ) : (
              <Icon icon={status.icon} size={14} color={status.color} />
            )}
            <Text style={{ ...small, color: status.color }}>{status.label}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
