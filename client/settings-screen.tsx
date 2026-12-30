import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { EVENING_VALUES, MORNING_VALUES, preferences, type Preferences } from "../shared/preferences";
import { chooseStyle, STYLES, styleId, type StyleId } from "../shared/presets";
import { OWN_THEMES } from "../shared/own-palettes";
import { T3_THEMES } from "../shared/t3-palettes";
import { resolveT3Theme } from "../shared/t3-theme";
import { SidebarPreview } from "./preview";
import { watchRoom } from "./web";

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

const CORNER_OPTIONS = [
  { label: "Square", value: "square" },
  { label: "Soft", value: "soft" },
  { label: "Round", value: "round" },
] as const;

const SHAPES: readonly SwitchSpec[] = [
  { key: "cardRows", label: "Cards", hint: "Each chat on a card of its own. Takes a little more room." },
  { key: "roundedFont", label: "Rounded font", hint: "On iPhone, iPad, in browsers and in the desktop apps. The Android app keeps its usual font." },
];

const STATUS_LOOK_OPTIONS = [
  { label: "Small mark", value: "mark" },
  { label: "Colored row", value: "row" },
  { label: "Gradient on the right", value: "gradient-right" },
  { label: "Gradient on the left", value: "gradient-left" },
  { label: "Large mark on the right", value: "large-right" },
  { label: "Large mark on the left", value: "large-left" },
] as const;

const SPEED_OPTIONS = [
  { label: "Fast", value: "fast" },
  { label: "Smooth", value: "smooth" },
] as const;

const STATUS: readonly SwitchSpec[] = [
  { key: "statusEdge", label: "Colored edge", hint: "Green is done, blue is working, gray is waiting, purple is a question, yellow needs approval and red has failed." },
  { key: "turningMarks", label: "Moving status", hint: "While a chat works or waits, its mark turns, a colored row breathes and a gradient comes and goes. Off keeps it still, like T3 Code, and uses the least battery. Reduced motion also keeps it still." },
];

const PALETTE_OPTIONS = [
  { label: "Match Paseo", value: "auto" as const },
  ...T3_THEMES.map(({ id, name }) => ({ label: name, value: id })),
  ...OWN_THEMES.map(({ id, name }) => ({ label: name, value: id })),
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

const WORKSPACE_OPTIONS = [
  { label: "Separate chats", value: "off" },
  { label: "Group by workspace", value: "groups" },
  { label: "Inside the first chat", value: "chats" },
] as const;
const WORKSPACE_HINTS = {
  off: "A group, or the first chat itself, can hold everything open in a workspace: its chats, terminals, files and browsers.",
  groups: "Everything open in a workspace is a group named after its first chat. Needs Thread groups.",
  chats: "The first chat opens as usual, and the line under it opens to the other chats, terminals and tabs. Settle, snooze, pin or move the first chat, and the whole workspace follows. Chats in a group you made stay there.",
};

const LISTS: readonly SwitchSpec[] = [
  { key: "needsYouButton", label: "Needs you button", hint: "A bell beside the search counts the chats that wait for an answer or approval or have failed, on all machines. Press it to see only those." },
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
  { key: "showSubagents", label: "Show subagents", hint: "A chat with running workflows or subagents gets a line that opens to their names. Paseo reports a workflow as one, without the agents inside it. Off shows only their number, like T3 Code." },
  { key: "showBackgroundTasks", label: "Show background tasks", hint: "The same line opens to the commands and monitors a chat left running. Off shows only their number." },
];

const PHONE: readonly SwitchSpec[] = [
  { key: "detailsCard", label: "Details while holding", hint: "Holding a finger on a chat shows everything about it, also what is hidden above. Let go for its menu, or move to drag it." },
  { key: "tapToUnpin", label: "Tap a pin to unpin", hint: "Off, a tap on a pin opens the chat like the rest of the row, so you do not unpin by mistake. Holding the row always gives Pin and Unpin." },
];

/** Narrower than this, the preview goes above the settings. */
const SIDE_BY_SIDE = 640;
const MAX_WIDTH = 1040;

export function T3SidebarSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const prefs = useSettings(preferences);
  const page = useRef<View | null>(null);
  const [room, setRoom] = useState(0);
  const ready = prefs.status === "ready";
  useEffect(() => (ready ? watchRoom(page.current, setRoom) : undefined), [ready]);
  const { height } = useWindowDimensions();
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
  const look = styleId(values);
  const styles: { label: string; value: StyleId }[] = [
    ...STYLES.map(({ id, name }) => ({ label: name, value: id })),
    ...(look === "own" || values.ownStyle ? [{ label: "My own mix", value: "own" as const }] : []),
  ];
  const workspaces = values.workspaceChats ? "chats" : values.workspaceGroups ? "groups" : "off";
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

  // The preview stays in sight beside the settings, so a change shows at once.
  const beside = room >= SIDE_BY_SIDE;
  const sticky = { position: "sticky", top: 16 } as unknown as ViewStyle;

  return (
    <View
      ref={page}
      testID="t3-sidebar-settings"
      style={beside ? { flexDirection: "row-reverse", justifyContent: "flex-end", gap: 24, width: Math.min(room, MAX_WIDTH) } : null}
    >
      <View style={beside ? { width: room < 800 ? 300 : 340 } : null}>
        <View style={beside ? sticky : null}>
          <SettingsSection title="Preview">
            <SettingsCard>
              <SidebarPreview theme={theme} prefs={values} compact={compact} maxHeight={beside ? Math.max(240, height - 220) : undefined} />
            </SettingsCard>
            {prefs.saveError ? <Text style={[danger, { padding: 16 }]}>{prefs.saveError}</Text> : null}
          </SettingsSection>
        </View>
      </View>
      <View style={beside ? { flex: 1, minWidth: 0 } : null}>
      <SettingsSection title="Look">
        <SettingsCard>
          <SettingsSelect
            label="Style"
            hint={`${STYLES.find(({ id }) => id === look)?.hint ?? "Your own mix. It stays here when you try another style."} Sets corners, cards, row size, status and motion together; change any of them afterwards.`}
            value={look}
            options={styles}
            disabled={prefs.saving}
            onValueChange={(id) => save(chooseStyle(values, id))}
          />
          <SettingsSelect
            label="Colors"
            hint={
              values.palette === "paper" || values.palette === "terminal"
                ? `${values.palette === "paper" ? "Always light" : "Always dark"}, and only for the sidebar. The rest of Paseo keeps its own theme.`
                : values.palette !== "auto"
                ? "Light or dark still follows Paseo."
                : resolved.matched
                  ? `Paseo uses ${resolved.name}, so the sidebar does too.`
                  : "The sidebar uses the colors of the theme Paseo has now. Choose T3 Code here for T3 Code's own."
            }
            value={values.palette}
            options={PALETTE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(palette) => save({ palette })}
          />
          <SettingsSelect
            label="Corners"
            value={values.corners}
            options={CORNER_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(corners) => save({ corners })}
          />
          {switches(SHAPES)}
          <SettingsSelect
            label="Row size"
            hint="Three lines is T3 Code's own. Two lines leaves out the project's name and shows the status as an icon. One line also leaves out the machine, branch and changes. Smaller rows fit more chats on the screen."
            value={values.rowSize}
            options={ROW_SIZE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(rowSize) => save({ rowSize })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Status">
        <SettingsCard>
          <SettingsSelect
            label="Status look"
            hint="How a row shows that its chat works, waits, is done or needs you. Small mark is T3 Code's own. Rows of three lines keep their words with every look."
            value={values.statusLook}
            options={STATUS_LOOK_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(statusLook) => save({ statusLook })}
          />
          {switches(STATUS)}
          <SettingsSelect
            label="Status animation"
            hint="Fast switches to a new state at once and moves in small steps. Smooth fades from one state to the next and moves evenly, which uses more battery while chats work."
            value={values.smoothStatus ? "smooth" : "fast"}
            options={SPEED_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(speed) => save({ smoothStatus: speed === "smooth" })}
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
          {compact
            ? null
            : switches([{ key: "detailsCard", label: "Details on hover", hint: "Resting the mouse on a chat shows everything about it, also what is hidden above." }])}
        </SettingsCard>
      </SettingsSection>
      {compact ? (
        <SettingsSection title="Phone">
          <SettingsCard>{switches(PHONE)}</SettingsCard>
        </SettingsSection>
      ) : null}
      <SettingsSection title="Lists">
        <SettingsCard>
          <SettingsSelect
            label="Workspaces"
            hint={`${WORKSPACE_HINTS[workspaces]} Terminals come from every machine, other tabs only from the one this plugin was loaded from. Does nothing with Group by project.`}
            value={workspaces}
            options={WORKSPACE_OPTIONS}
            disabled={prefs.saving}
            onValueChange={(value) => save({ workspaceGroups: value === "groups", workspaceChats: value === "chats" })}
          />
          {switches(LISTS)}
        </SettingsCard>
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
      </View>
    </View>
  );
}
