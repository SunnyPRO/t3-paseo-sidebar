import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { Text, TextInput } from "./text";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { StatusLook } from "../shared/preferences";
import { cleanGroupName, GROUP_NAME_MAX, type ThreadGroup } from "../shared/groups";
import { canSettle, canSnooze, snoozeOptions } from "../shared/state";
import type { ThreadActions } from "./data";
import { groupCount, groupWork, subagentsLabel, subagentsText, type Thread } from "./model";
import { StateFlash, type Flash, type FlashMotion } from "./flash";
import { PinIcon, ProjectMark } from "./row";
import { statusIcons } from "./status-icons";
import { isLarge, StatusFade, StatusPicture } from "./status-look";
import { Turning } from "./turning";
import { DragBox, TouchDragContext } from "./touch-drag";
import { SnoozeContext } from "./snooze";
import { ActionButton, createUI, Divider, MenuItem, modalStyles, PrimaryButton, Sheet, webTitle, withAlpha, type UI } from "./ui";

export type GroupSection = "pinned" | "active" | "working" | "snoozed" | "settled";

/** The most urgent status among a collapsed group's chats, in T3 Code's order. */
export function headingStatus(members: readonly Thread[], ui: UI) {
  const { p } = ui;
  const has = (test: (thread: Thread) => boolean) => members.some(test);
  if (has((t) => t.pendingInput === "question")) return { icon: statusIcons(ui.p.sidebar).input, color: p.indigo, label: "Input" };
  if (has((t) => t.pendingInput === "approval")) return { icon: statusIcons(ui.p.sidebar).approval, color: p.warningForeground, label: "Approval" };
  if (has((t) => t.error)) return { icon: statusIcons(ui.p.sidebar).failed, color: p.errorForeground, label: "Failed" };
  if (has((t) => t.working && !t.waiting)) return { icon: statusIcons(ui.p.sidebar).working, color: p.infoForeground, label: "Working" };
  if (has((t) => t.waiting)) return { icon: statusIcons(ui.p.sidebar).waiting, color: p.infoForeground, label: "Waiting" };
  if (has((t) => t.finished)) return { icon: statusIcons(ui.p.sidebar).done, color: p.successForeground, label: "Done" };
  return null;
}

/** The expandable heading over a group's chats, or over a project's chats in folder mode. */
export function GroupHeading({
  ui,
  name,
  members,
  showAgents = true,
  open,
  active,
  project,
  pinned = false,
  look = "mark",
  onToggle,
  onMenu,
  rowKey,
  draggable = false,
  dropTarget = false,
  flash,
  replied = false,
  motion,
  testID,
}: {
  flash: Flash | null;
  /** A chat inside answered and went on working. */
  replied?: boolean;
  motion: FlashMotion;
  rowKey: string;
  draggable?: boolean;
  /** A dragged chat would join this group. */
  dropTarget?: boolean;
  ui: UI;
  name: string;
  members: readonly Thread[];
  showAgents?: boolean;
  open: boolean;
  active: boolean;
  project?: boolean;
  pinned?: boolean;
  look?: StatusLook;
  onToggle: () => void;
  onMenu?: (position: { x: number; y: number } | null) => void;
  testID: string;
}) {
  const { p } = ui;
  const [hover, setHover] = useState(false);
  const ref = useRef<View | null>(null);
  const touch = useContext(TouchDragContext);
  const work = groupWork(members);
  const { count, text: counted } = groupCount(members);
  // Under an open heading the rows tell their own state.
  const status = open ? null : headingStatus(members, ui);
  const subagents = !open && showAgents && work.subagents > 0 ? subagentsText(work) : null;
  const pullRequests = new Set(members.flatMap((t) => (t.pullRequest ? [t.pullRequest.url] : []))).size;

  useEffect(() => {
    const node = ref.current as unknown as HTMLElement | null;
    if (Platform.OS !== "web" || !onMenu || !node?.addEventListener) return;
    const show = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if ((event as PointerEvent).pointerType === "touch") return;
      onMenu({ x: event.clientX, y: event.clientY });
    };
    node.addEventListener("contextmenu", show);
    return () => node.removeEventListener("contextmenu", show);
  }, [onMenu]);

  return (
    <DragBox
      boxRef={ref}
      rowKey={rowKey}
      draggable={draggable}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        height: ui.compact ? 44 : 32,
        marginHorizontal: 2,
        marginTop: 4,
        flexDirection: "row",
        alignItems: "center",
        borderRadius: ui.radius,
        backgroundColor: dropTarget ? withAlpha(p.infoForeground, 0.14) : active && !open ? p.sidebarRowActive : hover ? p.sidebarRowHover : "transparent",
      }}
    >
      {look === "mark" ? null : (
        <StatusFade fill name={`picture:${rowKey}`} id={`${status?.label}:${look}`}>
          <StatusPicture look={look} mark={status && { ...status, busy: typeof status.icon === "string" }} height={ui.compact ? 44 : 32} ui={ui} />
        </StatusFade>
      )}
      <StateFlash flash={flash} motion={motion} ui={ui} />
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${name}${pinned ? ", pinned" : ""}, ${count > members.length ? counted : count}${status ? `, ${status.label}` : ""}${subagents ? `, ${subagents}` : ""}${replied ? ", new reply" : ""}`}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={onToggle}
        onLongPress={onMenu && (ui.compact || Platform.OS !== "web") ? (event) => (touch ? touch.press(rowKey, event, () => onMenu(null)) : onMenu(null)) : undefined}
        onPressOut={touch?.letGo}
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingLeft: 7,
          paddingRight: 10,
        }}
      >
        <View style={{ transform: [{ rotate: open ? "0deg" : "-90deg" }] }}>
          <Icon name="ChevronDown" size={12} color={p.iconMuted} />
        </View>
        {project && members[0] ? <ProjectMark thread={members[0]} name={name} ui={ui} /> : null}
        {pinned ? <PinIcon ui={ui} /> : null}
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color: dropTarget ? p.infoForeground : active || hover ? p.sidebarForeground : withAlpha(p.sidebarForeground, 0.75),
            fontSize: ui.font.title,
            lineHeight: ui.line.title,
            fontWeight: "500",
          }}
        >
          {name}
        </Text>
        {pullRequests > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <Icon name="GitPullRequestArrow" size={12} color={p.secondaryLabel} />
            <Text style={{ color: p.secondaryLabel, fontSize: ui.font.small }}>{pullRequests}</Text>
          </View>
        ) : null}
        {replied ? (
          <View testID="t3-sidebar-replied" {...webTitle("A chat in here replied and went on working")}>
            <Icon icon={statusIcons(ui.p.sidebar).replied} size={14} color={ui.p.successForeground} />
          </View>
        ) : null}
        <View
          testID="t3-sidebar-heading-count"
          {...webTitle(counted)}
          style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
        >
          {open ? null : <Icon name="MessagesSquare" size={13} color={p.iconMuted} />}
          <Text style={{ color: p.secondaryLabel, fontSize: ui.font.small, fontVariant: ["tabular-nums"] }}>{count}</Text>
        </View>
        {subagents ? (
          <View testID="t3-sidebar-heading-subagents" {...webTitle(subagents)} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            <Icon name="Bot" size={14} color={p.iconMuted} />
            <Text style={{ color: p.secondaryLabel, fontSize: ui.font.small, fontVariant: ["tabular-nums"] }}>{subagentsLabel(work)}</Text>
          </View>
        ) : null}
        {hover && onMenu && !ui.compact ? null : status && !isLarge(look) ? (
          <View
            testID="t3-sidebar-heading-status"
            {...webTitle(status.label)}
            style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
          >
            {typeof status.icon === "string" ? (
              <Turning><Icon name={status.icon} size={14} color={status.color} /></Turning>
            ) : (
              <Icon icon={status.icon} size={14} color={status.color} />
            )}
          </View>
        ) : null}
      </Pressable>
      {onMenu && (hover || ui.compact) ? (
        <View style={{ marginRight: 2 }}>
          <ActionButton
            ui={ui}
            small
            icon="Ellipsis"
            label={`Group actions for ${name}`}
            testID={`${testID}-menu`}
            onPress={() => {
              const box = (ref.current as unknown as HTMLElement | null)?.getBoundingClientRect?.();
              onMenu(box ? { x: box.left, y: box.bottom } : null);
            }}
          />
        </View>
      ) : null}
    </DragBox>
  );
}

export function GroupMenu({
  group,
  section,
  members,
  all,
  position,
  onClose,
  theme,
  compact,
  actions,
}: {
  group: ThreadGroup | null;
  section: GroupSection;
  /** The group's chats under the heading that opened the menu. */
  members: readonly Thread[];
  /** Every loaded chat of the group, for rename and ungroup. */
  all: readonly Thread[];
  position: { x: number; y: number } | null;
  onClose: () => void;
  theme: PluginTheme;
  compact: boolean;
  actions: ThreadActions;
}) {
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const hours = useContext(SnoozeContext);
  const [page, setPage] = useState<"main" | "snooze" | "rename">("main");
  const [draft, setDraft] = useState("");
  const groupId = group?.id;
  useEffect(() => {
    setPage("main");
    setDraft(group?.name ?? "");
    // Reset only when the menu opens on another group.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);
  if (!group) return null;
  const quoted = `“${group.name}”`;

  const run = (action: Promise<void>) => {
    onClose();
    void action;
  };
  const rename = () => {
    const name = cleanGroupName(draft);
    if (name) run(actions.setGroup(all, { id: group.id, name }, `Renamed group to “${name}”`));
  };
  const back = <MenuItem ui={ui} icon="ArrowLeft" title="Back" onPress={() => setPage("main")} />;

  return (
    <Sheet
      visible
      title={compact || page !== "main" ? (page === "rename" ? "Rename group" : page === "snooze" ? "Snooze group" : group.name) : undefined}
      onClose={onClose}
      theme={theme}
      compact={compact}
      position={position}
      maxWidth={260}
      testID="t3-sidebar-group-menu"
    >
      {page === "main" ? (
        <>
          {section === "pinned" || section === "active" ? (
            <MenuItem
              ui={ui}
              icon={section === "pinned" ? "PinOff" : "Pin"}
              title={section === "pinned" ? "Unpin group" : "Pin group"}
              onPress={() => run(section === "pinned" ? actions.unpinAll(all.filter((t) => t.state.pinned), quoted) : actions.pinAll(members, quoted))}
            />
          ) : null}
          {section === "settled" ? (
            <MenuItem ui={ui} icon="Undo2" title="Reopen group" onPress={() => run(actions.restoreAll(members, quoted))} />
          ) : (
            <MenuItem
              ui={ui}
              icon="CircleCheck"
              title="Settle group"
              disabled={!members.every((t) => canSettle(t.agent).ok)}
              hint={members.every((t) => canSettle(t.agent).ok) ? undefined : "A chat in this group is still working or needs an answer."}
              onPress={() => run(actions.settleAll(members, quoted))}
            />
          )}
          {section === "snoozed" ? (
            <MenuItem ui={ui} icon="AlarmClockOff" title="Wake group" onPress={() => run(actions.wakeAll(members, quoted))} />
          ) : (
            <MenuItem
              ui={ui}
              icon="Clock"
              title="Snooze group…"
              disabled={!members.every((t) => canSnooze(t.agent).ok)}
              onPress={() => setPage("snooze")}
            />
          )}
          <Divider color={ui.c.border} />
          <MenuItem ui={ui} icon="Pencil" title="Rename group…" onPress={() => setPage("rename")} />
          <MenuItem
            ui={ui}
            icon="Ungroup"
            title="Ungroup chats"
            onPress={() => run(actions.setGroup(all, null, `Ungrouped “${group.name}”`))}
          />
        </>
      ) : page === "snooze" ? (
        <>
          {back}
          <Divider color={ui.c.border} />
          {snoozeOptions(Date.now(), hours).map((option) => (
            <MenuItem
              key={option.id}
              ui={ui}
              icon="Clock"
              title={option.label}
              detail={option.detail}
              onPress={() => run(actions.snoozeAll(members, option.until, quoted))}
            />
          ))}
          <MenuItem ui={ui} icon="Clock" title="Indefinitely" onPress={() => run(actions.snoozeAll(members, null, quoted))} />
        </>
      ) : (
        <View style={{ gap: 8, padding: 4 }}>
          {back}
          <TextInput
            accessibilityLabel="Group name"
            testID="t3-sidebar-group-rename"
            autoFocus
            maxLength={GROUP_NAME_MAX}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={rename}
            style={modalStyles.field(ui)}
          />
          <PrimaryButton ui={ui} label="Save" disabled={!cleanGroupName(draft)} onPress={rename} />
        </View>
      )}
    </Sheet>
  );
}
