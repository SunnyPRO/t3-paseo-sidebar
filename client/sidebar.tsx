import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, View, useWindowDimensions, type GestureResponderEvent, type ScrollViewProps } from "react-native";
import { RoundedFont, Text, TextInput } from "./text";
import { useSettings, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { goneToggles, type ThreadGroup } from "../shared/groups";
import { GroupHeading, GroupMenu, headingStatus, type GroupSection } from "./group";
import { planDropRanks, type DragRow, type DragSource, type DropTarget } from "../shared/drop";
import { viewState, type Preferences } from "../shared/preferences";
import { InsideLine } from "./inside-line";
import { NeedsYouButton, nextChat } from "./needs-you";
import { canSettleAll, forWorkspaces } from "./workspaces";
import { WorkList } from "./work-list";
import { listClusters, SectionRows, workKey, type ListCluster } from "./sections";
import { SnoozeContext } from "./snooze";
import { InSidebarContext, sidebarTouched, watchSidebar } from "./second";
import { TurnGate, Turning } from "./turning";
import { WatchOpenTabs, type LayoutOf } from "./open-tabs";
import { DragBox, DragLandmark, TouchDragContext, useTouchDrag, type Scroller, type TouchView } from "./touch-drag";
import { keepListed, NO_SELECTION, selectRange, toggleKey } from "../shared/selection";
import { HoverCard, PeekCard, type HoverTarget } from "./hover-card";
import { chatCount, SelectionMenu, type SelectionPage } from "./selection-menu";
import { canSettle } from "../shared/state";
import { useAutoSettle, useKept, useSidebarModel, useThreadActions, type ThreadMove } from "./data";
import { hasReply, newestFlash, NO_FLASHES, StateFlash, useChatNews, type Flash, type FlashMotion } from "./flash";
import { useRowDrag, type DragConfig } from "./drag";
import {
  chatsInside,
  filterSections,
  needsYou,
  sameValue,
  listsWorkspaces,
  shownWork,
  sortValue,
  type OpenTab,
  type Thread,
  type ThreadModel,
} from "./model";
import { ProjectPicker, ThreadMenu, type ThreadMenuPage } from "./menus";
import { openPath, PluginMenu } from "./plugin-pages";
import { paseoLogo } from "./paseo-logo";
import { statusIcons } from "./status-icons";
import { StatusEdge, type ThreadRowCallbacks } from "./row";
import { isLarge, StatusFade, StatusPicture } from "./status-look";
import { ActionButton, createUI, withLook, DragLabel, InlineError, SectionHeader, withAlpha, type UI } from "./ui";
import {
  dockNavigation,
  installSidebarStyles,
  navigateHistory,
  openAddProject,
  openNewChat,
} from "./web";

type CollapsedState = {
  working: boolean;
  snoozed: boolean;
  settled: boolean;
};

const INITIAL_COLLAPSED: CollapsedState = {
  working: false,
  snoozed: true,
  settled: true,
};

const NO_THREADS: readonly Thread[] = [];
const NO_PLACES: ReadonlyMap<string, readonly Thread[]> = new Map();
const NOTHING = () => {};
/** Below this height the shelves scroll with the inbox, as in T3 Code; docked they would leave it no room. */
const DOCK_MIN_HEIGHT = 520;
/** How long Paseo takes to slide the sidebar away. */
const SLIDE_MS = 240;
/** A clicked chat that is not open by then will not open. */
const OPEN_LIMIT_MS = 1500;

/** T3 Code shows ten settled threads, then 25 more at a time. */
const SETTLED_INITIAL_COUNT = 10;
const SETTLED_PAGE_COUNT = 25;

const COLLAPSED_STORAGE_KEY = "t3-sidebar:collapsed-shelves";

/** T3 Code remembers which shelves are open; storage is missing on native and may be blocked. */
function readCollapsed(): CollapsedState {
  if (Platform.OS !== "web") return INITIAL_COLLAPSED;
  try {
    const stored = JSON.parse(window.localStorage.getItem(COLLAPSED_STORAGE_KEY) ?? "{}");
    const pick = (key: keyof CollapsedState) =>
      typeof stored?.[key] === "boolean" ? stored[key] : INITIAL_COLLAPSED[key];
    return { working: pick("working"), snoozed: pick("snoozed"), settled: pick("settled") };
  } catch {
    return INITIAL_COLLAPSED;
  }
}

const TOGGLED_GROUPS_STORAGE_KEY = "t3-sidebar:toggled-groups";
const MAX_TOGGLED_GROUPS = 200;
/** Longer than Undo is offered, so a group that comes back is as it was. */
const FORGET_MS = 10_000;

function readToggledGroups(): readonly string[] {
  if (Platform.OS !== "web") return [];
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(TOGGLED_GROUPS_STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

/** What is open, kept for next time: by the browser, or by Paseo's device settings in the phone apps. */
function useRemembered() {
  const [collapsed, setCollapsed] = useState<CollapsedState>(readCollapsed);
  const [toggledGroups, setToggledGroups] = useState(readToggledGroups);
  const stored = useSettings(viewState);
  const loaded = useRef(Platform.OS === "web");
  useEffect(() => {
    if (Platform.OS === "web") {
      try {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsed));
        window.localStorage.setItem(TOGGLED_GROUPS_STORAGE_KEY, JSON.stringify(toggledGroups));
      } catch {
        // Blocked storage only costs the remembered state.
      }
      return;
    }
    if (stored.status !== "ready" || stored.saving) return;
    if (!loaded.current) {
      loaded.current = true;
      setCollapsed(stored.values.collapsed);
      setToggledGroups(stored.values.toggledGroups);
      return;
    }
    const next = { collapsed, toggledGroups: [...toggledGroups] };
    // One failed save is not repeated; the next change tries again.
    if (!sameValue(next, stored.values) && !stored.saveError) void stored.save(next, stored.revision);
  }, [collapsed, stored, toggledGroups]);
  return { collapsed, setCollapsed, toggledGroups, setToggledGroups };
}

type GroupMenuState = {
  groupId: string;
  section: GroupSection;
  position: { x: number; y: number } | null;
};

type MenuState = {
  threadKey: string;
  initialPage: ThreadMenuPage;
  position: { x: number; y: number } | null;
};

/** The Working shelf's list tells the drag how far it scrolled. */
function ShelfScroll({ scroller, children, ...rest }: ScrollViewProps & { scroller?: Scroller }) {
  if (!scroller) return <ScrollView {...rest}>{children}</ScrollView>;
  return (
    <DragLandmark name="working">
      <ScrollView
        {...rest}
        ref={scroller.view}
        scrollEventThrottle={16}
        onScroll={(event) => void (scroller.offset.current = event.nativeEvent.contentOffset.y)}
      >
        <DragLandmark name="working" list>
          <DragBox rowKey="label:working">{null}</DragBox>
          {children}
        </DragLandmark>
      </ScrollView>
    </DragLandmark>
  );
}

const ShelfHead = ({ settled, children }: { settled: boolean; children: React.ReactNode }) =>
  settled ? <DragLandmark name="settled">{children}</DragLandmark> : <View>{children}</View>;

/** Pinned chats scrolled out of view: which they are, how they are doing, and the way back up. */
function PinnedBar({
  ui,
  threads,
  listed,
  show,
  flash,
  replied,
  motion,
  onPress,
}: {
  ui: UI;
  /** Every pinned chat, also the ones inside another. */
  threads: readonly Thread[];
  /** Those with a row of their own. */
  listed: readonly Thread[];
  show: Pick<Preferences, "statusLook" | "statusEdge">;
  flash: Flash | null;
  replied: boolean;
  motion: FlashMotion;
  onPress: () => void;
}) {
  const [hover, setHover] = useState(false);
  const { p } = ui;
  const status = headingStatus(threads, ui);
  const same = status ? threads.filter((thread) => headingStatus([thread], ui)?.label === status.label) : [];
  const words = status && (same.length > 1 ? `${same.length} ${status.label.toLowerCase()}` : status.label);
  // The chats the status is about come first, so the name and the status belong together.
  const name = [...new Set([...same, ...listed])].map((thread) => thread.title).join("  ·  ");
  const height = ui.compact ? 44 : 32;
  return (
    <View
      style={{
        position: "absolute",
        left: 8,
        right: 8,
        top: 0,
        zIndex: 10,
        borderRadius: ui.radius,
        backgroundColor: p.surfaceOverlay,
        shadowColor: "#000",
        shadowOpacity: 0.3,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
      }}
    >
      {show.statusLook === "mark" ? null : (
        <StatusFade fill name="picture:pinned-bar" id={`${status?.label}:${show.statusLook}`}>
          <StatusPicture look={show.statusLook} mark={status && { ...status, busy: typeof status.icon === "string" }} height={height} ui={ui} />
        </StatusFade>
      )}
      {show.statusEdge && status ? <StatusEdge color={status.color} ui={ui} /> : null}
      <Pressable
        testID="t3-sidebar-pinned-bar"
        accessibilityRole="button"
        accessibilityLabel={`${listed.length} pinned above: ${name}${words ? `. ${words}` : ""}${replied ? ", new reply" : ""}. Scroll up`}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        onPress={onPress}
        style={({ pressed }) => ({
          height,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 11,
          borderRadius: ui.radius,
          borderWidth: 1,
          borderColor: p.border,
          backgroundColor: pressed || hover ? p.accentSurface : "transparent",
        })}
      >
        <Icon name="Pin" size={13} color={p.sidebarForeground} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, minWidth: 0, color: p.sidebarForeground, fontSize: ui.font.small, lineHeight: ui.line.small, fontWeight: "500" }}
        >
          {name}
        </Text>
        {replied ? <Icon icon={statusIcons(p.sidebar).replied} size={14} color={p.successForeground} /> : null}
        {status ? (
          <View testID="t3-sidebar-pinned-bar-status" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {isLarge(show.statusLook) ? null : typeof status.icon === "string" ? (
              <Turning><Icon name={status.icon} size={14} color={status.color} /></Turning>
            ) : (
              <Icon icon={status.icon} size={14} color={status.color} />
            )}
            <Text style={{ color: show.statusLook === "mark" || show.statusLook.endsWith("left") ? status.color : p.sidebarForeground, fontSize: ui.font.small, lineHeight: ui.line.small }}>{words}</Text>
          </View>
        ) : null}
        {listed.length > 1 ? (
          <Text style={{ color: p.secondaryLabel, fontSize: ui.font.small, fontVariant: ["tabular-nums"] }}>{listed.length}</Text>
        ) : null}
        <Icon name="ArrowUp" size={13} color={p.secondaryLabel} />
      </Pressable>
      <StateFlash flash={flash} motion={motion} ui={ui} />
    </View>
  );
}

function SidebarEmpty({
  ui,
  title,
  detail,
  actionLabel,
  onAction,
}: {
  ui: UI;
  title: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    // T3 Code's empty state: quiet centred copy and a hairline outline button.
    <View style={{ alignItems: "center", paddingHorizontal: 20, paddingVertical: 24, gap: 6 }}>
      <Text
        style={{
          color: ui.p.sidebarMutedForeground,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "500",
          textAlign: "center",
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          color: ui.p.secondaryLabel,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          textAlign: "center",
          maxWidth: 250,
          opacity: 0.85,
        }}
      >
        {detail}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => ({
            marginTop: 2,
            paddingHorizontal: 10,
            minHeight: ui.compact ? 38 : 26,
            justifyContent: "center",
            borderRadius: ui.radius,
            borderWidth: 1,
            borderColor: ui.p.sidebarBorder,
            backgroundColor: pressed ? ui.p.sidebarRowHover : "transparent",
          })}
        >
          <Text
            style={{
              color: ui.p.sidebarMutedForeground,
              fontSize: ui.font.small,
              fontWeight: "500",
            }}
          >
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function T3SidebarView({
  theme: hostTheme,
  layout,
  active,
  navigation,
  dismiss,
  openSettings,
  layoutOf,
}: PluginSidebarViewProps & { openSettings?: () => void; layoutOf?: LayoutOf }) {
  const compact = layout.compact || layout.platform !== "web";
  const { model, prefs, now, data, loading, complete, error, refetch } = useSidebarModel();
  const paseoTheme = useKept(hostTheme);
  const theme = useMemo(() => withLook(paseoTheme, { palette: prefs.palette, corners: prefs.corners }), [paseoTheme, prefs.palette, prefs.corners]);
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const snoozeHours = useMemo(
    () => ({ evening: Number(prefs.snoozeEvening), morning: Number(prefs.snoozeMorning) }),
    [prefs.snoozeEvening, prefs.snoozeMorning],
  );
  const threadActions = useThreadActions();
  const toast = useToast();
  /** With workspaces inside their first chat: all chats there, by that chat. */
  const inside = useMemo(() => (model && prefs.workspaceChats ? chatsInside(model.sections) : NO_PLACES), [model, prefs.workspaceChats]);
  const actions = useMemo(
    () => (inside.size > 0 ? forWorkspaces(threadActions, (thread) => inside.get(thread.key), (reason) => toast.show(reason, { variant: "warning" })) : threadActions),
    [inside, threadActions, toast],
  );
  const [onlyNeeded, setOnlyNeeded] = useState(false);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [pluginMenuOpen, setPluginMenuOpen] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const { collapsed, setCollapsed, toggledGroups, setToggledGroups } = useRemembered();
  const [settledCount, setSettledCount] = useState(SETTLED_INITIAL_COUNT);
  const [groupMenu, setGroupMenu] = useState<GroupMenuState | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const [ownHeight, setOwnHeight] = useState(0);
  const docked = ownHeight === 0 || ownHeight >= DOCK_MIN_HEIGHT;

  useEffect(() => installSidebarStyles(), []);
  useEffect(() => () => void (nextChat.go = null), []);
  useEffect(() => {
    watchSidebar(layoutRef.current);
    return () => watchSidebar(null);
  }, []);

  const news = useChatNews(model?.threads, active.agent ? `${active.agent.hostId}/${active.agent.id}` : null);
  const { replies } = news;
  const flashes = prefs.stateMotion === "off" ? NO_FLASHES : news.flashes;
  const motion: FlashMotion = prefs.stateMotion === "off" ? "pulse" : prefs.stateMotion;

  useAutoSettle(model, prefs, actions, now);

  useEffect(() => {
    if (compact || Platform.OS !== "web") return;
    return dockNavigation();
  }, [compact]);

  const startNewChat = useCallback(() => {
    if (openNewChat()) return;
    toast.show("New workspace is unavailable in this sidebar layout. Use Paseo's New workspace button.", {
      variant: "warning",
    });
  }, [toast]);

  useEffect(() => {
    if (!model) return;
    for (const thread of model.threads) {
      if (thread.legacy) void actions.migrateLegacy(thread);
    }
  }, [actions, model]);

  useEffect(() => {
    if (projectKey && model && !model.projects.some((project) => project.key === projectKey)) {
      setProjectKey(null);
    }
  }, [model, projectKey]);

  // An emptied group leaves no trace. Without groups shown, or with a machine away, none is known to be gone.
  const gone = useKept(model && complete && prefs.threadGroups ? goneToggles(toggledGroups, model.threads) : []);
  useEffect(() => {
    if (gone.length === 0) return;
    const timer = setTimeout(() => setToggledGroups((keys) => keys.filter((key) => !gone.includes(key))), FORGET_MS);
    return () => clearTimeout(timer);
  }, [gone, setToggledGroups]);

  const needed = prefs.needsYouButton && onlyNeeded;
  const openKey = active.agent ? `${active.agent.hostId}/${active.agent.id}` : null;
  /** Chats that needed you since the filter is on: the one you are answering stays until you leave it. */
  const wereNeeded = useRef(new Set<string>());
  const liveSections = useMemo(() => {
    if (!model) return null;
    const sections = filterSections(model.sections, search, projectKey);
    if (!needed) {
      wereNeeded.current.clear();
      return sections;
    }
    for (const thread of model.threads) if (needsYou(thread)) wereNeeded.current.add(thread.key);
    const keep = (threads: Thread[]) => threads.filter((thread) => needsYou(thread) || (thread.key === openKey && wereNeeded.current.has(thread.key)));
    return { pinned: keep(sections.pinned), active: keep(sections.active), working: keep(sections.working), snoozed: [], settled: [] };
  }, [model, search, projectKey, needed, openKey]);
  const neededCount = useMemo(() => (prefs.needsYouButton ? (model?.threads.filter(needsYou).length ?? 0) : 0), [model, prefs.needsYouButton]);
  const layoutRef = useRef<View | null>(null);
  const dragConfig = useRef<DragConfig>({
    rows: [],
    canSettle: () => false,
    verbFor: () => null,
    onDrop: () => {},
  });
  // Search results and project folders have their own order, so nothing moves there.
  const inboxView = useRef<ScrollView | null>(null);
  const inboxOffset = useRef(0);
  const workingView = useRef<ScrollView | null>(null);
  const workingOffset = useRef(0);
  const scrollers = useRef<{ inbox: Scroller; working: Scroller }>({
    inbox: { view: inboxView, offset: inboxOffset },
    working: { view: workingView, offset: workingOffset },
  }).current;
  /** The pinned chats have scrolled out of view. */
  const [pinnedAbove, setPinnedAbove] = useState(false);
  const pinnedEnd = useRef(0);
  const checkPinned = useCallback(() => {
    const end = pinnedEnd.current;
    setPinnedAbove(end > 0 && inboxOffset.current > end - 24);
  }, []);
  const setPinnedEnd = useCallback(
    ({ y, height }: { y: number; height: number }) => {
      pinnedEnd.current = height > 0 ? y + height : 0;
      checkPinned();
    },
    [checkPinned],
  );
  const [picked, setPicked] = useState(NO_SELECTION);
  /** Phones: a tap selects chats until you are done, also before the first one. */
  const [pickMode, setPickMode] = useState(false);
  const selection = useMemo(
    () => (model ? keepListed(picked, new Set(model.threads.map((thread) => thread.key))) : picked),
    [model, picked],
  );
  const selecting = pickMode || selection.keys.size > 0;
  const canReorder = search.trim() === "" && !needed && !prefs.groupByProject;
  const mouse = useRowDrag(layoutRef, canReorder, dragConfig);
  const touch = useTouchDrag(layoutRef, compact && canReorder, dragConfig, scrollers, docked, !selecting);
  const drag = mouse.view ?? touch.view;
  const isMouseDragging = mouse.isDragging;
  const isTouching = touch.isTouching;
  const isDragging = useCallback(() => isMouseDragging() || isTouching(), [isMouseDragging, isTouching]);
  // The list holds still while a row is in the air, whatever the chats do meanwhile.
  const heldSections = useRef(liveSections);
  if (!drag) heldSections.current = liveSections;
  const filtered = heldSections.current;
  const selectedProject = model?.projects.find((project) => project.key === projectKey) ?? null;
  const menuThread = menu && model ? model.threads.find((thread) => thread.key === menu.threadKey) ?? null : null;
  const activeAgentKey = openKey;
  // On a phone the sidebar is on its way out by then: moving the highlight can wait for the chat.
  const laterAgentKey = useDeferredValue(activeAgentKey);
  /** On a desktop the chat you clicked is marked at once, while Paseo still builds it. */
  const [clicked, setClicked] = useState<string | null>(null);
  const selectedAgentKey = compact ? laterAgentKey : (clicked ?? activeAgentKey);
  useEffect(() => {
    if (clicked === null) return;
    if (clicked === activeAgentKey) return setClicked(null);
    // It did not open: back to the one that is.
    const timer = setTimeout(() => setClicked(null), OPEN_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [clicked, activeAgentKey]);
  const hostIds = useMemo(() => (data?.hosts ?? []).map((host) => host.serverId), [data]);
  const multiHost = (data?.hosts.length ?? 0) > 1;
  const hasFilters = search.trim() !== "" || projectKey !== null || needed;

  useEffect(() => {
    if (menu && !menuThread) setMenu(null);
  }, [menu, menuThread]);

  const selectedThreads = useMemo(
    () => (selecting ? (model?.threads.filter((thread) => selection.keys.has(thread.key)) ?? []) : []),
    [model, selecting, selection],
  );
  const [selectionMenu, setSelectionMenu] = useState<{ position: { x: number; y: number } | null; page?: SelectionPage } | null>(null);
  const clearSelection = useCallback(() => {
    setPicked(NO_SELECTION);
    setPickMode(false);
    setSelectionMenu(null);
  }, []);
  /** Rows from top to bottom, for a Shift click. Filled in while drawing. */
  const orderedKeys = useRef<readonly string[]>([]);
  // Read by callbacks that must stay the same, so that rows do not all draw again.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideHover = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
    setHoverTarget(null);
  }, []);
  const showDetails = !compact && prefs.detailsCard;
  const inspect = useCallback(
    (thread: Thread, row: View | null) => {
      hideHover();
      const node = row as unknown as HTMLElement | null;
      if (!showDetails || Platform.OS !== "web" || !node?.getBoundingClientRect) return;
      hoverTimer.current = setTimeout(() => {
        if (isDragging() || !node.isConnected) return;
        const box = node.getBoundingClientRect();
        setHoverTarget({ key: thread.key, top: box.top, right: box.right });
      }, 500);
    },
    [hideHover, isDragging, showDetails],
  );
  useEffect(() => {
    if (Platform.OS !== "web") return;
    // Clicks, scrolling and typing are about the row or the chat, not about its details.
    const events = ["pointerdown", "wheel", "keydown", "contextmenu"] as const;
    for (const name of events) document.addEventListener(name, hideHover, { capture: true, passive: true });
    return () => {
      for (const name of events) document.removeEventListener(name, hideHover, { capture: true });
      hideHover();
    };
  }, [hideHover]);

  const menuOpen = menu !== null || groupMenu !== null || selectionMenu !== null || projectPickerOpen;
  useEffect(() => {
    if (Platform.OS !== "web" || !selecting || menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isDragging()) return;
      // Escape in a chat stops its agent; here it only ends the selection.
      event.preventDefault();
      event.stopPropagation();
      clearSelection();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [clearSelection, isDragging, menuOpen, selecting]);

  // Read when something is pressed, so that a new value does not draw every row again.
  const current = useRef({ actions, navigation, dismiss, selectedAgentKey, selecting, layoutOf });
  current.current = { actions, navigation, dismiss, selectedAgentKey, selecting, layoutOf };
  const opening = useRef<{ frame: number; timer?: ReturnType<typeof setTimeout> }>({ frame: 0 });

  const goTo = useCallback(
    (go: () => void) => {
      // Paseo builds the chat in one go, and nothing else is drawn meanwhile. So what the press changes
      // here is drawn first: the mark on the chat, or on a phone the sidebar closing, as with Paseo's own list.
      // In a browser the slide would stop halfway while the chat is built, so there it runs to its end.
      cancelAnimationFrame(opening.current.frame);
      clearTimeout(opening.current.timer);
      if (compact) current.current.dismiss();
      opening.current.frame = requestAnimationFrame(() => {
        opening.current.timer = setTimeout(go, compact && Platform.OS === "web" ? SLIDE_MS : 0);
      });
    },
    [compact],
  );

  const openTab = useCallback(
    ({ workspaceRef }: Thread, { terminal, tabId }: OpenTab) =>
      goTo(() => {
        const { navigation, layoutOf } = current.current;
        if (terminal) return navigation.openTerminal(terminal);
        if (!workspaceRef || !tabId) return;
        try {
          layoutOf?.(workspaceRef.id).focus(tabId);
        } catch {
          // The tab is gone; its workspace is the next best place.
        }
        navigation.openWorkspace(workspaceRef);
      }),
    [goTo],
  );

  const openThread = useCallback(
    (thread: Thread, event?: GestureResponderEvent) => {
      const { selectedAgentKey } = current.current;
      const click = event?.nativeEvent as unknown as Partial<MouseEvent> | undefined;
      const listedOpen = selectedAgentKey && orderedKeys.current.includes(selectedAgentKey) ? selectedAgentKey : null;
      if (click?.ctrlKey || click?.metaKey) return setPicked(toggleKey(selectionRef.current, thread.key, listedOpen));
      if (click?.shiftKey) return setPicked(selectRange(selectionRef.current, thread.key, orderedKeys.current, listedOpen));
      // Phones have no modifier keys: while selecting, a tap adds or removes.
      if (compact && current.current.selecting) return setPicked(toggleKey(selectionRef.current, thread.key, null));
      clearSelection();
      setMenu(null);
      if (!compact) setClicked(thread.key);
      goTo(() => current.current.navigation.openAgent(thread.ref));
    },
    [clearSelection, compact, goTo],
  );

  const openMenu = useCallback((thread: Thread, position?: { x: number; y: number }) => {
    if (isDragging()) return;
    if (selectionRef.current.keys.has(thread.key)) return setSelectionMenu({ position: position ?? null });
    setMenu({
      threadKey: thread.key,
      initialPage: "main",
      position: position ?? null,
    });
  }, [isDragging]);

  const openSnooze = useCallback((thread: Thread) => {
    setMenu({
      threadKey: thread.key,
      initialPage: "snooze",
      position: null,
    });
  }, []);

  /** Opens or closes a group or a list of subagents, and remembers it. */
  const toggleRemembered = useCallback((key: string) => {
    setToggledGroups((keys) => (keys.includes(key) ? keys.filter((other) => other !== key) : [...keys, key].slice(-MAX_TOGGLED_GROUPS)));
  }, [setToggledGroups]);

  const callbacks = useMemo<ThreadRowCallbacks>(
    () => ({
      openThread,
      openMenu,
      inspect,
      settle: (thread) => void current.current.actions.settle(thread),
      restore: (thread) => void current.current.actions.restore(thread),
      openSnooze,
      wake: (thread) => void current.current.actions.wake(thread),
      unpin: (thread) => void current.current.actions.unpin(thread),
      toggleWork: (thread) => toggleRemembered(workKey(thread)),
      openTab,
    }),
    [inspect, openMenu, openSnooze, openTab, openThread, toggleRemembered],
  );

  const toggleSection = useCallback((key: keyof CollapsedState) => {
    setCollapsed((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const clearFilters = useCallback(() => {
    setOnlyNeeded(false);
    setSearch("");
    setProjectKey(null);
  }, []);

  const totalFiltered = filtered
    ? filtered.pinned.length +
      filtered.active.length +
      filtered.working.length +
      filtered.snoozed.length +
      filtered.settled.length
    : 0;

  const totalThreads = model?.threads.length ?? 0;

  // Search opens every shelf, so a match is never hidden behind a closed header.
  const searching = search.trim() !== "" || needed;
  const isOpen = (key: keyof CollapsedState) => searching || !collapsed[key];
  const openShelves = filtered
    ? (["working", "snoozed", "settled"] as const).filter(
        (key) => isOpen(key) && filtered[key].length > 0,
      ).length
    : 0;
  // Open shelves share under half the window, so the inbox above always keeps room.
  const shelfMaxHeight = Math.max(84, Math.round(((ownHeight || windowHeight) * 0.42) / Math.max(1, openShelves)));

  const allGroups = useMemo(() => {
    const byId = new Map<string, ThreadGroup>();
    for (const thread of model?.threads ?? []) {
      if (thread.group && !byId.has(thread.group.id)) byId.set(thread.group.id, thread.group);
    }
    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [model]);

  const clustersOf = (section: GroupSection, threads: readonly Thread[]) =>
    listClusters(section, threads, {
      byProject: prefs.groupByProject,
      isOpen: (key, start) => searching || toggledGroups.includes(key) !== start,
    });

  /** The next chat that waits for you, down the list from the open one and around again. */
  nextChat.go = () => {
    if (!model) return;
    const listed = (["pinned", "active", "working"] as const).flatMap((section) => clustersOf(section, model.sections[section]).flatMap(({ members }) => members));
    const from = listed.findIndex((thread) => thread.key === selectedAgentKey);
    const next = [...listed.slice(from + 1), ...listed.slice(0, Math.max(0, from))].find(needsYou);
    if (next) openThread(next);
    else toast.show(from >= 0 && needsYou(listed[from]!) ? "No other chat needs you." : "No chat needs you.");
  };

  const renderCluster = (section: GroupSection, cluster: ListCluster, variant: "card" | "slim", nested = cluster.heading !== null) => {
    const { heading, inside: place, members, shown } = cluster;
    const movable = canReorder;
    const active = members.some((thread) => thread.key === selectedAgentKey);
    // A drag moves the workspace as one row, so what is open in it steps aside.
    const placeOpen = place !== null && place.open && drag === null;
    const [top] = members;
    const rest = members.slice(1);
    const rowsFor = (threads: readonly Thread[], within: "first" | "rest" | null, below?: React.ReactNode) => (
      <SectionRows
        below={below}
        threads={threads}
        hideWork={within === "first"}
        settleBlocked={within === "first" && !canSettleAll(inside.get(top!.key) ?? [])}
        tabsOf={within === "rest" ? members : undefined}
        ui={ui}
        selectedKey={selectedAgentKey}
        show={prefs}
        now={now}
        variant={heading || within === "rest" ? "slim" : variant}
        nested={nested || within === "rest"}
        groupActive={active}
        draggable={movable && within !== "rest"}
        flashes={flashes}
        replies={replies}
        marked={selection.keys}
        picking={compact && selecting}
        hideTabs={drag !== null}
        openWork={toggledGroups}
        motion={motion}
        callbacks={callbacks}
      />
    );
    if (place && top) {
      return (
        <View key={cluster.key}>
          {rowsFor([top], "first",
          <InsideLine
            top={top}
            inside={rest}
            show={prefs}
            open={placeOpen}
            active={rest.some((thread) => thread.key === selectedAgentKey)}
            replied={hasReply(rest, replies)}
            flash={newestFlash(rest, flashes)}
            motion={motion}
            ui={ui}
            onToggle={() => toggleRemembered(place.toggleKey)}
          />,
          )}
          {placeOpen ? (
            <>
              {Object.values(shownWork(top, prefs)).includes(true) ? (
                <WorkList bare show={prefs} thread={top} open now={now} ui={ui} onToggle={NOTHING} onOpenChat={() => openThread(top)} />
              ) : null}
              {rowsFor(rest, "rest")}
            </>
          ) : null}
        </View>
      );
    }
    const rows = rowsFor(shown, null);
    if (!heading) return <Fragment key={cluster.key}>{rows}</Fragment>;
    const { group, toggleKey } = heading;
    return (
      <View key={cluster.key}>
        <GroupHeading
          ui={ui}
          name={heading.name}
          members={members}
          showAgents={prefs.showAgents}
          open={heading.open}
          active={active}
          project={group === null}
          pinned={section === "pinned"}
          look={prefs.statusLook}
          replied={!heading.open && hasReply(members, replies)}
          flash={heading.open ? null : newestFlash(members, flashes)}
          motion={motion}
          rowKey={cluster.key}
          draggable={movable && section !== "snoozed" && section !== "settled"}
          dropTarget={
            drag !== null && group !== null && drag.section === section &&
            drag.group === group.id && drag.source.group !== group.id
          }
          testID={`t3-sidebar-group-${section}-${heading.id}`}
          onToggle={() => toggleRemembered(toggleKey)}
          onMenu={
            group
              ? (position) => {
                  if (!isDragging()) setGroupMenu({ groupId: group.id, section, position });
                }
              : undefined
          }
        />
        {shown.length > 0 ? rows : null}
      </View>
    );
  };

  const renderRows = (section: GroupSection, threads: readonly Thread[], variant: "card" | "slim") =>
    clustersOf(section, threads).map((cluster) => renderCluster(section, cluster, variant));

  const visibleSettled = (threads: readonly Thread[]) => (searching ? threads : threads.slice(0, settledCount));

  const isParked = (source: DragSource) => source.section === "snoozed" || source.section === "settled";

  /** The word on the dragged row, and the line in the undo bar. A plain reorder has neither. */
  const dropWords = (source: DragSource, target: DropTarget): { verb: string | null; label: string | null } => {
    const title = model?.threads.find((thread) => thread.key === source.key)?.title ?? "chat";
    if (target.kind === "settle") return { verb: "Settle", label: null };
    if (target.kind === "pin") return { verb: "Pin", label: null };
    const { section, group } = target.slot;
    if (section !== source.section) {
      if (section === "pinned") return { verb: "Pin", label: `Pinned “${title}”` };
      if (source.section === "snoozed") return { verb: "Wake", label: `Woke “${title}”` };
      if (source.section === "settled") return { verb: "Restore", label: `Restored “${title}”` };
      return { verb: "Unpin", label: `Unpinned “${title}”` };
    }
    if (group === source.group) return { verb: null, label: null };
    const name = allGroups.find((entry) => entry.id === group)?.name;
    return name
      ? { verb: `Add to ${name}`, label: `Moved “${title}” to “${name}”` }
      : { verb: "Take out of group", label: `Took “${title}” out of its group` };
  };

  if (filtered && canReorder) {
    const rowsOf = (section: GroupSection, threads: readonly Thread[]): DragRow[] =>
      clustersOf(section, threads).flatMap(({ key, heading, inside: place, shown }): DragRow[] => [
        ...(heading ? [{ type: "group" as const, key, section, group: heading.id, collapsed: !heading.open }] : []),
        ...(place ? shown.slice(0, 1) : shown).map((thread) => ({
          type: "thread" as const,
          key: thread.key,
          section,
          group: heading?.id ?? null,
        })),
      ]);
    const byKey = new Map(Object.values(filtered).flat().map((thread) => [thread.key, thread]));

    dragConfig.current = {
      rows: [
        { type: "label", section: "pinned" },
        ...rowsOf("pinned", filtered.pinned),
        { type: "label", section: "active" },
        ...rowsOf("active", filtered.active),
        ...(isOpen("working") ? [{ type: "label" as const, section: "working" as const }, ...rowsOf("working", filtered.working)] : []),
        ...(isOpen("snoozed") ? rowsOf("snoozed", filtered.snoozed) : []),
        ...(isOpen("settled") ? rowsOf("settled", visibleSettled(filtered.settled)) : []),
      ],
      canSettle: (source) => {
        const thread = byKey.get(source.key);
        return thread ? canSettle(thread.agent).ok && canSettleAll(inside.get(thread.key) ?? []) : false;
      },
      verbFor: (source, target) => dropWords(source, target).verb,
      onDrop: (source, target) => {
        const thread = byKey.get(source.key);
        if (target.kind === "settle") {
          if (thread) void actions.settle(thread);
          return;
        }
        if (target.kind === "pin") {
          if (thread) void actions.pin(thread);
          return;
        }
        const { slot, rest } = target;
        const chatsOf = (key: string) => inside.get(key) ?? [byKey.get(key)!];
        const listed = filtered[slot.section];
        const moved =
          source.type === "thread"
            ? [source.key]
            : listed.filter((entry) => entry.group?.id === source.group).map((entry) => entry.key);
        const ranks = planDropRanks({
          rest,
          source,
          moved,
          slot,
          membersOf: (group) => listed.filter((entry) => entry.group?.id === group).map((entry) => entry.key),
          // A workspace lists where the first of its chats would.
          valueOf: (key) => Math.max(...chatsOf(key).map((entry) => sortValue(entry, slot.section))),
          now: Date.now(),
        });
        // What moves the first chat of a workspace moves the others with it.
        const placed = [...ranks].flatMap(([key, rank]) =>
          chatsOf(key).flatMap((entry) => (entry.key === key || slot.section !== "pinned" || entry.lane === "pinned" ? [{ entry, rank, lead: key }] : [])),
        );
        const moves = placed.map(({ entry, rank, lead }): ThreadMove => {
          const own = lead === source.key;
          const changesGroup = own && !isParked(source) && slot.group !== source.group;
          return {
            thread: entry,
            place: { section: slot.section, rank },
            // Only a pinned chat holds a place in Pinned, so a chat that needs one is pinned.
            ...(slot.section === "pinned" && entry.lane !== "pinned" && source.type === "thread"
              ? { to: "pinned" as const }
              : own && slot.section === "active" && entry.lane !== "active"
                ? { to: "active" as const }
                : {}),
            ...(changesGroup
              ? { group: allGroups.find((group) => group.id === slot.group) ?? null }
              : {}),
          };
        });
        void actions.move(moves, dropWords(source, target).label);
      },
    };
  }

  orderedKeys.current = filtered
    ? (["pinned", "active", "working", "snoozed", "settled"] as const).flatMap((section) =>
        (section === "pinned" || section === "active" || isOpen(section))
          ? clustersOf(section, section === "settled" ? visibleSettled(filtered.settled) : filtered[section]).flatMap(
              ({ shown }) => shown.map((thread) => thread.key),
            )
          : [],
      )
    : [];
  const hoverThread = hoverTarget && !drag && !menuOpen ? model?.threads.find((thread) => thread.key === hoverTarget.key) : undefined;

  const peek = prefs.detailsCard && !menuOpen ? touch.peek : null;
  const peekThread = peek ? model?.threads.find((thread) => thread.key === peek.key) : undefined;

  const groupMenuThreads = groupMenu
    ? (model?.threads.filter((thread) => thread.group?.id === groupMenu.groupId) ?? [])
    : [];

  const scrollToPinned = () => inboxView.current?.scrollTo({ y: 0, animated: true });

  const renderShelf = (key: keyof CollapsedState, label: string, threads: readonly Thread[]) => {
    const visible = key === "settled" ? visibleSettled(threads) : threads;
    const hidden = threads.length - visible.length;
    return (
      <View key={key}>
        <ShelfHead settled={key === "settled"}>
          <StateFlash flash={isOpen(key) ? null : newestFlash(threads, flashes)} motion={motion} ui={ui} />
        <SectionHeader
          ui={ui}
          label={label}
          count={threads.length}
          replied={!isOpen(key) && hasReply(threads, replies)}
          pinned={key === "working" && !isOpen(key) ? (filtered?.pinned.filter((thread) => thread.working).length ?? 0) : 0}
          onPinned={scrollToPinned}
          dropTarget={key === "settled" && drag?.section === "settled"}
          open={isOpen(key)}
          toggle={() => toggleSection(key)}
          testID={`t3-sidebar-section-${key}`}
        />
        </ShelfHead>
        {isOpen(key) && threads.length > 0 ? (
          <ShelfScroll
            style={{ maxHeight: docked ? shelfMaxHeight : undefined, flexGrow: 0 }}
            keyboardShouldPersistTaps="handled"
            testID={`t3-sidebar-shelf-${key}`}
            scrollEnabled={!touch.held}
            scroller={key === "working" ? scrollers.working : undefined}
          >
            {renderRows(key, visible, key === "working" ? "card" : "slim")}
            {hidden > 0 ? (
              <Pressable
                accessibilityRole="button"
                testID="t3-sidebar-settled-more"
                onPress={() => setSettledCount((count) => count + SETTLED_PAGE_COUNT)}
                style={({ pressed }) => ({
                  height: 36,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingHorizontal: 12,
                  borderRadius: ui.radius,
                  backgroundColor: pressed ? ui.p.sidebarRowHover : "transparent",
                })}
              >
                <Icon name="ChevronDown" size={16} color={ui.p.sidebarMutedForeground} />
                <Text style={{ color: ui.p.sidebarMutedForeground, fontSize: ui.font.body }}>
                  Show {Math.min(hidden, SETTLED_PAGE_COUNT)} more
                </Text>
              </Pressable>
            ) : null}
          </ShelfScroll>
        ) : null}
      </View>
    );
  };

  /** The row or group in the air, drawn once more above everything. */
  const liftedContent = (source: DragSource) => {
    const sections = source.section === "snoozed" || source.section === "settled" ? "slim" : "card";
    const cluster = filtered
      ? clustersOf(source.section, filtered[source.section]).find(({ key, members }) =>
          source.type === "group" ? key === source.key : members.some((thread) => thread.key === source.key))
      : undefined;
    if (!cluster) return null;
    return source.type === "group"
      ? renderCluster(source.section, cluster, sections)
      : renderCluster(source.section, { ...cluster, heading: null, inside: null, shown: cluster.members.filter((thread) => thread.key === source.key) }, cluster.heading ? "slim" : sections, cluster.heading !== null);
  };

  let mainContent: React.ReactNode = null;
  let shelfContent: React.ReactNode = null;
  const loadingView = (
      <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 40, gap: 10 }}>
        <ActivityIndicator size="small" color={ui.c.foregroundMuted} />
        <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small }}>Loading chats…</Text>
      </View>
  );
  if (loading && !model) {
    mainContent = loadingView;
  } else if (error && !data) {
    mainContent = (
      <SidebarEmpty
        ui={ui}
        title="Could not load chats"
        detail={error}
        actionLabel="Try again"
        onAction={refetch}
      />
    );
  } else if (model && filtered) {
    if (totalThreads === 0 && loading) {
      mainContent = loadingView;
    } else if (totalThreads === 0) {
      mainContent = (
        <SidebarEmpty
          ui={ui}
          title="No chats yet"
          detail="Start a chat on any connected host and it will appear here."
        />
      );
    } else if (hasFilters && totalFiltered === 0) {
      mainContent = (
        <SidebarEmpty
          ui={ui}
          title={needed && neededCount === 0 ? "Nothing needs you" : "No matching chats"}
          detail={needed && neededCount === 0 ? "No chat waits for an answer or approval, and none has failed." : needed ? "Chats that need you are hidden by the search or project filter." : "Try another search or clear the project filter."}
          actionLabel={needed ? "Show all chats" : "Clear filters"}
          onAction={clearFilters}
        />
      );
    } else {
      const mainCount = filtered.pinned.length + filtered.active.length;
      const shelfCount = filtered.working.length + filtered.snoozed.length + filtered.settled.length;
      mainContent = (
        <>
          {/* T3 Code gives these no header: pinned rows carry a pin and sit first. */}
          {drag && drag.source.section !== "working" ? (
            <DragBox rowKey="label:pinned">
              <DragLabel ui={ui} label="Pinned" target={drag.section === "pinned"} />
            </DragBox>
          ) : null}
          <View onLayout={(event) => setPinnedEnd(event.nativeEvent.layout)}>{renderRows("pinned", filtered.pinned, "card")}</View>
          {drag && drag.source.section !== "working" ? (
            <DragBox rowKey="label:active">
              <DragLabel ui={ui} label="Active" target={drag.section === "active"} />
            </DragBox>
          ) : null}
          {renderRows("active", filtered.active, "card")}
          {!hasFilters && mainCount === 0 && !drag ? (
            <Text
              style={{
                color: ui.c.foregroundMuted,
                fontSize: ui.font.small,
                lineHeight: ui.line.small,
                paddingHorizontal: 10,
                paddingVertical: 6,
              }}
            >
              Inbox zero — nothing needs you right now.
            </Text>
          ) : null}
          {hasFilters && mainCount === 0 && shelfCount > 0 ? (
            <Text
              style={{
                color: ui.c.foregroundMuted,
                fontSize: ui.font.small,
                lineHeight: ui.line.small,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              Matches are in the shelves below.
            </Text>
          ) : null}
        </>
      );
      shelfContent = (
        <>
          {filtered.working.length > 0 ? renderShelf("working", "Working", filtered.working) : null}
          {filtered.snoozed.length > 0 ? renderShelf("snoozed", "Snoozed", filtered.snoozed) : null}
          {renderShelf("settled", "Settled", filtered.settled)}
        </>
      );
    }
  }

  const shelves = shelfContent ? (
    <DragLandmark
      name="shelves"
      testID="t3-sidebar-shelves"
      style={{ flexShrink: 0, paddingHorizontal: docked ? 6 : 0, paddingTop: 2, paddingBottom: 4 }}
    >
      {shelfContent}
    </DragLandmark>
  ) : null;

  return (
    <RoundedFont on={prefs.roundedFont}>
    <InSidebarContext.Provider value>
    <TurnGate on={prefs.turningMarks} smooth={prefs.smoothStatus}>
    {listsWorkspaces(prefs) ? <WatchOpenTabs threads={model?.threads ?? NO_THREADS} layoutOf={layoutOf} /> : null}
    <SnoozeContext.Provider value={snoozeHours}>
    <TouchDragContext.Provider value={compact ? touch.api : null}>
    <View
      ref={layoutRef}
      testID="t3-sidebar-layout"
      style={{ flex: 1, minHeight: 0, backgroundColor: ui.c.surface0 }}
      onLayout={(event) => setOwnHeight(event.nativeEvent.layout.height)}
      onTouchStart={sidebarTouched}
      {...(compact ? touch.handlers : {})}
    >
      <View style={{ paddingHorizontal: 8, paddingTop: compact ? 8 : 2, paddingBottom: 6, gap: 6 }}>
        {!compact ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2, minHeight: 36 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Paseo home, start a new chat"
              onPress={startNewChat}
              style={({ pressed }) => ({
                flex: 1,
                minWidth: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                paddingLeft: 4,
                minHeight: 34,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Icon icon={paseoLogo} size={18} color={ui.p.sidebarForeground} />
              <Text
                style={{
                  fontSize: 14,
                  lineHeight: 20,
                  fontWeight: "600",
                  letterSpacing: -0.15,
                  color: ui.p.sidebarForeground,
                }}
              >
                Paseo
              </Text>
            </Pressable>
            <ActionButton
              ui={ui}
              label="Go back"
              icon="ArrowLeft"
              small
              onPress={() => navigateHistory("back")}
            />
            <ActionButton
              ui={ui}
              label="Go forward"
              icon="ArrowRight"
              small
              onPress={() => navigateHistory("forward")}
            />
            {openSettings ? (
              <ActionButton
                ui={ui}
                label="T3 Paseo Sidebar settings"
                icon="Settings"
                small
                onPress={() => {
                  openSettings();
                  dismiss();
                }}
              />
            ) : null}
          </View>
        ) : null}
        {/* T3 Code's sidebar thread header: a quiet search field that fills in on hover/focus. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingLeft: 8,
              paddingRight: 4,
              borderRadius: ui.radius,
              backgroundColor: searchFocused ? ui.p.sidebarRowHover : "transparent",
              borderWidth: 1,
              borderColor: searchFocused ? withAlpha(ui.p.focus, 0.7) : "transparent",
              minHeight: compact ? 40 : 32,
            }}
          >
            <Icon name="Search" size={16} color={ui.p.iconMuted} />
            <TextInput
              accessibilityLabel="Search chats"
              testID="t3-sidebar-search"
              placeholder="Search"
              placeholderTextColor={ui.p.sidebarMutedForeground}
              value={search}
              onChangeText={setSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              autoCorrect={false}
              autoCapitalize="none"
              style={{
                flex: 1,
                minWidth: 0,
                color: ui.p.sidebarForeground,
                fontSize: ui.font.body,
                lineHeight: 20,
                fontWeight: "500",
                paddingVertical: compact ? 8 : 5,
                paddingHorizontal: 0,
              }}
            />
            {search !== "" ? (
              <ActionButton
                ui={ui}
                label="Clear search"
                icon="X"
                small
                onPress={() => setSearch("")}
              />
            ) : null}
          </View>
          <ActionButton
            ui={ui}
            label={
              selectedProject ? `Filter by project, ${selectedProject.name}` : "Filter by project"
            }
            icon="ListFilter"
            selected={projectKey !== null}
            small
            onPress={() => setProjectPickerOpen(true)}
            testID="t3-sidebar-project-filter"
          />
          {prefs.needsYouButton ? <NeedsYouButton count={neededCount} on={needed} ui={ui} onPress={() => setOnlyNeeded(!onlyNeeded)} /> : null}
          {!compact && Platform.OS === "web" ? (
            <ActionButton
              ui={ui}
              label="Sidebar navigation"
              icon="Menu"
              small
              testID="t3-sidebar-navigation"
              onPress={() => setProjectPickerOpen(false)}
            />
          ) : null}
          {!compact && Platform.OS === "web" ? (
            <ActionButton ui={ui} label="New chat" icon="SquarePen" small onPress={startNewChat} />
          ) : null}
          {compact ? (
            <ActionButton
              ui={ui}
              label={selecting ? "Stop selecting" : "Select chats"}
              icon="ListChecks"
              selected={selecting}
              small
              testID="t3-sidebar-select"
              onPress={() => (selecting ? clearSelection() : setPickMode(true))}
            />
          ) : null}
          {compact ? (
            <ActionButton
              ui={ui}
              label="Plugins"
              icon="Blocks"
              small
              testID="t3-sidebar-plugins"
              onPress={() => setPluginMenuOpen(true)}
            />
          ) : null}
          {compact && openSettings ? (
            <ActionButton
              ui={ui}
              label="T3 Paseo Sidebar settings"
              icon="Settings"
              small
              onPress={() => {
                openSettings();
                dismiss();
              }}
            />
          ) : null}
        </View>
        {selectedProject ? (
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 2 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Project filter: ${selectedProject.name}. Clear filter.`}
              onPress={() => setProjectKey(null)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 8,
                minHeight: compact ? 32 : 24,
                borderRadius: ui.radius,
                borderWidth: 1,
                borderColor: ui.p.sidebarBorder,
                backgroundColor: "transparent",
              }}
            >
              <Icon name="ListFilter" size={12} color={ui.p.sidebarMutedForeground} />
              <Text
                numberOfLines={1}
                style={{
                  color: ui.p.sidebarMutedForeground,
                  fontSize: ui.font.small,
                  fontWeight: "500",
                  maxWidth: 180,
                }}
              >
                {selectedProject.name}
                {selectedProject.hostLabel && (data?.hosts.length ?? 0) > 1
                  ? ` · ${selectedProject.hostLabel}`
                  : ""}
              </Text>
              <Icon name="X" size={12} color={ui.p.sidebarMutedForeground} />
            </Pressable>
          </View>
        ) : null}
        {data?.failedHosts.length ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 }}>
            <Icon name="CircleAlert" size={13} color={ui.c.statusWarning} />
            <Text
              style={{
                flex: 1,
                color: ui.c.foregroundMuted,
                fontSize: ui.font.small,
                lineHeight: ui.line.small,
              }}
            >
              Could not load {data.failedHosts.join(", ")}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={refetch}
              style={{ paddingHorizontal: 6, minHeight: 28, justifyContent: "center" }}
            >
              <Text style={{ color: ui.c.foreground, fontSize: ui.font.small, fontWeight: "600" }}>
                Retry
              </Text>
            </Pressable>
          </View>
        ) : null}
        {error && data ? <InlineError ui={ui} message={error} /> : null}
      </View>
      <DragLandmark name="inbox" style={{ flex: 1, minHeight: 0 }}>
        <ScrollView
          ref={inboxView}
          style={{ flex: 1, minHeight: 0 }}
          contentContainerStyle={{ paddingHorizontal: 6 }}
          keyboardShouldPersistTaps="handled"
          testID="t3-sidebar-scroll"
          scrollEnabled={!touch.held}
          scrollEventThrottle={16}
          onScroll={(event) => {
            inboxOffset.current = event.nativeEvent.contentOffset.y;
            checkPinned();
          }}
        >
          <DragLandmark name="inbox" list style={{ paddingBottom: 6 }}>{mainContent}</DragLandmark>
          {docked ? null : shelves}
        </ScrollView>
        {pinnedAbove && !drag && filtered && filtered.pinned.length > 0 ? (
          <PinnedBar
            ui={ui}
            threads={filtered.pinned}
            listed={clustersOf("pinned", filtered.pinned).flatMap(({ inside: place, members }) => (place ? members.slice(0, 1) : members))}
            show={prefs}
            flash={newestFlash(filtered.pinned, flashes)}
            replied={hasReply(filtered.pinned, replies)}
            motion={motion}
            onPress={scrollToPinned}
          />
        ) : null}
      </DragLandmark>
      {/* Takes its own room: it stays until you finish, so it must not cover the last row. */}
      {selecting ? (
        <View
          testID="t3-sidebar-selection"
          style={{
            marginHorizontal: 8,
            marginBottom: 4,
            backgroundColor: ui.p.surfaceOverlay,
            borderColor: withAlpha(ui.p.infoForeground, 0.45),
            borderWidth: 1,
            borderRadius: ui.outerRadius,
            paddingLeft: 12,
            paddingRight: 6,
            paddingVertical: 6,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Text style={{ flex: 1, color: ui.c.foreground, fontSize: ui.font.small, lineHeight: ui.line.small }}>
            {selection.keys.size === 0 ? "Tap chats to select them" : `${chatCount(selection.keys.size)} selected`}
          </Text>
          {selection.keys.size > 0 ? (<>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Group the selected chats"
            testID="t3-sidebar-selection-to-group"
            onPress={() => setSelectionMenu({ position: null, page: "group" })}
            style={({ pressed }) => ({
              minHeight: compact ? 38 : 30,
              paddingHorizontal: 10,
              justifyContent: "center",
              borderRadius: ui.innerRadius,
              backgroundColor: pressed ? ui.pressed : ui.hover,
            })}
          >
            <Text style={{ color: ui.p.infoForeground, fontSize: ui.font.small, fontWeight: "500" }}>Group…</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Actions for the selected chats"
            testID="t3-sidebar-selection-actions"
            onPress={() => setSelectionMenu({ position: null })}
            style={({ pressed }) => ({
              minHeight: compact ? 38 : 30,
              paddingHorizontal: 10,
              justifyContent: "center",
              borderRadius: ui.innerRadius,
              backgroundColor: pressed ? ui.pressed : ui.hover,
            })}
          >
            <Text style={{ color: ui.p.infoForeground, fontSize: ui.font.small, fontWeight: "500" }}>Actions…</Text>
          </Pressable>
          </>) : null}
          <ActionButton ui={ui} label={compact ? "Stop selecting" : "Clear selection"} icon="X" small onPress={clearSelection} />
        </View>
      ) : null}
      {/* Zero height: the undo bar floats over the list and never covers a shelf. */}
      <View style={{ height: 0, zIndex: 20 }}>
      {actions.undo && !selecting ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 8,
            right: 8,
            bottom: 6,
            zIndex: 20,
            backgroundColor: ui.p.surfaceOverlay,
            borderColor: ui.p.border,
            borderWidth: 1,
            borderRadius: ui.outerRadius,
            paddingLeft: 12,
            paddingRight: 6,
            paddingVertical: 6,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            shadowColor: "#000",
            shadowOpacity: 0.2,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 6 },
            elevation: 8,
          }}
        >
          <Text
            numberOfLines={2}
            style={{
              flex: 1,
              color: ui.c.foreground,
              fontSize: ui.font.small,
              lineHeight: ui.line.small,
            }}
          >
            {actions.undo.label}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo"
            onPress={() => void actions.undoNow()}
            style={({ pressed }) => ({
              minHeight: compact ? 38 : 30,
              paddingHorizontal: 10,
              justifyContent: "center",
              borderRadius: ui.innerRadius,
              backgroundColor: pressed ? ui.pressed : ui.hover,
            })}
          >
            <Text style={{ color: ui.p.infoForeground, fontSize: ui.font.small, fontWeight: "500" }}>
              Undo
            </Text>
          </Pressable>
          <ActionButton
            ui={ui}
            label="Dismiss undo"
            icon="X"
            small
            onPress={actions.dismissUndo}
          />
        </View>
      ) : null}
      </View>
      {/* Docked under the list, so Working and Settled stay in view however long the inbox is. */}
      {docked ? shelves : null}

      {compact ? (
        <PluginMenu
          visible={pluginMenuOpen}
          hostIds={hostIds}
          onOpen={(path) => {
            dismiss();
            openPath(path).catch(() => toast.show("Could not open that page.", { variant: "error" }));
          }}
          onClose={() => setPluginMenuOpen(false)}
          theme={theme}
          compact={compact}
        />
      ) : null}

      <ProjectPicker
        visible={projectPickerOpen}
        projects={model?.projects ?? []}
        selectedKey={projectKey}
        showHost={multiHost}
        onAddProject={
          !compact && Platform.OS === "web"
            ? () => {
                if (!openAddProject()) {
                  toast.show("Add project is unavailable in this sidebar layout.", {
                    variant: "warning",
                  });
                }
              }
            : undefined
        }
        onSelect={setProjectKey}
        onClose={() => setProjectPickerOpen(false)}
        theme={theme}
        compact={compact}
      />

      <ThreadMenu
        visible={menu !== null && menuThread !== null}
        thread={menuThread}
        initialPage={menu?.initialPage ?? "main"}
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        theme={theme}
        compact={compact}
        actions={actions}
        groups={allGroups}
        together={menuThread ? (inside.get(menuThread.key)?.length ?? 1) : 1}
        details={compact && prefs.detailsCard}
        repliedAt={menuThread ? (replies.get(menuThread.key) ?? null) : null}
        onSelect={compact ? (thread) => (setPickMode(true), setPicked(toggleKey(NO_SELECTION, thread.key, null))) : undefined}
      />

      <SelectionMenu
        start={selectionMenu?.page}
        visible={selectionMenu !== null}
        threads={selectedThreads}
        groups={allGroups}
        position={selectionMenu?.position ?? null}
        onClose={() => setSelectionMenu(null)}
        onDone={clearSelection}
        theme={theme}
        compact={compact}
        actions={actions}
      />
      {hoverThread ? (
        <HoverCard
          thread={hoverThread}
          target={hoverTarget!}
          repliedAt={replies.get(hoverThread.key) ?? null}
          ui={ui}
        />
      ) : null}

      <GroupMenu
        group={groupMenuThreads[0]?.group ?? null}
        section={groupMenu?.section ?? "active"}
        members={
          groupMenu && model
            ? model.sections[groupMenu.section].filter((thread) => thread.group?.id === groupMenu.groupId)
            : []
        }
        all={groupMenuThreads}
        position={groupMenu?.position ?? null}
        onClose={() => setGroupMenu(null)}
        theme={theme}
        compact={compact}
        actions={actions}
      />
      {peek && peekThread ? (
        <PeekCard thread={peekThread} peek={peek} repliedAt={replies.get(peekThread.key) ?? null} ui={ui} />
      ) : null}
      {touch.view ? (
        <TouchDragContext.Provider value={null}>
          <LiftedRow view={touch.view} ui={ui}>{liftedContent(touch.view.source)}</LiftedRow>
        </TouchDragContext.Provider>
      ) : null}
    </View>
    </TouchDragContext.Provider>
    </SnoozeContext.Provider>
    </TurnGate>
    </InSidebarContext.Provider>
    </RoundedFont>
  );
}

/** The row under the finger. */
function LiftedRow({ view, ui, children }: { view: TouchView; ui: UI; children: React.ReactNode }) {
  return (
    <Animated.View
      testID="t3-sidebar-lifted"
      pointerEvents="none"
      style={{
        position: "absolute",
        ...view.home,
        zIndex: 30,
        borderRadius: ui.radius,
        backgroundColor: ui.p.surfaceOverlay,
        borderWidth: 1,
        borderColor: ui.p.border,
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
        elevation: 12,
        opacity: view.opacity,
        transform: [{ translateX: view.x }, { translateY: view.y }],
      }}
    >
      {children}
      {view.verb ? (
        <View
          testID="t3-sidebar-lifted-verb"
          style={{ position: "absolute", top: 6, right: 8, maxWidth: "70%", paddingHorizontal: 8, borderRadius: 5, backgroundColor: "#426ae9" }}
        >
          <Text numberOfLines={1} style={{ color: "#fff", fontSize: 13, lineHeight: 22, fontWeight: "500" }}>{view.verb}</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

export type { ThreadModel };
