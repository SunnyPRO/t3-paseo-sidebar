import type { PluginTheme } from "@getpaseo/plugin";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { RoundedFont, Text } from "./text";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { Preferences } from "../shared/preferences";
import { HOUR_MS, MINUTE_MS } from "../shared/state";
import { NO_FLASHES, type Flash } from "./flash";
import { GroupHeading, type GroupSection } from "./group";
import { buildThreadModel, workspaceRef, type HostDirectory, type OpenTab, type RawAgent, type Thread, type WorkspaceInfo } from "./model";
import type { ThreadRowCallbacks } from "./row";
import { listClusters, SectionRows, workKey } from "./sections";
import { SmoothContext, TurnContext } from "./turning";
import { InsideLine } from "./inside-line";
import { createUI, SectionHeader, withLook, type UI } from "./ui";

const HELPER = "sample/sample-helper";

type Sample = Partial<RawAgent> & { id: string; title: string; machine: string; project: string; ago: number; workspace?: Partial<WorkspaceInfo> };

/** Made-up chats that together show every field the settings change. */
function sampleHosts(now: number, busy: boolean): HostDirectory[] {
  const iso = (ago: number) => new Date(now - ago).toISOString();
  const group = { "t3-sidebar.group": { id: "sample", name: "Faster checkout" } };
  const samples: Sample[] = [
    {
      id: "sample-pinned", title: "Prepare the 4.2 release", machine: "macbook-pro", project: "storefront", ago: 25 * MINUTE_MS,
      metadata: { "t3-sidebar.state": { v: 1, pinned: { at: iso(HOUR_MS) } } },
      workspace: { branch: "release/4.2", diffStat: { additions: 1240, deletions: 318 }, isDirty: true, aheadBehind: { ahead: 6, behind: 0 }, pullRequest: pullRequest(482) },
    },
    {
      id: "sample-group-1", title: "Lazy load product images", machine: "studio-desktop", project: "storefront", ago: 30 * MINUTE_MS, metadata: group,
      ...(busy
        ? { status: "running", activeTurn: { turnId: "g", startedAt: iso(MINUTE_MS) } }
        : { requiresAttention: true, attentionReason: "finished", attentionTimestamp: iso(30 * MINUTE_MS) }),
      workspace: { branch: "lazy-images", diffStat: { additions: 74, deletions: 22 }, pullRequest: pullRequest(477) },
    },
    { id: "sample-group-2", title: "Split the checkout bundle", machine: "build-server", project: "storefront", provider: "codex", ago: 50 * MINUTE_MS, metadata: group, workspace: { branch: "split-checkout" } },
    {
      id: "sample-approve", title: "Delete unused buckets", machine: "build-server", project: "api", ago: 9 * MINUTE_MS,
      requiresAttention: true, attentionReason: "permission", attentionTimestamp: iso(9 * MINUTE_MS), pendingPermissions: [{ id: "p", kind: "tool" }],
      workspace: { branch: "cleanup-buckets", labels: ["infra"], diffStat: { additions: 18, deletions: 402 } },
    },
    { id: "sample-helper", title: "Look up the old bucket names", machine: "build-server", project: "api", ago: 2 * HOUR_MS, workspace: { branch: "cleanup-buckets" } },
    {
      id: "sample-working", title: "Add Apple Pay to checkout", machine: "macbook-pro", project: "mobile", ago: 3 * MINUTE_MS, status: "running",
      activeTurn: { turnId: "t", startedAt: iso(3 * MINUTE_MS) }, waitingOn: 6, backgroundWork: { count: 1, runningCount: 1 },
      subagentWork: { count: 2, more: false, list: [
        { id: "w", name: "Compare payment providers", kind: "Workflow", startedAt: iso(3 * MINUTE_MS) },
        { id: "s", name: "Check the checkout tests", kind: "Explore", startedAt: iso(MINUTE_MS) },
      ] }, options: { ultracode: true },
      workspace: { branch: "apple-pay", diffStat: { additions: 131, deletions: 4 }, pullRequest: { ...pullRequest(911), isDraft: true } },
    },
  ];
  const machines = [...new Set(samples.map(({ machine }) => machine))];
  return machines.map((machine) => {
    const own = samples.filter((sample) => sample.machine === machine);
    return {
      serverId: "sample",
      label: machine,
      activeWorkspaceIds: null,
      workspaces: new Map(own.map(({ id, workspace }) => [id, {
        id, projectRef: null, name: id, title: null, directory: null, branch: null, labels: [],
        diffStat: null, pullRequest: null, isDirty: null, aheadBehind: null, ...workspace,
      }])),
      entries: own.map(({ machine: _machine, project, ago, workspace: _workspace, ...agent }) => ({
        agent: {
          provider: "claude", cwd: "/", workspaceId: agent.id, model: null, status: "idle",
          createdAt: iso(ago + HOUR_MS), updatedAt: iso(ago), lastUserMessageAt: iso(ago), ...agent,
        },
        project: { projectKey: project, projectName: project },
      })),
    };
  });
}

function pullRequest(number: number) {
  return { number, url: `sample:${number}`, title: "", state: "open", isDraft: false, isMerged: false, checksStatus: null, reviewDecision: null, mergeable: null };
}

const nothing = () => {};
const CALLBACKS: ThreadRowCallbacks = {
  openThread: nothing, inspect: nothing, openMenu: nothing, settle: nothing, restore: nothing, openSnooze: nothing, wake: nothing, unpin: nothing, toggleWork: nothing, openTab: nothing,
};
const NONE = new Set<string>();
const OPEN_TABS = new Map<string, readonly OpenTab[]>([
  [workspaceRef("sample", "sample-approve").key, [
    { key: "terminal:dev", title: "npm run dev", kind: "Terminal", icon: "Terminal" },
    { key: "tab:readme", title: "README.md", kind: "File", icon: "FileText" },
  ]],
]);
const NO_REPLIES = new Map<string, number>();
const SUBAGENTS = new Set([HELPER]);

/** A workspace opened inside its first chat. */
function PreviewInside({ members, prefs, now, ui }: { members: readonly Thread[]; prefs: Preferences; now: number; ui: UI }) {
  const [top, ...rest] = members;
  const rows = { ui, selectedKey: null, show: prefs, now, flashes: NO_FLASHES, motion: "pulse", replies: NO_REPLIES, marked: NONE, callbacks: CALLBACKS } as const;
  return (
    <>
      <SectionRows {...rows} threads={[top!]} hideWork below={<InsideLine top={top!} inside={rest} show={prefs} open active={false} replied={false} flash={null} motion="pulse" ui={ui} onToggle={nothing} />} />
      <SectionRows {...rows} threads={rest} tabsOf={members} variant="slim" nested />
    </>
  );
}

/** The real rows on made-up chats, drawn with the settings below it. */
export function SidebarPreview({ theme: hostTheme, prefs, compact, maxHeight }: { theme: PluginTheme; prefs: Preferences; compact: boolean; maxHeight?: number }) {
  const theme = useMemo(() => withLook(hostTheme, prefs), [hostTheme, prefs]);
  const ui = useMemo(() => createUI(theme, compact), [compact, theme]);
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const { sections } = useMemo(
    () => buildThreadModel({ hosts: sampleHosts(now, busy), preferences: prefs, now, subagentKeys: SUBAGENTS, openTabs: OPEN_TABS }),
    [busy, now, prefs],
  );

  // Choosing a motion plays it once, and so does the button: a chat works for a moment and is done.
  const [flashes, setFlashes] = useState<ReadonlyMap<string, Flash>>(NO_FLASHES);
  const { stateMotion } = prefs;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const play = () => {
    clearTimeout(timer.current);
    setBusy(true);
    setFlashes(NO_FLASHES);
    timer.current = setTimeout(() => {
      setBusy(false);
      setFlashes(new Map([["sample/sample-group-1", { activity: "done", at: Date.now() }]]));
    }, 1200);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const motions = `${stateMotion}:${prefs.smoothStatus}`;
  const shown = useRef(motions);
  useEffect(() => {
    if (shown.current === motions) return;
    shown.current = motions;
    play();
  }, [motions]);

  const list = (section: GroupSection, threads: readonly Thread[]) =>
    listClusters(section, threads, { byProject: prefs.groupByProject, isOpen: (key, start) => start || key.startsWith("inside:") }).map(
      ({ key, heading, inside, members, shown: listed }) => (
        <View key={key}>
          {heading ? (
            <GroupHeading
              ui={ui} name={heading.name} members={members} showAgents={prefs.showAgents} open={heading.open} active={false} project={heading.group === null} pinned={section === "pinned"} look={prefs.statusLook}
              flash={null} motion="pulse" rowKey={key} testID={`t3-sidebar-preview-${key}`} onToggle={nothing}
            />
          ) : null}
          {inside ? <PreviewInside members={members} prefs={prefs} now={now} ui={ui} /> : <SectionRows
            threads={listed} ui={ui} selectedKey={null} show={prefs} now={now} variant={heading ? "slim" : "card"} nested={heading !== null}
            flashes={stateMotion === "off" ? NO_FLASHES : flashes} motion={stateMotion === "off" ? "pulse" : stateMotion}
            openWork={listed.map(workKey)} replies={NO_REPLIES} marked={NONE} callbacks={CALLBACKS}
          />}
        </View>
      ),
    );

  return (
    <RoundedFont on={prefs.roundedFont}>
    <SmoothContext.Provider value={prefs.smoothStatus}>
    <TurnContext.Provider value={prefs.turningMarks}>
    <View style={{ padding: compact || maxHeight ? 8 : 16, gap: 8 }}>
      <View
        testID="t3-sidebar-preview"
        // A picture of the sidebar: nothing in it can be pressed or read out as a real chat.
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: "100%", maxWidth: 380, maxHeight, alignSelf: "center", padding: 6, overflow: "hidden",
          borderRadius: 12, borderWidth: 1, borderColor: ui.p.border, backgroundColor: ui.p.sidebar,
        }}
      >
        {list("pinned", sections.pinned)}
        {list("active", sections.active)}
        {sections.working.length > 0 ? (
          <>
            <SectionHeader ui={ui} label="Working" count={sections.working.length} open toggle={nothing} />
            {list("working", sections.working)}
          </>
        ) : null}
      </View>
        <Pressable
          accessibilityRole="button"
          testID="t3-sidebar-preview-play"
          onPress={play}
          style={({ pressed }) => ({
            alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, minHeight: compact ? 44 : 30, paddingHorizontal: 10,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Icon name="Play" size={13} color={hostTheme.colors.foregroundMuted} />
          <Text style={{ color: hostTheme.colors.foregroundMuted, fontSize: 13 }}>Show a chat finishing</Text>
        </Pressable>
    </View>
    </TurnContext.Provider>
    </SmoothContext.Provider>
    </RoundedFont>
  );
}
