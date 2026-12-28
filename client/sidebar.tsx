import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useAutoSettle, useSidebarModel, useThreadActions } from "./data";
import {
  filterSections,
  type Thread,
  type ThreadModel,
} from "./model";
import { ProjectPicker, ThreadMenu, type ThreadMenuPage } from "./menus";
import { paseoLogo } from "./paseo-logo";
import { ThreadRow, type ThreadRowCallbacks } from "./row";
import { ActionButton, createUI, InlineError, SectionHeader, withAlpha, type UI } from "./ui";
import {
  dockNavigation,
  navigateHistory,
  openAddProject,
  openNewChat,
} from "./web";

type CollapsedState = {
  pinned: boolean;
  active: boolean;
  working: boolean;
  snoozed: boolean;
  settled: boolean;
};

const INITIAL_COLLAPSED: CollapsedState = {
  pinned: false,
  active: false,
  working: false,
  snoozed: true,
  settled: true,
};

type MenuState = {
  threadKey: string;
  initialPage: ThreadMenuPage;
  position: { x: number; y: number } | null;
};

function SectionRows({
  threads,
  empty,
  ui,
  selectedKey,
  multiHost,
  showBranch,
  now,
  variant = "card",
  callbacks,
}: {
  threads: readonly Thread[];
  empty?: React.ReactNode;
  ui: UI;
  selectedKey: string | null;
  multiHost: boolean;
  showBranch: boolean;
  now: number;
  variant?: "card" | "slim";
  callbacks: ThreadRowCallbacks;
}) {
  return (
    <View style={{ paddingBottom: 1 }}>
      {threads.length === 0
        ? empty
        : threads.map((thread) => (
            <ThreadRow
              key={thread.key}
              thread={thread}
              selected={thread.key === selectedKey}
              multiHost={multiHost}
              showBranch={showBranch}
              now={now}
              ui={ui}
              variant={variant}
              callbacks={callbacks}
            />
          ))}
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
  theme,
  layout,
  active,
  navigation,
  dismiss,
  openSettings,
}: PluginSidebarViewProps & { openSettings?: () => void }) {
  const compact = layout.compact || layout.platform !== "web";
  const ui = useMemo(() => createUI(theme, compact), [theme, compact]);
  const modelState = useSidebarModel();
  const { model, prefs, now, data, loading, fetching, error, refetch } = modelState;
  const actions = useThreadActions();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [collapsed, setCollapsed] = useState<CollapsedState>(INITIAL_COLLAPSED);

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

  const filtered = useMemo(
    () => (model ? filterSections(model.sections, search, projectKey) : null),
    [model, search, projectKey],
  );
  const selectedProject = model?.projects.find((project) => project.key === projectKey) ?? null;
  const menuThread = menu && model ? model.threads.find((thread) => thread.key === menu.threadKey) ?? null : null;
  const selectedAgentKey = active.agent ? `${active.agent.hostId}/${active.agent.id}` : null;
  const multiHost = (data?.hosts.length ?? 0) > 1;
  const hasFilters = search.trim() !== "" || projectKey !== null;

  useEffect(() => {
    if (menu && !menuThread) setMenu(null);
  }, [menu, menuThread]);

  const openThread = useCallback(
    (thread: Thread) => {
      setMenu(null);
      navigation.openAgent(thread.ref);
    },
    [navigation],
  );

  const openMenu = useCallback((thread: Thread, position?: { x: number; y: number }) => {
    setMenu({
      threadKey: thread.key,
      initialPage: "main",
      position: position ?? null,
    });
  }, []);

  const openSnooze = useCallback((thread: Thread) => {
    setMenu({
      threadKey: thread.key,
      initialPage: "snooze",
      position: null,
    });
  }, []);

  const callbacks = useMemo<ThreadRowCallbacks>(
    () => ({
      openThread,
      openMenu,
      settle: (thread) => void actions.settle(thread),
      restore: (thread) => void actions.restore(thread),
      openSnooze,
      wake: (thread) => void actions.wake(thread),
    }),
    [actions, openMenu, openSnooze, openThread],
  );

  const toggleSection = useCallback((key: keyof CollapsedState) => {
    setCollapsed((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const clearFilters = useCallback(() => {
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

  const renderSection = (
    key: keyof CollapsedState,
    label: string,
    threads: readonly Thread[],
    options: { empty?: React.ReactNode; hidden?: boolean; icon?: string } = {},
  ) => {
    if (options.hidden || threads.length === 0) return null;
    const open = !collapsed[key];
    return (
      <View key={key}>
        <SectionHeader
          ui={ui}
          label={label}
          count={threads.length}
          open={open}
          toggle={() => toggleSection(key)}
          testID={`t3-sidebar-section-${key}`}
        />
        {open ? (
          <SectionRows
            threads={threads}
            empty={options.empty}
            ui={ui}
            selectedKey={selectedAgentKey}
            multiHost={multiHost}
            showBranch={prefs.showBranch}
            now={now}
            variant={key === "snoozed" || key === "settled" ? "slim" : "card"}
            callbacks={callbacks}
          />
        ) : null}
      </View>
    );
  };

  let mainContent: React.ReactNode = null;
  let shelfContent: React.ReactNode = null;
  if (loading && !model) {
    mainContent = (
      <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 40, gap: 10 }}>
        <ActivityIndicator size="small" color={ui.c.foregroundMuted} />
        <Text style={{ color: ui.c.foregroundMuted, fontSize: ui.font.small }}>Loading chats…</Text>
      </View>
    );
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
    if (totalThreads === 0) {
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
          title="No matching chats"
          detail="Try another search or clear the project filter."
          actionLabel="Clear filters"
          onAction={clearFilters}
        />
      );
    } else {
      const mainCount = filtered.pinned.length + filtered.active.length;
      const shelfCount = filtered.working.length + filtered.snoozed.length + filtered.settled.length;
      mainContent = (
        <>
          {renderSection("pinned", "Pinned", filtered.pinned, { icon: "Pin" })}
          {filtered.active.length > 0 || !hasFilters
            ? renderSection("active", "Active", filtered.active, {
                icon: "Inbox",
                empty: (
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
                ),
              })
            : null}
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
              No matching chats in Active. Matches are in the shelves below.
            </Text>
          ) : null}
        </>
      );
      shelfContent = (
        <>
          {renderSection("working", "Working", filtered.working, { icon: "Activity" })}
          {renderSection("snoozed", "Snoozed", filtered.snoozed, { icon: "Clock3" })}
          {renderSection("settled", "Settled", filtered.settled, { icon: "CheckCheck" })}
        </>
      );
    }
  }

  return (
    <View testID="t3-sidebar-layout" style={{ flex: 1, minHeight: 0, backgroundColor: ui.c.surface0 }}>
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
                label="T3 Sidebar settings"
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
                fontSize: ui.font.small,
                lineHeight: 18,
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
            icon="Folder"
            selected={projectKey !== null}
            small
            onPress={() => setProjectPickerOpen(true)}
            testID="t3-sidebar-project-filter"
          />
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
          {compact && openSettings ? (
            <ActionButton
              ui={ui}
              label="T3 Sidebar settings"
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
            {!fetching ? (
              <Pressable
                accessibilityRole="button"
                onPress={refetch}
                style={{ paddingHorizontal: 6, minHeight: 28, justifyContent: "center" }}
              >
                <Text style={{ color: ui.c.foreground, fontSize: ui.font.small, fontWeight: "600" }}>
                  Retry
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {error && data ? <InlineError ui={ui} message={error} /> : null}
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 6,
          paddingBottom: compact ? 86 : 10,
          flexGrow: 1,
        }}
        keyboardShouldPersistTaps="handled"
        testID="t3-sidebar-scroll"
      >
        {/* One T3 Code list: Pinned and Active first, then Working / Snoozed / Settled
            shelves. Short lists push the shelves to the bottom with mt-auto. */}
        <View style={{ flexGrow: 1 }}>
          {mainContent}
          {shelfContent ? (
            <View testID="t3-sidebar-shelves" style={{ marginTop: "auto", paddingTop: 4 }}>
              {shelfContent}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {actions.undo ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 8,
            right: 8,
            bottom: compact ? 76 : 10,
            zIndex: 20,
            backgroundColor: ui.p.surfaceOverlay,
            borderColor: ui.p.border,
            borderWidth: 1,
            borderRadius: ui.radius + 2,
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
              borderRadius: ui.radius - 1,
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
      />

    </View>
  );
}

export type { ThreadModel };
