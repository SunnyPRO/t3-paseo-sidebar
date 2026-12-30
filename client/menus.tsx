import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "./text";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, copyText } from "@getpaseo/plugin/client/ui";
import { cleanGroupName, GROUP_NAME_MAX, newGroupId, type ThreadGroup } from "../shared/groups";
import {
  canSettle,
  canSnooze,
  formatWakeShort,
  resolveCustomSnooze,
  snoozeOptions,
  type DurationUnit,
} from "../shared/state";
import {
  filterProjects,
  type ProjectOption,
  type Thread,
} from "./model";
import {
  createUI,
  Divider,
  InlineError,
  MenuItem,
  modalStyles,
  PrimaryButton,
  Sheet,
} from "./ui";
import type { ThreadActions } from "./data";
import { SnoozeContext } from "./snooze";
import { LiveDetails } from "./hover-card";

export type ThreadMenuPage =
  | "main"
  | "details"
  | "snooze"
  | "custom"
  | "rename"
  | "labels"
  | "group"
  | "archiveChat"
  | "archive";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localDateInput(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function ThreadMenu({
  visible,
  thread,
  initialPage = "main",
  position,
  onClose,
  theme,
  compact,
  actions,
  groups,
  onSelect,
  repliedAt = null,
  details = false,
  together = 1,
}: {
  /** How many chats of the workspace these actions reach. */
  together?: number;
  /** Shows the chat's details above the actions, not behind an item. */
  details?: boolean;
  repliedAt?: number | null;
  /** Starts a selection of several chats. Phones have no Ctrl or Shift click. */
  onSelect?: (thread: Thread) => void;
  groups: readonly ThreadGroup[];
  visible: boolean;
  thread: Thread | null;
  initialPage?: ThreadMenuPage;
  position?: { x: number; y: number } | null;
  onClose: () => void;
  theme: PluginTheme;
  compact: boolean;
  actions: ThreadActions;
}) {
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const [page, setPage] = useState<ThreadMenuPage>(initialPage);
  const [rootPage, setRootPage] = useState<ThreadMenuPage>(initialPage);
  const hours = useContext(SnoozeContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [labels, setLabels] = useState<readonly string[]>([]);
  const [labelDraft, setLabelDraft] = useState("");
  const [groupDraft, setGroupDraft] = useState("");
  const [customMode, setCustomMode] = useState<"duration" | "datetime">("duration");
  const [customAmount, setCustomAmount] = useState("2");
  const [customUnit, setCustomUnit] = useState<DurationUnit>("hours");
  const [customDate, setCustomDate] = useState(() => localDateInput(Date.now() + 24 * 60 * 60 * 1000));
  const [customTime, setCustomTime] = useState("09:00");
  const [customError, setCustomError] = useState("");

  const threadKey = thread?.key ?? "";
  useEffect(() => {
    if (!visible) return;
    setPage(initialPage);
    setRootPage(initialPage);
    setBusy(false);
    setError("");
    setLabelDraft("");
    setGroupDraft("");
    setCustomError("");
    setCustomMode("duration");
    setCustomAmount("2");
    setCustomUnit("hours");
    setCustomTime("09:00");
    if (thread) {
      setCustomDate(localDateInput(Date.now() + 24 * 60 * 60 * 1000));
      setDraft(thread.workspaceName ?? thread.projectName ?? "");
      setLabels(thread.labels);
    }
    // Reset only when the menu opens or targets another chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, threadKey, initialPage]);

  if (!thread) {
    return <Sheet visible={false} onClose={onClose} theme={theme} compact={compact}>{null}</Sheet>;
  }

  const now = Date.now();
  const settleCheck = canSettle(thread.agent);
  const snoozeCheck = canSnooze(thread.agent);
  const canUseSnooze = thread.lane === "snoozed" || snoozeCheck.ok;
  const title =
    page === "snooze"
      ? "Snooze chat"
      : page === "custom"
        ? "Custom snooze"
        : page === "rename"
          ? "Rename workspace"
          : page === "labels"
            ? "Workspace labels"
            : page === "group"
              ? "Move to group"
              : page === "archiveChat"
              ? "Archive chat"
              : page === "archive"
                ? "Archive workspace"
                : thread.title;

  const finish = (close = true) => {
    if (close) onClose();
  };

  const run = async (action: () => Promise<void>, close = true) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      finish(close);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const closeAnd = (action: () => void) => {
    onClose();
    action();
  };

  const submitCustom = () => {
    const result = resolveCustomSnooze(
      customMode === "duration"
        ? { mode: "duration", amount: customAmount, unit: customUnit }
        : { mode: "datetime", date: customDate, time: customTime },
      Date.now(),
    );
    if (!result.ok) {
      setCustomError(result.error);
      return;
    }
    setCustomError("");
    void run(() => actions.snooze(thread, result.until));
  };

  const submitRename = () => {
    const next = draft.trim();
    if (!next) {
      setError("Enter a workspace name.");
      return;
    }
    void run(() => actions.renameWorkspace(thread, next));
  };

  const submitGroup = () => {
    const name = cleanGroupName(groupDraft);
    if (!name) return;
    // Typing an existing name joins that group rather than making a twin.
    const group =
      groups.find((entry) => entry.name.toLowerCase() === name.toLowerCase()) ?? { id: newGroupId(), name };
    void run(() => actions.setGroup([thread], group, `Moved to “${group.name}”`));
  };

  const submitLabel = () => {
    const next = labelDraft.trim();
    if (!next) return;
    if (labels.some((label) => label.toLowerCase() === next.toLowerCase())) {
      setLabelDraft("");
      return;
    }
    void run(async () => {
      await actions.setWorkspaceLabel(thread, next, true);
      setLabels((current) => [...current, next]);
      setLabelDraft("");
    }, false);
  };

  const removeLabel = (label: string) => {
    void run(async () => {
      await actions.setWorkspaceLabel(thread, label, false);
      setLabels((current) => current.filter((entry) => entry !== label));
    }, false);
  };

  const BackRow = page !== rootPage ? (
    <>
      <MenuItem
        ui={ui}
        icon="ArrowLeft"
        title={
          page === "snooze"
            ? "Back to chat actions"
            : page === "custom"
              ? rootPage === "snooze"
                ? "Back to snooze options"
                : "Back to chat actions"
              : "Back"
        }
        disabled={busy}
        onPress={() => {
          setError("");
          setPage(page === "custom" ? "snooze" : rootPage);
        }}
      />
      <Divider color={ui.c.border} />
    </>
  ) : null;

  let body: React.ReactNode = null;
  const facts = (
    <View testID="t3-sidebar-details" style={{ gap: details ? 6 : 10, padding: 8 }}>
      <LiveDetails thread={thread} repliedAt={repliedAt} ui={ui} large />
    </View>
  );

  if (page === "details") {
    body = (
      <>
        {BackRow}
        {facts}
      </>
    );
  } else if (page === "main") {
    body = (
      <>
        {details ? (
          <>
            {facts}
            <Divider color={ui.c.border} />
          </>
        ) : null}
        {thread.lane === "settled" ? (
          <MenuItem
            ui={ui}
            icon="RotateCcw"
            title={together > 1 ? `Restore all ${together} chats` : "Restore chat"}
            disabled={busy}
            onPress={() => void run(() => actions.restore(thread))}
          />
        ) : (
          <MenuItem
            ui={ui}
            icon="Check"
            title={together > 1 ? `Settle all ${together} chats` : "Settle chat"}
            hint={settleCheck.ok ? undefined : settleCheck.reason}
            disabled={busy || !settleCheck.ok}
            onPress={() => void run(() => actions.settle(thread))}
          />
        )}
        {thread.lane === "snoozed" ? (
          <>
            <MenuItem
              ui={ui}
              icon="AlarmClockOff"
              title="Wake now"
              detail={formatWakeShort(thread.snoozeUntil, Date.now())}
              disabled={busy}
              onPress={() => void run(() => actions.wake(thread))}
            />
            <MenuItem
              ui={ui}
              icon="AlarmClock"
              title="Change snooze…"
              disabled={busy || !snoozeCheck.ok}
              onPress={() => setPage("snooze")}
            />
          </>
        ) : (
          <MenuItem
            ui={ui}
            icon="AlarmClock"
            title={together > 1 ? `Snooze all ${together} chats…` : "Snooze…"}
            hint={snoozeCheck.ok ? undefined : snoozeCheck.reason}
            disabled={busy || !snoozeCheck.ok}
            onPress={() => setPage("snooze")}
          />
        )}
        <MenuItem
          ui={ui}
          icon={thread.lane === "pinned" ? "PinOff" : "Pin"}
          title={thread.lane === "pinned" ? "Unpin chat" : "Pin chat"}
          disabled={busy}
          onPress={() => void run(() => (thread.lane === "pinned" ? actions.unpin(thread) : actions.pin(thread)))}
        />
        <MenuItem
          ui={ui}
          icon="Group"
          title={thread.group ? "Change group…" : "Add to group…"}
          detail={thread.group?.name}
          disabled={busy}
          testID="t3-sidebar-menu-group"
          onPress={() => setPage("group")}
        />
        {onSelect ? (
          <MenuItem ui={ui} icon="ListChecks" title="Select chats…" disabled={busy} onPress={() => closeAnd(() => onSelect(thread))} />
        ) : null}
        {error ? <InlineError ui={ui} message={error} /> : null}
        <Divider color={ui.c.border} />
        {compact && !details ? <MenuItem ui={ui} icon="Info" title="Details…" disabled={busy} onPress={() => setPage("details")} /> : null}
        <MenuItem
          ui={ui}
          icon="Copy"
          title="Copy workspace path"
          disabled={busy || !thread.directory}
          onPress={() => {
            if (!thread.directory) return;
            void copyText(thread.directory)
              .then(() => onClose())
              .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
          }}
        />
        <MenuItem
          ui={ui}
          icon="Pencil"
          title="Rename workspace…"
          disabled={busy || !thread.workspaceRef}
          onPress={() => {
            setDraft(thread.workspaceName ?? thread.projectName ?? "");
            setError("");
            setPage("rename");
          }}
        />
        <MenuItem
          ui={ui}
          icon="Tag"
          title="Labels…"
          detail={thread.labels.length > 0 ? String(thread.labels.length) : undefined}
          disabled={busy || !thread.workspaceRef}
          onPress={() => {
            setLabels(thread.labels);
            setLabelDraft("");
            setError("");
            setPage("labels");
          }}
        />
        <MenuItem
          ui={ui}
          icon="Archive"
          title="Archive chat…"
          disabled={busy}
          danger
          onPress={() => {
            setError("");
            setPage("archiveChat");
          }}
        />
        <MenuItem
          ui={ui}
          icon="Archive"
          title="Archive workspace…"
          disabled={busy || !thread.workspaceRef}
          danger
          onPress={() => {
            setError("");
            setPage("archive");
          }}
        />
      </>
    );
  } else if (page === "snooze") {
    const options = snoozeOptions(now, hours);
    body = (
      <>
        {BackRow}
        {thread.lane === "snoozed" ? (
          <>
            <MenuItem
              ui={ui}
              icon="AlarmClockOff"
              title="Wake now"
              hint={`Currently snoozed ${formatWakeShort(thread.snoozeUntil, Date.now())}`}
              disabled={busy}
              onPress={() => void run(() => actions.wake(thread))}
            />
            <Divider color={ui.c.border} />
          </>
        ) : null}
        {!snoozeCheck.ok && thread.lane !== "snoozed" ? (
          <Text
            style={{
              color: ui.c.statusWarning,
              fontSize: ui.font.small,
              lineHeight: ui.line.small,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            {snoozeCheck.reason}
          </Text>
        ) : null}
        <Text style={modalStyles.sectionLabel(ui)}>RETURNS TO INBOX AT</Text>
        {options.map((option) => (
          <MenuItem
            key={option.id}
            ui={ui}
            icon={
              option.id === "evening"
                ? "Moon"
                : option.id === "tomorrow" || option.id === "monday"
                  ? "Calendar"
                  : "Clock"
            }
            title={option.label}
            detail={option.detail}
            disabled={busy || !canUseSnooze}
            onPress={() => void run(() => actions.snooze(thread, option.until))}
          />
        ))}
        <Divider color={ui.c.border} />
        <MenuItem
          ui={ui}
          icon="SlidersHorizontal"
          title="Custom…"
          disabled={busy || !canUseSnooze}
          onPress={() => {
            setCustomError("");
            setPage("custom");
          }}
        />
        <MenuItem
          ui={ui}
          icon="Clock"
          title="Indefinitely"
          disabled={busy || !canUseSnooze}
          onPress={() => void run(() => actions.snooze(thread, null))}
        />
        {error ? <InlineError ui={ui} message={error} /> : null}
      </>
    );
  } else if (page === "custom") {
    const unitOptions: readonly { label: string; value: DurationUnit }[] = [
      { label: "Minutes", value: "minutes" },
      { label: "Hours", value: "hours" },
      { label: "Days", value: "days" },
    ];
    body = (
      <>
        {BackRow}
        <View style={{ flexDirection: "row", gap: 6, paddingHorizontal: 4, marginBottom: 8 }}>
          {(
            [
              { label: "Duration", value: "duration" },
              { label: "Date & time", value: "datetime" },
            ] as const
          ).map((option) => {
            const selected = customMode === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setCustomMode(option.value);
                  setCustomError("");
                }}
                style={{
                  flex: 1,
                  minHeight: ui.compact ? 42 : 32,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: ui.innerRadius,
                  backgroundColor: selected ? ui.c.accent : ui.c.surface2,
                }}
              >
                <Text
                  style={{
                    color: selected ? ui.c.accentForeground : ui.c.foreground,
                    fontSize: ui.font.small,
                    lineHeight: ui.line.small,
                    fontWeight: "600",
                  }}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {customMode === "duration" ? (
          <View style={{ gap: 8, paddingHorizontal: 4 }}>
            <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small }}>Duration from now</Text>
            <TextInput
              accessibilityLabel="Duration amount"
              value={customAmount}
              onChangeText={(value) => {
                setCustomAmount(value.replace(/[^0-9.]/g, ""));
                setCustomError("");
              }}
              keyboardType="decimal-pad"
              placeholder="2"
              placeholderTextColor={ui.c.foregroundMuted}
              style={modalStyles.field(ui)}
            />
            <View style={{ flexDirection: "row", gap: 6 }}>
              {unitOptions.map((option) => {
                const selected = customUnit === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setCustomUnit(option.value)}
                    style={{
                      flex: 1,
                      minHeight: ui.compact ? 42 : 32,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: ui.innerRadius,
                      borderWidth: 1,
                      borderColor: selected ? ui.c.accent : ui.c.border,
                      backgroundColor: selected ? ui.c.surface2 : "transparent",
                    }}
                  >
                    <Text style={{ color: ui.c.foreground, fontSize: ui.font.small, fontWeight: selected ? "600" : "400" }}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={{ gap: 8, paddingHorizontal: 4 }}>
            <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small }}>
              Local date and time
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                accessibilityLabel="Snooze date"
                value={customDate}
                onChangeText={(value) => {
                  setCustomDate(value);
                  setCustomError("");
                }}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={ui.c.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[modalStyles.field(ui), { flex: 1.4 }]}
              />
              <TextInput
                accessibilityLabel="Snooze time"
                value={customTime}
                onChangeText={(value) => {
                  setCustomTime(value);
                  setCustomError("");
                }}
                placeholder="HH:MM"
                placeholderTextColor={ui.c.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[modalStyles.field(ui), { flex: 1 }]}
              />
            </View>
          </View>
        )}
        {customError ? <InlineError ui={ui} message={customError} /> : null}
        {error ? <InlineError ui={ui} message={error} /> : null}
        <View style={{ paddingHorizontal: 4, marginTop: 10 }}>
          <PrimaryButton ui={ui} label="Set snooze" onPress={submitCustom} busy={busy} />
        </View>
      </>
    );
  } else if (page === "rename") {
    body = (
      <>
        {BackRow}
        <View style={{ gap: 8, paddingHorizontal: 4 }}>
          <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small }}>
            Workspace name
          </Text>
          <TextInput
            accessibilityLabel="Workspace name"
            value={draft}
            onChangeText={(value) => {
              setDraft(value);
              setError("");
            }}
            autoFocus
            style={modalStyles.field(ui)}
            onSubmitEditing={submitRename}
            returnKeyType="done"
          />
          {error ? <InlineError ui={ui} message={error} /> : null}
          <PrimaryButton
            ui={ui}
            label="Save name"
            onPress={submitRename}
            busy={busy}
            disabled={!draft.trim()}
          />
        </View>
      </>
    );
  } else if (page === "labels") {
    body = (
      <>
        {BackRow}
        <Text style={modalStyles.sectionLabel(ui)}>CURRENT LABELS</Text>
        {labels.length === 0 ? (
          <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small, paddingHorizontal: 8, paddingBottom: 4 }}>
            No labels yet
          </Text>
        ) : (
          labels.map((label) => (
            <MenuItem
              key={label}
              ui={ui}
              icon="Tag"
              title={label}
              detail="Remove"
              disabled={busy}
              onPress={() => removeLabel(label)}
            />
          ))
        )}
        <Divider color={ui.c.border} />
        <View style={{ flexDirection: "row", gap: 6, paddingHorizontal: 4, alignItems: "center" }}>
          <TextInput
            accessibilityLabel="Add label"
            value={labelDraft}
            onChangeText={(value) => {
              setLabelDraft(value);
              setError("");
            }}
            placeholder="New label"
            placeholderTextColor={ui.c.foregroundMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[modalStyles.field(ui), { flex: 1 }]}
            onSubmitEditing={submitLabel}
            returnKeyType="done"
          />
          <View style={{ minWidth: 74 }}>
            <PrimaryButton
              ui={ui}
              label="Add"
              onPress={submitLabel}
              busy={busy}
              disabled={!labelDraft.trim()}
            />
          </View>
        </View>
        {error ? <InlineError ui={ui} message={error} /> : null}
      </>
    );
  } else if (page === "group") {
    body = (
      <>
        {BackRow}
        {groups.map((group) => (
          <MenuItem
            key={group.id}
            ui={ui}
            icon={group.id === thread.group?.id ? "Check" : "Group"}
            title={group.name}
            selected={group.id === thread.group?.id}
            disabled={busy || group.id === thread.group?.id}
            onPress={() => void run(() => actions.setGroup([thread], group, `Moved to “${group.name}”`))}
          />
        ))}
        {thread.group ? (
          <MenuItem
            ui={ui}
            icon="Ungroup"
            title="Remove from group"
            disabled={busy}
            onPress={() => void run(() => actions.setGroup([thread], null, `Removed from “${thread.group?.name}”`))}
          />
        ) : null}
        {groups.length > 0 ? <Divider color={ui.c.border} /> : null}
        <View style={{ flexDirection: "row", gap: 6, padding: 4, alignItems: "center" }}>
          <TextInput
            accessibilityLabel="New group name"
            testID="t3-sidebar-group-name"
            autoFocus={!compact}
            maxLength={GROUP_NAME_MAX}
            value={groupDraft}
            onChangeText={setGroupDraft}
            placeholder="New group"
            placeholderTextColor={ui.c.foregroundMuted}
            style={[modalStyles.field(ui), { flex: 1, minWidth: 0 }]}
            onSubmitEditing={submitGroup}
            returnKeyType="done"
          />
          <View style={{ minWidth: 74 }}>
            <PrimaryButton ui={ui} label="Create" busy={busy} disabled={!cleanGroupName(groupDraft)} onPress={submitGroup} />
          </View>
        </View>
      </>
    );
  } else if (page === "archiveChat") {
    body = (
      <>
        {BackRow}
        <View style={{ paddingHorizontal: 10, paddingVertical: 6, gap: 8 }}>
          <Text style={{ color: ui.c.foreground, fontSize: ui.font.body, lineHeight: ui.line.body }}>
            Archive this chat?
          </Text>
          <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small, lineHeight: ui.line.small }}>
            It leaves the sidebar and refuses new messages until you restore it from Paseo's archive.
            Running work is stopped. To park a finished chat without archiving it, use Settle instead.
          </Text>
          {error ? <InlineError ui={ui} message={error} /> : null}
          <PrimaryButton
            ui={ui}
            label="Archive chat"
            danger
            busy={busy}
            onPress={() => void run(() => actions.archiveChat(thread))}
          />
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={{ minHeight: ui.compact ? 44 : 34, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.body }}>Cancel</Text>
          </Pressable>
        </View>
      </>
    );
  } else {
    body = (
      <>
        {BackRow}
        <View style={{ paddingHorizontal: 10, paddingVertical: 6, gap: 8 }}>
          <Text style={{ color: ui.c.foreground, fontSize: ui.font.body, lineHeight: ui.line.body }}>
            Archive this workspace and all of its chats?
          </Text>
          <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small, lineHeight: ui.line.small }}>
            Running chats in the workspace are stopped. You can restore it later from Paseo.
          </Text>
          {error ? <InlineError ui={ui} message={error} /> : null}
          <PrimaryButton
            ui={ui}
            label="Archive workspace"
            danger
            busy={busy}
            onPress={() => void run(() => actions.archiveWorkspace(thread))}
          />
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={{ minHeight: ui.compact ? 44 : 34, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.body }}>Cancel</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <Sheet
      visible={visible}
      title={compact || page !== "main" ? title : undefined}
      onClose={onClose}
      theme={theme}
      compact={compact}
      position={position}
      maxWidth={400}
      testID="t3-sidebar-thread-menu"
    >
      {body}
    </Sheet>
  );
}

export function ProjectPicker({
  visible,
  projects,
  selectedKey,
  showHost = true,
  onAddProject,
  onSelect,
  onClose,
  theme,
  compact,
}: {
  visible: boolean;
  projects: readonly ProjectOption[];
  selectedKey: string | null;
  showHost?: boolean;
  onAddProject?: () => void;
  onSelect: (key: string | null) => void;
  onClose: () => void;
  theme: PluginTheme;
  compact: boolean;
}) {
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (visible) setQuery("");
  }, [visible]);
  const matching = useMemo(() => filterProjects(projects, query), [projects, query]);
  return (
    <Sheet
      visible={visible}
      title="Filter by project"
      onClose={onClose}
      theme={theme}
      compact={compact}
      maxWidth={360}
      testID="t3-sidebar-project-picker"
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 8,
          marginBottom: 6,
          borderRadius: ui.innerRadius,
          backgroundColor: ui.c.surface2,
          borderWidth: 1,
          borderColor: ui.c.border,
        }}
      >
        <Icon name="Search" size={14} color={ui.c.foregroundMuted} />
        <TextInput
          accessibilityLabel="Search projects"
          value={query}
          onChangeText={setQuery}
          placeholder="Search projects"
          placeholderTextColor={ui.c.foregroundMuted}
          autoCorrect={false}
          autoCapitalize="none"
          style={[modalStyles.field(ui), { flex: 1, borderWidth: 0, backgroundColor: "transparent", paddingHorizontal: 0 }]}
        />
      </View>
      {onAddProject ? (
        <>
          <MenuItem
            ui={ui}
            icon="FolderPlus"
            title="Add project…"
            onPress={() => {
              onAddProject();
              onClose();
            }}
          />
          <Divider color={ui.c.border} />
        </>
      ) : null}
      <MenuItem
        ui={ui}
        icon={selectedKey === null ? "FolderCheck" : "Folder"}
        title="All projects"
        disabled={false}
        selected={selectedKey === null}
        onPress={() => {
          onSelect(null);
          onClose();
        }}
      />
      <Divider color={ui.c.border} />
      {matching.length === 0 ? (
        <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small, padding: 8 }}>
          No matching projects
        </Text>
      ) : (
        matching.map((project) => (
          <MenuItem
            key={project.key}
            ui={ui}
            icon={selectedKey === project.key ? "FolderCheck" : "Folder"}
            title={project.name}
            detail={showHost ? (project.hostLabel ?? undefined) : undefined}
            selected={selectedKey === project.key}
            onPress={() => {
              onSelect(project.key === selectedKey ? null : project.key);
              onClose();
            }}
          />
        ))
      )}
    </Sheet>
  );
}
