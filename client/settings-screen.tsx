import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { EVENING_VALUES, MORNING_VALUES, preferences, type Preferences } from "../shared/preferences";
import { T3_THEMES } from "../shared/t3-palettes";
import { resolveT3Theme } from "../shared/t3-theme";
import { SidebarPreview } from "./preview";

const AUTO_SETTLE_OPTIONS = [
  { label: "Off", value: "off" },
  { label: "After 3 days idle", value: "3" },
  { label: "After 7 days idle", value: "7" },
  { label: "After 14 days idle", value: "14" },
  { label: "After 30 days idle", value: "30" },
] as const;

const ROW_SIZE_OPTIONS = [
  { label: "Three lines", value: "three" },
  { label: "Two lines", value: "two" },
  { label: "One line", value: "one" },
] as const;

const STATE_MOTION_OPTIONS = [
  { label: "Off", value: "off" },
  { label: "Blink", value: "blink" },
  { label: "Pulse", value: "pulse" },
  { label: "Wave", value: "wave" },
] as const;

const PALETTE_OPTIONS = [
  { label: "Match Paseo", value: "auto" as const },
  ...T3_THEMES.map(({ id, name }) => ({ label: name, value: id })),
];

const hourOptions = <Value extends string>(values: readonly Value[]) =>
  values.map((value) => ({ label: `${value.padStart(2, "0")}:00`, value }));

type SwitchKey = { [Key in keyof Preferences]: Preferences[Key] extends boolean ? Key : never }[keyof Preferences];
type SwitchSpec = { key: SwitchKey; label: string; hint?: string };

const FIELDS: readonly SwitchSpec[] = [
  { key: "showMachine", label: "Show machine" },
  { key: "showBranch", label: "Show branch" },
  { key: "showChanges", label: "Show lines changed" },
  { key: "showCommits", label: "Show commits and uncommitted work", hint: "Commits to push or pull, and a dot for changes not committed yet." },
  { key: "showLabels", label: "Show labels" },
  { key: "showPullRequest", label: "Show pull request" },
  { key: "showAgents", label: "Show running subagents and Ultracode" },
];

const LISTS: readonly SwitchSpec[] = [
  { key: "workingSection", label: "Working section", hint: "Off lists working chats among the active ones." },
  {
    key: "threadGroups",
    label: "Thread groups",
    hint: "Expandable groups, a Labs feature in T3 Code. Chats opened by another chat join its group automatically. Off lists every chat on its own and keeps the groups you made.",
  },
  {
    key: "groupByProject",
    label: "Group by project",
    hint: "List active chats under expandable project headings, like T3 Code's folder view. Chats cannot be dragged while this is on.",
  },
  { key: "showSubagents", label: "Show subagents", hint: "Lists provider subagents as their own rows. Off keeps only top-level chats, like T3 Code." },
];

export function T3SidebarSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const prefs = useSettings(preferences);
  const muted = { color: theme.colors.foregroundMuted };
  const danger = { color: theme.colors.statusDanger };

  if (prefs.status === "loading") {
    return <Text style={[muted, { padding: 16 }]}>Loading settings…</Text>;
  }
  if (prefs.status !== "ready") {
    return (
      <SettingsSection title="T3 Paseo Sidebar">
        <Text style={[danger, { padding: 16 }]}>
          {prefs.error ?? "Could not load this device's settings."}
        </Text>
      </SettingsSection>
    );
  }

  const { values } = prefs;
  const save = (patch: Partial<Preferences>) => void prefs.save({ ...values, ...patch }, prefs.revision);
  const compact = layout.compact || layout.platform !== "web";
  const resolved = resolveT3Theme(theme);
  const switches = (specs: readonly SwitchSpec[]) =>
    specs.map(({ key, label, hint }) => (
      <SettingsSwitch
        key={key}
        label={label}
        hint={hint}
        value={values[key]}
        disabled={prefs.saving}
        onValueChange={(value) => save({ [key]: value })}
      />
    ));

  return (
    <>
      <SettingsSection title="Preview">
        <SettingsCard>
          <SidebarPreview theme={theme} prefs={values} compact={compact} />
        </SettingsCard>
        {prefs.saveError ? <Text style={[danger, { padding: 16 }]}>{prefs.saveError}</Text> : null}
      </SettingsSection>
      <SettingsSection title="Look">
        <SettingsCard>
          <SettingsSelect
            label="Colors"
            hint={
              values.palette !== "auto"
                ? "Light or dark still follows Paseo."
                : resolved.matched
                  ? `Paseo uses ${resolved.name}, so the sidebar does too.`
                  : "Paseo's theme is not one of T3 Code's, so the sidebar uses the T3 Code colors. The T3 Themes plugin (matchy233/t3-themes) gives all of Paseo these colors."
            }
            value={values.palette}
            options={PALETTE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(palette) => save({ palette })}
          />
          <SettingsSelect
            label="Row size"
            hint="Three lines is T3 Code's own. Two lines leaves out the project's name and shows the status as an icon. One line also leaves out the machine, branch and changes. Smaller rows fit more chats on the screen."
            value={values.rowSize}
            options={ROW_SIZE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(rowSize) => save({ rowSize })}
          />
          <SettingsSelect
            label="When a chat changes state"
            hint="Its row moves for three seconds in the color of the new state, for example green when it is done. With reduced motion on, the row is tinted instead. A chat that answered and went on working also keeps a green “Replied” mark until you open it, whatever you choose here."
            value={values.stateMotion}
            options={STATE_MOTION_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(stateMotion) => save({ stateMotion })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="On each chat">
        <SettingsCard>
          {switches(FIELDS)}
          {switches([
            compact
              ? { key: "detailsCard", label: "Details while holding", hint: "Holding a finger on a chat shows everything about it, also what is hidden above. Let go for its menu, or move to drag it." }
              : { key: "detailsCard", label: "Details on hover", hint: "Resting the mouse on a chat shows everything about it, also what is hidden above." },
          ])}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Lists">
        <SettingsCard>{switches(LISTS)}</SettingsCard>
      </SettingsSection>
      <SettingsSection title="Snooze">
        <SettingsCard>
          <SettingsSelect
            label="This evening is at"
            value={values.snoozeEvening}
            options={hourOptions(EVENING_VALUES)}
            disabled={prefs.saving}
            onValueChange={(snoozeEvening) => save({ snoozeEvening })}
          />
          <SettingsSelect
            label="Tomorrow and Monday are at"
            value={values.snoozeMorning}
            options={hourOptions(MORNING_VALUES)}
            disabled={prefs.saving}
            onValueChange={(snoozeMorning) => save({ snoozeMorning })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Settle by itself">
        <SettingsCard>
          <SettingsSelect
            label="Settle idle chats"
            hint="Works while the sidebar is open. Chats that need you, are pinned or still work are left alone, and one you bring back stays."
            value={values.autoSettle}
            options={AUTO_SETTLE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(autoSettle) => save({ autoSettle })}
          />
          {switches([
            { key: "keepWithPullRequest", label: "Keep idle chats with an open pull request" },
            { key: "settleOnMerge", label: "Settle when the pull request is merged or closed", hint: "After you have read the chat's last answer." },
          ])}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="How it behaves">
        <SettingsCard>
          <SettingsRow
            label="Settle, snooze and pin live on each chat"
            hint="Stored in the chat's Paseo metadata, so your choices follow it across devices and hosts. These settings stay on this device."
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
