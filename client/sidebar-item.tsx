import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { useSidebarModel } from "./data";

export const SIDEBAR_VIEW_ID = "inbox";

export function createT3SidebarLauncher(client: PluginClientContext) {
  const controller = client.sidebarView;
  return function T3SidebarLauncher({ theme }: PluginSidebarItemProps) {
    const active = useSyncExternalStore(
      (listener) => controller.subscribe(listener),
      () => controller.isActive(SIDEBAR_VIEW_ID),
      () => false,
    );
    const { model } = useSidebarModel();
    const count = model?.counts.attention ?? 0;
    const badge = count > 0 ? (count > 99 ? "99+" : String(count)) : null;
    return (
      <SidebarRow
        icon="Inbox"
        label="T3 Paseo Sidebar"
        active={active}
        onPress={() => void controller.toggle(SIDEBAR_VIEW_ID)}
        trailing={
          badge ? (
            <View
              accessibilityLabel={`${count} ${count === 1 ? "chat needs" : "chats need"} attention`}
              style={{
                minWidth: 20,
                height: 20,
                paddingHorizontal: 6,
                borderRadius: 10,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.colors.accent,
              }}
            >
              <Text
                style={{
                  color: theme.colors.accentForeground,
                  fontSize: 11,
                  fontWeight: "700",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {badge}
              </Text>
            </View>
          ) : null
        }
      />
    );
  };
}
