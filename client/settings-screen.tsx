import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { preferences } from "../shared/preferences";
import { resolveT3Theme } from "../shared/t3-theme";

const AUTO_SETTLE_OPTIONS = [
  { label: "Off", value: "off" },
  { label: "After 7 days idle", value: "7" },
  { label: "After 14 days idle", value: "14" },
  { label: "After 30 days idle", value: "30" },
] as const;

export function T3SidebarSettingsScreen({ theme }: PluginSurfaceProps) {
  const prefs = useSettings(preferences);
  const muted = { color: theme.colors.foregroundMuted };
  const danger = { color: theme.colors.statusDanger };

  if (prefs.status === "loading") {
    return <Text style={[muted, { padding: 16 }]}>Loading settings…</Text>;
  }
  if (prefs.status !== "ready") {
    return (
      <SettingsSection title="T3 Sidebar">
        <Text style={[danger, { padding: 16 }]}>
          {prefs.error ?? "Could not load this device's settings."}
        </Text>
      </SettingsSection>
    );
  }

  const save = (patch: Partial<typeof prefs.values>) =>
    void prefs.save({ ...prefs.values, ...patch }, prefs.revision);
  const resolvedTheme = resolveT3Theme(theme);
  const appearanceLabel = resolvedTheme.appearance === "dark" ? "Dark" : "Light";

  return (
    <>
      <SettingsSection title="T3 Code theme">
        <SettingsCard>
          <SettingsRow
            label={
              resolvedTheme.matched
                ? `Using ${resolvedTheme.name} · ${appearanceLabel}`
                : `Using T3 Code · ${appearanceLabel}`
            }
            hint={
              resolvedTheme.matched
                ? "The sidebar resolves the active T3 Code palette to its full token set: sidebar surfaces, row states, labels, warnings and errors."
                : "This sidebar paints T3 Code's own light or dark palette. For the rest of Paseo, install the T3 Themes plugin (matchy233/t3-themes) and choose T3 Code Light or T3 Code Dark in Settings → Appearance."
            }
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Display">
        <SettingsCard>
          <SettingsSwitch
            label="Show subagents"
            hint="Off keeps only top-level chats in the sidebar, like T3 Code. On lists provider subagents as their own rows."
            value={prefs.values.showSubagents}
            disabled={prefs.saving}
            onValueChange={(showSubagents) => save({ showSubagents })}
          />
          <SettingsSwitch
            label="Show branch"
            hint="Show a chat's git branch with its changes under the title."
            value={prefs.values.showBranch}
            disabled={prefs.saving}
            onValueChange={(showBranch) => save({ showBranch })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Auto-settle">
        <SettingsCard>
          <SettingsSelect
            label="Settle idle chats"
            hint="While the sidebar is open, chats left in Active with no attention, approvals or activity for this long move to Settled. Settling is only this plugin's inbox state; chats are not archived or stopped."
            value={prefs.values.autoSettle}
            options={AUTO_SETTLE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(autoSettle) =>
              save({ autoSettle: autoSettle as typeof prefs.values.autoSettle })
            }
          />
        </SettingsCard>
        {prefs.saveError ? <Text style={[danger, { padding: 16 }]}>{prefs.saveError}</Text> : null}
      </SettingsSection>
      <SettingsSection title="How it behaves">
        <SettingsCard>
          <SettingsRow
            label="Settle, snooze and pin live on each chat"
            hint="Stored in the chat's Paseo metadata, so your choices follow it across devices and hosts. This plugin never prompts, stops, archives or sends messages to a chat; Archiving a workspace is always an explicit menu action."
          />
          <SettingsRow
            label="Snooze is a timer, not a stop"
            hint="A snoozed chat keeps working in the background. It returns at its wake time, or early when a new approval, question, error or prompt needs you."
          />
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
