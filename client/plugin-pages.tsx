/// <reference lib="dom" />
import { getPaseoClient } from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Linking, Platform } from "react-native";
import { Text } from "./text";
import { createUI, Divider, MenuItem, Sheet } from "./ui";

/**
 * The phone sidebar's "Plugins" line as a menu behind one icon. Paseo tells a plugin which other
 * plugins are installed, but not their pages, so the pages of known plugins are listed here. All
 * others are reached through Paseo's own plugin settings.
 */
type Page = { page: string; title: string; icon: string };
const PAGES: Readonly<Record<string, readonly Page[]>> = {
  "agent-inbox": [{ page: "inbox", title: "Agent Inbox", icon: "Inbox" }],
  "agent-observatory": [
    { page: "observatory", title: "Agent Observatory", icon: "Orbit" },
    { page: "archives", title: "Archived sessions", icon: "Archive" },
    { page: "schedule-runs", title: "Scheduled runs", icon: "CalendarClock" },
  ],
  "better-paseo": [{ page: "tasks", title: "Tasks", icon: "SquareKanban" }],
  genui: [{ page: "gallery", title: "Gen-UI Gallery", icon: "LayoutGrid" }],
  "paseo-agent-tree": [{ page: "runs", title: "Agent runs", icon: "ListTree" }],
};

export type PluginPage = Page & { plugin: string; hostId: string };

/** The known pages of the plugins that are on, each once: the first host that has it opens it. */
function pluginPages(hosts: readonly { hostId: string; plugins: unknown }[]): PluginPage[] {
  const found = new Map<string, PluginPage>();
  for (const { hostId, plugins } of hosts) {
    if (typeof plugins !== "object" || plugins === null) continue;
    for (const [plugin, entry] of Object.entries(plugins)) {
      if ((entry as { enabled?: unknown } | null)?.enabled === false || !Object.hasOwn(PAGES, plugin)) continue;
      for (const page of PAGES[plugin]!) {
        const key = `${plugin}/${page.page}`;
        if (!found.has(key)) found.set(key, { ...page, plugin, hostId });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
}

const pagePath = ({ hostId, plugin, page }: PluginPage) =>
  `/h/${encodeURIComponent(hostId)}/plugin/${encodeURIComponent(plugin)}/surface/${encodeURIComponent(page)}`;

/** Goes to a page of Paseo by its address; plugins have no call for pages of other plugins. */
export async function openPath(path: string): Promise<void> {
  if (Platform.OS === "web") {
    window.location.assign(path);
    return;
  }
  // The phone apps answer to their own link scheme and hand the path to the same router.
  await Linking.openURL(`paseo:/${path}`);
}

export function PluginMenu({
  visible,
  hostIds,
  onOpen,
  onClose,
  theme,
  compact,
}: {
  visible: boolean;
  hostIds: readonly string[];
  onOpen: (path: string) => void;
  onClose: () => void;
  theme: PluginTheme;
  compact: boolean;
}) {
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const { data: pages, isError } = useQuery({
    queryKey: ["t3-sidebar", "plugin-pages", ...hostIds],
    enabled: visible && hostIds.length > 0,
    queryFn: async () => {
      const results = await Promise.allSettled(
        hostIds.map(async (hostId) => ({ hostId, plugins: (await getPaseoClient(hostId).config.get()).config.plugins })),
      );
      const hosts = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      if (hosts.length === 0) throw new Error("No host answered");
      return pluginPages(hosts);
    },
  });
  const go = (path: string) => {
    onClose();
    onOpen(path);
  };
  const note = isError ? "Could not load the plugins." : !pages ? "Loading…" : pages.length === 0 ? "No plugin pages to show." : null;
  return (
    <Sheet visible={visible} title="Plugins" onClose={onClose} theme={theme} compact={compact} maxWidth={320} testID="t3-sidebar-plugin-menu">
      {note ? <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small, padding: 8 }}>{note}</Text> : null}
      {pages?.map((page) => (
        <MenuItem key={`${page.plugin}/${page.page}`} ui={ui} icon={page.icon} title={page.title} onPress={() => go(pagePath(page))} />
      ))}
      <Divider color={ui.c.border} />
      <MenuItem
        ui={ui}
        icon="EyeOff"
        title="Hide Paseo's Plugins line…"
        hint="Turn its entries off on the page that opens."
        onPress={() => go("/settings/sidebar")}
      />
    </Sheet>
  );
}
