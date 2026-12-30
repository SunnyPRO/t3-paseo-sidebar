import { useContext, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Text, TextInput } from "./text";
import type { PluginTheme } from "@getpaseo/plugin";
import { cleanGroupName, GROUP_NAME_MAX, newGroupId, type ThreadGroup } from "../shared/groups";
import { canSettle, canSnooze, snoozeOptions } from "../shared/state";
import type { ThreadActions } from "./data";
import type { Thread } from "./model";
import { SnoozeContext } from "./snooze";
import { createUI, Divider, MenuItem, modalStyles, PrimaryButton, Sheet } from "./ui";

export type SelectionPage = "main" | "snooze" | "group" | "archive";

export const chatCount = (count: number) => (count === 1 ? "1 chat" : `${count} chats`);

/** One menu for all selected chats, as T3 Code opens on a selected row. */
export function SelectionMenu({
  visible,
  threads,
  groups,
  position,
  start = "main",
  onClose,
  onDone,
  theme,
  compact,
  actions,
}: {
  visible: boolean;
  threads: readonly Thread[];
  groups: readonly ThreadGroup[];
  position: { x: number; y: number } | null;
  /** The page it opens on. */
  start?: SelectionPage;
  onClose: () => void;
  /** After an action: the menu closes and the selection ends. */
  onDone: () => void;
  theme: PluginTheme;
  compact: boolean;
  actions: ThreadActions;
}) {
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const [page, setPage] = useState<SelectionPage>(start);
  const hours = useContext(SnoozeContext);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    setPage(start);
    setDraft("");
  }, [start, visible]);
  if (!visible || threads.length === 0) return null;

  const run = (action: Promise<unknown>) => {
    onDone();
    void action;
  };
  const inLane = (...lanes: Thread["lane"][]) => threads.filter((t) => lanes.includes(t.lane));
  const settled = inLane("settled");
  const snoozed = inLane("snoozed");
  const pinned = inLane("pinned");
  const pinnable = threads.filter((t) => t.lane !== "pinned");
  const open = threads.filter((t) => t.lane !== "settled");
  const settleable = open.filter((t) => canSettle(t.agent).ok);
  const snoozable = threads.filter((t) => canSnooze(t.agent).ok);
  const grouped = threads.filter((t) => t.group);
  const name = (list: readonly Thread[]) => chatCount(list.length);
  const skipped = (all: readonly Thread[], able: readonly Thread[], why: string) =>
    able.length < all.length ? `${chatCount(all.length - able.length)} left out: ${why}` : undefined;
  const join = (group: ThreadGroup) => run(actions.setGroup(threads, group, `Moved ${name(threads)} to “${group.name}”`));
  const submitGroup = () => {
    const typed = cleanGroupName(draft);
    if (!typed) return;
    // Typing an existing name joins that group rather than making a twin.
    join(groups.find((entry) => entry.name.toLowerCase() === typed.toLowerCase()) ?? { id: newGroupId(), name: typed });
  };
  const title = page === "main" ? `${name(threads)} selected` : page === "snooze" ? `Snooze ${name(snoozable)}` : page === "group" ? "Move to group" : `Archive ${name(threads)}`;

  return (
    <Sheet
      visible
      title={title}
      onClose={onClose}
      theme={theme}
      compact={compact}
      position={position}
      maxWidth={270}
      testID="t3-sidebar-selection-menu"
    >
      {page !== "main" ? (
        <>
          <MenuItem ui={ui} icon="ArrowLeft" title="Back" onPress={() => setPage("main")} />
          <Divider color={ui.c.border} />
        </>
      ) : null}
      {page === "main" ? (
        <>
          {open.length > 0 ? (
            <MenuItem
              ui={ui}
              icon="Check"
              title={`Settle (${settleable.length})`}
              hint={skipped(open, settleable, "still working or waiting for you.")}
              disabled={settleable.length === 0}
              onPress={() => run(actions.settleAll(settleable, name(settleable)))}
            />
          ) : null}
          {settled.length > 0 ? (
            <MenuItem ui={ui} icon="Undo2" title={`Restore (${settled.length})`} onPress={() => run(actions.restoreAll(settled, name(settled)))} />
          ) : null}
          <MenuItem
            ui={ui}
            icon="AlarmClock"
            title={`Snooze (${snoozable.length})…`}
            hint={skipped(threads, snoozable, "waiting for your answer.")}
            disabled={snoozable.length === 0}
            onPress={() => setPage("snooze")}
          />
          {snoozed.length > 0 ? (
            <MenuItem ui={ui} icon="AlarmClockOff" title={`Wake (${snoozed.length})`} onPress={() => run(actions.wakeAll(snoozed, name(snoozed)))} />
          ) : null}
          {pinnable.length > 0 ? (
            <MenuItem ui={ui} icon="Pin" title={`Pin (${pinnable.length})`} onPress={() => run(actions.pinAll(pinnable, name(pinnable)))} />
          ) : null}
          {pinned.length > 0 ? (
            <MenuItem ui={ui} icon="PinOff" title={`Unpin (${pinned.length})`} onPress={() => run(actions.unpinAll(pinned, name(pinned)))} />
          ) : null}
          <Divider color={ui.c.border} />
          <MenuItem ui={ui} icon="Group" title="Move to group…" onPress={() => setPage("group")} />
          {grouped.length > 0 ? (
            <MenuItem
              ui={ui}
              icon="Ungroup"
              title={`Take out of group (${grouped.length})`}
              onPress={() => run(actions.setGroup(grouped, null, `Took ${name(grouped)} out of their group`))}
            />
          ) : null}
          <Divider color={ui.c.border} />
          <MenuItem ui={ui} icon="Archive" title={`Archive (${threads.length})…`} danger onPress={() => setPage("archive")} />
        </>
      ) : page === "snooze" ? (
        <>
          {snoozeOptions(Date.now(), hours).map((option) => (
            <MenuItem
              key={option.id}
              ui={ui}
              icon="Clock"
              title={option.label}
              detail={option.detail}
              onPress={() => run(actions.snoozeAll(snoozable, option.until, name(snoozable)))}
            />
          ))}
          <MenuItem ui={ui} icon="Clock" title="Indefinitely" onPress={() => run(actions.snoozeAll(snoozable, null, name(snoozable)))} />
        </>
      ) : page === "group" ? (
        <>
          {groups.map((group) => (
            <MenuItem key={group.id} ui={ui} icon="Group" title={group.name} onPress={() => join(group)} />
          ))}
          <View style={{ gap: 8, padding: 4 }}>
            <TextInput
              accessibilityLabel="New group name"
              testID="t3-sidebar-selection-group"
              placeholder="New group name"
              placeholderTextColor={ui.c.foregroundMuted}
              autoFocus
              maxLength={GROUP_NAME_MAX}
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={submitGroup}
              style={modalStyles.field(ui)}
            />
            <PrimaryButton ui={ui} label={`Group ${name(threads)}`} disabled={!cleanGroupName(draft)} onPress={submitGroup} />
          </View>
        </>
      ) : (
        <View style={{ gap: 10, padding: 6 }}>
          <Text style={{ color: ui.c.foreground, fontSize: ui.font.body, lineHeight: ui.line.body }}>
            Archived chats leave the sidebar. A chat that is still working stops.
          </Text>
          <PrimaryButton
            ui={ui}
            danger
            label={`Archive ${name(threads)}`}
            onPress={() => run(Promise.allSettled(threads.map((thread) => actions.archiveChat(thread))))}
          />
        </View>
      )}
    </Sheet>
  );
}
