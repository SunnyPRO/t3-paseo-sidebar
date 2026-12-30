// ?theme=dark|light &paseo=1 (Paseo's own default theme instead of T3 Code's) &compact=1 &settings=1 &width=340 &height=380 &os=ios (the code paths of the phone apps, drawn by the browser)
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Platform, ScrollView, View } from "react-native";
import { T3SidebarSettingsScreen } from "../../client/settings-screen";
import { nextChat } from "../../client/needs-you";
import { T3SidebarView } from "../../client/sidebar";
import { T3_THEMES } from "../../shared/t3-palettes";
import { host, layoutOf } from "./paseo-client";
import { copied, missingIcons, toasts } from "./paseo-ui";

const query = new URLSearchParams(location.search);
const appearance = query.get("theme") === "light" ? "light" : "dark";
const os = query.get("os") ?? "web";
Platform.OS = os as never;
const compact = query.get("compact") === "1" || os !== "web";
const palette = T3_THEMES[0]![appearance];
const PASEO = {
  dark: {
    surface0: "#181B1A", surface1: "#1E2120", surface2: "#272A29", border: "#ffffff0d", foreground: "#fafafa", foregroundMuted: "#A1A5A4",
    accent: "#20744A", accentForeground: "#ffffff", statusSuccess: "#6cb17b", statusWarning: "#c09664", statusDanger: "#d8847b",
  },
  light: {
    surface0: "#ffffff", surface1: "#fafafa", surface2: "#f4f4f5", border: "#0000000f", foreground: "#1a1a1e", foregroundMuted: "#71717a",
    accent: "#20744A", accentForeground: "#ffffff", statusSuccess: "#3e704a", statusWarning: "#7b5d39", statusDanger: "#9d433b",
  },
} as const;
const theme = query.has("paseo") ? { colors: PASEO[appearance] } : {
  colors: {
    surface0: palette.canvas,
    surface1: appearance === "light" ? palette.surfaceRaised : palette.canvas,
    surface2: appearance === "light" ? palette.secondary : palette.muted,
    border: palette.border,
    foreground: palette.text,
    foregroundMuted: palette.mutedForeground,
    accent: appearance === "light" ? palette.accent : palette.focus,
    accentForeground: "#ffffff",
    statusSuccess: "#00bc7d",
    statusWarning: "#fe9a00",
    statusDanger: "#fb2c36",
  },
} as const;
const opened: string[] = [];
const steps: string[] = [];
/** What the phone would have felt. */
const ticks: unknown[] = [];
Object.assign(navigator, { vibrate: (ms: number) => ticks.push(ms) > 0 });
if (os !== "web") Object.assign(window, { expo: { modules: { ExpoHaptics: { impactAsync: async (style: string) => void ticks.push(style) } } } });
Object.assign(window, { t3: { next: () => nextChat.go?.(), host, toasts, copied, opened, missingIcons, ticks, steps } });

function App() {
  const [agent, setAgent] = useState<any>({ kind: "agent", hostId: "h1", id: query.get("open") ?? "models" });
  return (
    <View style={{ flexDirection: "row", height: (query.get("height") ? Number(query.get("height")) : "100vh") as never }}>
      {query.get("settings") === "only" ? null : <View
        testID="sidebar"
        style={{ width: Number(query.get("width") ?? (compact ? 390 : 340)), backgroundColor: palette.sidebar }}
      >
        <T3SidebarView
          theme={theme}
          layout={{ compact, platform: os as "web" }}
          active={{ workspace: null, agent }}
          layoutOf={layoutOf}
          navigation={{ openTerminal: (ref: any) => void opened.push(`terminal:${ref.id}`), openWorkspace: (ref: any) => void opened.push(`workspace:${ref.id}`), openAgent: (ref: any) => (steps.push("open"), opened.push(ref.id), setAgent(ref)) } as never}
          dismiss={() => void steps.push("close")}
          openSettings={() => void opened.push("settings")}
        />
      </View>}
      {query.get("settings") ? (
        <ScrollView testID="settings" style={{ width: Number(query.get("page") ?? (compact ? 390 : 480)), backgroundColor: palette.canvas }}>
          {/* Paseo's own column is 720 wide. */}
          <View style={{ width: "100%", maxWidth: 688 }}>
            <T3SidebarSettingsScreen {...({ theme, layout: { compact, platform: os } } as any)} />
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}

document.body.style.cssText = `margin:0;overflow:hidden;font-family:Inter,system-ui,sans-serif;background:${palette.canvas}`;
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <App />
  </QueryClientProvider>,
);
