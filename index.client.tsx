import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { T3SidebarSettingsScreen } from "./client/settings-screen";
import { T3SidebarView } from "./client/sidebar";
import { nextChat } from "./client/needs-you";
import { createT3SidebarLauncher, SIDEBAR_VIEW_ID } from "./client/sidebar-item";

const SETTINGS_SCREEN_ID = "settings";

export default function contribute(client: PluginClientContext) {
  const openSettings = () => client.openSettings(SETTINGS_SCREEN_ID);

  const layoutOf = (workspaceId: string) => client.workspaceLayout(workspaceId);

  const removeView = client.addSidebarView({
    id: SIDEBAR_VIEW_ID,
    title: "T3 Paseo Sidebar",
    description:
      "Pinned, active, working, snoozed and settled chats with T3 Code-style inbox actions.",
    Component: (props: PluginSidebarViewProps) => (
      <T3SidebarView {...props} openSettings={openSettings} layoutOf={layoutOf} />
    ),
  });

  const removeSettings = client.addSettingsScreen({
    id: SETTINGS_SCREEN_ID,
    title: "T3 Paseo Sidebar settings",
    icon: "Settings",
    Component: T3SidebarSettingsScreen,
  });

  const removeLauncher = client.addSidebarHeaderItem({
    id: "t3-sidebar-launcher",
    title: "T3 Paseo Sidebar",
    Component: createT3SidebarLauncher(client),
  });

  const removeToggle = client.addCommandCenterItem({
    id: "toggle-t3-sidebar",
    title: "Toggle T3 Paseo Sidebar",
    icon: "PanelLeft",
    keywords: ["sidebar", "inbox", "t3", "threads", "settle", "snooze", "view"],
    context: "global",
    async onSelect() {
      await client.sidebarView.toggle(SIDEBAR_VIEW_ID);
    },
  });

  const removeConfigure = client.addCommandCenterItem({
    id: "configure-t3-sidebar",
    title: "Configure T3 Paseo Sidebar",
    icon: "Settings",
    keywords: ["settings", "preferences", "t3", "sidebar", "snooze", "auto-settle"],
    context: "global",
    onSelect({ openSettings: open }) {
      open(SETTINGS_SCREEN_ID);
    },
  });

  const removeNext = client.addAction({
    id: "next-chat",
    title: "Next chat that needs you",
    icon: "BellDot",
    context: "global",
    async run() {
      if (!nextChat.go) {
        // Only the sidebar knows the chats, so it has to be the one in use.
        await client.sidebarView.select(SIDEBAR_VIEW_ID);
        for (let tries = 0; !nextChat.go && tries < 20; tries += 1) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      nextChat.go?.();
    },
  });
  const removeKeys = client.addKeybinding({ action: "next-chat", combo: "Alt+Shift+N" });
  const removeNextItem = client.addCommandCenterItem({ id: "next-chat", action: "next-chat" });

  return () => {
    removeNextItem();
    removeKeys();
    removeNext();
    removeConfigure();
    removeToggle();
    removeLauncher();
    removeSettings();
    removeView();
  };
}
