import type { AgentRef, ProjectRef, TerminalRef, WorkspaceRef } from "@getpaseo/plugin/client";
import { openedGroup, optsOutOfGroup, parseGroup, workspaceGroup, type ThreadGroup } from "../shared/groups.ts";
import { orderValue, parseOrder, type OrderSection } from "../shared/order.ts";
import { autoSettleDays, type Preferences } from "../shared/preferences.ts";
import {
  AUTO_KEY,
  DAY_MS,
  attentionSignature,
  hasLegacySettled,
  isError,
  isEmptyState,
  isWaiting,
  isWorkingState,
  isBusy,
  laneOf,
  needsAttention,
  parseState,
  pendingInputKind,
  type InputKind,
  type Lane,
  type ThreadState,
  type AttentionSource,
} from "../shared/state.ts";
import { subagentWork, type RunningSubagent } from "../shared/subagents.ts";

const NO_PROJECT_KEY = "__no_project__";

export type RawAgent = AttentionSource & {
  id: string;
  provider: string;
  cwd: string;
  workspaceId?: string;
  model: string | null;
  createdAt: string;
  updatedAt: string;
  activeTurn?: { turnId: string; startedAt: string | null } | null;
  title: string | null;
  options?: Readonly<Record<string, unknown>> | null;
  features?: readonly { id?: string; value?: unknown }[] | null;
  effectiveThinkingOptionId?: string | null;
  labels?: Readonly<Record<string, string>>;
  metadata?: Readonly<Record<string, unknown>>;
  archivedAt?: string | null;
  internal?: boolean;
  background?: boolean;
};

type RawProject = {
  projectKey: string;
  projectName: string;
  workspaceName?: string | null;
  checkout?: {
    isGit?: boolean;
    currentBranch?: string | null;
    cwd?: string;
  } | null;
};

export type RawEntry = {
  agent: RawAgent;
  project: RawProject | null;
};

export type WorkspaceInfo = {
  id: string;
  /** Paseo's state of the whole workspace: running also while only a workflow or subagent runs. */
  status?: string | null;
  /** It has a terminal, where an agent can make it running too. */
  mayBeTerminal?: boolean;
  /** It was quiet at some time since the subagent feed opened, so the feed named all that run now. */
  subagentsKnown?: boolean;
  projectRef: ProjectRef | null;
  /** Whether the project has a picture of its own. Null when the host does not say. */
  projectPicture?: boolean | null;
  name: string | null;
  title: string | null;
  directory: string | null;
  branch: string | null;
  labels: readonly string[];
  diffStat: DiffStat | null;
  pullRequest: PullRequestInfo | null;
  isDirty: boolean | null;
  aheadBehind: { ahead: number; behind: number } | null;
};

type DiffStat = { additions: number; deletions: number };

export type PullRequestInfo = {
  number: number | null;
  url: string;
  title: string;
  state: string;
  isDraft: boolean;
  isMerged: boolean;
  checksStatus: string | null;
  reviewDecision: string | null;
  mergeable: string | null;
};

export type HostDirectory = {
  serverId: string;
  label: string;
  entries: readonly RawEntry[];
  workspaces: ReadonlyMap<string, WorkspaceInfo>;
  /** Null when the workspace list was unavailable or truncated: don't hide agents then. */
  activeWorkspaceIds: ReadonlySet<string> | null;
  /** The machine has more chats than were loaded. */
  partial?: boolean;
};

/** A terminal, file, browser or other tab open in a workspace beside its chats. */
export type OpenTab = {
  key: string;
  title: string;
  /** What it is, in a word. */
  kind: string;
  icon: string;
  terminal?: TerminalRef;
  /** Its place in this device's layout of the workspace. */
  tabId?: string;
};

export type Thread = {
  key: string;
  ref: AgentRef;
  workspaceRef: WorkspaceRef | null;
  serverId: string;
  hostLabel: string;
  agentId: string;
  agent: RawAgent;
  title: string;
  provider: string;
  model: string | null;
  state: ThreadState;
  legacy: boolean;
  group: ThreadGroup | null;
  /** The group comes from the chat that opened this one or from the workspace, not from a choice stored on it. */
  opened: boolean;
  /** The workspace it lists in, by ref key, when workspaces open under their first chat. */
  inside: string | null;
  /** Listed once per workspace, with its first chat: what else is open there. */
  openTabs: readonly OpenTab[];
  lane: Lane;
  working: boolean;
  waiting: boolean;
  /** Workflows and subagents running for this chat right now, also other chats it waits for. */
  subagents: number;
  /** Some may have started before the app listened: `subagents` is the least it can be. */
  moreSubagents: boolean;
  /** Those with a name, for the list under the chat. */
  subagentList: readonly RunningSubagent[];
  /** Commands and the like that it left running. */
  backgroundTasks: number;
  /** Claude may plan multi-agent workflows in this chat. */
  ultracode: boolean;
  error: boolean;
  pendingInput: InputKind | null;
  attention: boolean;
  finished: boolean;
  isSubagent: boolean;
  projectKey: string;
  projectName: string | null;
  projectRef: ProjectRef | null;
  /** Whether the project has a picture of its own. Null when the host does not say. */
  projectPicture?: boolean | null;
  workspaceName: string | null;
  directory: string;
  branch: string | null;
  labels: readonly string[];
  diffStat: DiffStat | null;
  pullRequest: PullRequestInfo | null;
  isDirty: boolean | null;
  aheadBehind: { ahead: number; behind: number } | null;
  createdAtMs: number;
  activityAt: number;
  startedAt: number | null;
  snoozeUntil: string | null;
  settledAt: string | null;
  pinnedAt: string | null;
  pendingPermissionTitles: readonly string[];
};

export type ProjectOption = {
  key: string;
  name: string;
  hostLabel: string | null;
};

export type Sections = {
  pinned: Thread[];
  active: Thread[];
  working: Thread[];
  snoozed: Thread[];
  settled: Thread[];
};

export type ThreadModel = {
  threads: Thread[];
  sections: Sections;
  projects: ProjectOption[];
  counts: {
    pinned: number;
    active: number;
    working: number;
    snoozed: number;
    settled: number;
    attention: number;
  };
};

function agentRef(hostId: string, id: string): AgentRef {
  return { kind: "agent", key: JSON.stringify([hostId, id]), hostId, id };
}

export function workspaceRef(hostId: string, id: string): WorkspaceRef {
  return { kind: "workspace", key: JSON.stringify([hostId, id]), hostId, id };
}

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : null;
}

function maxMs(...values: (number | null | undefined)[]): number {
  let result = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value > result) result = value;
  }
  return result;
}

function cleanTitle(title: string | null | undefined, fallback: string): string {
  const value = title?.trim();
  return value && value.toLowerCase() !== "new agent" ? value : fallback;
}

function parentLabel(agent: RawAgent): { parentAgentId: string; parentServerId: string | null } | null {
  const labels = agent.labels;
  if (!labels) return null;
  const parentAgentId = labels["paseo.parent-agent-id"]?.trim();
  if (!parentAgentId) return null;
  return { parentAgentId, parentServerId: labels["paseo.parent-server-id"]?.trim() || null };
}

/** What runs for a chat: workflows and subagents, with the agents it waits for, and background commands. */
export function runningWork(agent: RawAgent): Pick<Thread, "subagents" | "moreSubagents" | "subagentList" | "backgroundTasks"> {
  // `count` can include a scheduled heartbeat; `runningCount` never does, and Paseo's own `waitingOn` goes by it.
  const work = agent.backgroundWork?.runningCount ?? agent.backgroundWork?.count ?? 0;
  const awaited = Math.max(0, (agent.waitingOn ?? 0) - work);
  return {
    subagents: awaited + (agent.subagentWork?.count ?? 0),
    moreSubagents: agent.subagentWork?.more ?? false,
    subagentList: agent.subagentWork?.list ?? [],
    backgroundTasks: work,
  };
}

export type Activity = "input" | "approval" | "failed" | "working" | "done" | "attention" | "idle";

/** What the agent itself is doing, whatever section the chat is in. */
export function activityOf(thread: Thread): Activity {
  if (thread.pendingInput) return thread.pendingInput === "question" ? "input" : "approval";
  if (thread.error) return "failed";
  if (thread.working) return "working";
  if (thread.finished) return "done";
  return thread.agent.requiresAttention ? "attention" : "idle";
}

function isUltracode(agent: RawAgent): boolean {
  return (
    agent.options?.ultracode === true ||
    agent.effectiveThinkingOptionId === "ultracode" ||
    (Array.isArray(agent.features) &&
      agent.features.some((feature) => feature.id === "ultracode" && feature.value === true))
  );
}

function projectOf(host: HostDirectory, entry: RawEntry): {
  key: string;
  name: string | null;
  ref: ProjectRef | null;
  picture: boolean | null;
  workspaceName: string | null;
  directory: string;
  branch: string | null;
  labels: readonly string[];
  diffStat: DiffStat | null;
  pullRequest: PullRequestInfo | null;
  isDirty: boolean | null;
  aheadBehind: { ahead: number; behind: number } | null;
} {
  const project = entry.project;
  const workspaceId = entry.agent.workspaceId;
  const workspace = workspaceId ? host.workspaces.get(workspaceId) : undefined;
  const projectKey = project ? `${host.serverId}:${project.projectKey}` : NO_PROJECT_KEY;
  const projectName = project?.projectName?.trim() || null;
  const workspaceName =
    workspace?.title?.trim() ||
    project?.workspaceName?.trim() ||
    workspace?.name?.trim() ||
    null;
  const directory =
    workspace?.directory?.trim() ||
    project?.checkout?.cwd?.trim() ||
    entry.agent.cwd ||
    "";
  const rawBranch =
    workspace?.branch?.trim() ||
    (project?.checkout?.isGit === false ? null : project?.checkout?.currentBranch?.trim()) ||
    null;
  return {
    key: projectKey,
    name: projectName,
    ref: workspace?.projectRef ?? null,
    picture: workspace?.projectPicture ?? null,
    workspaceName,
    directory,
    branch: rawBranch,
    labels: workspace?.labels ?? [],
    diffStat: workspace?.diffStat ?? null,
    pullRequest: workspace?.pullRequest ?? null,
    isDirty: workspace?.isDirty ?? null,
    aheadBehind: workspace?.aheadBehind ?? null,
  };
}

/** What a section sorts by, highest first: a dragged place, else pin time, start of work or activity. */
export function sortValue(thread: Thread, section: OrderSection): number {
  const order = parseOrder(thread.agent.metadata);
  if (section === "working") {
    const sent = maxMs(parseMs(thread.agent.lastUserMessageAt), thread.createdAtMs);
    // A chat starts new turns by itself; only your own message gives up its dragged place.
    return orderValue(order, section, maxMs(thread.startedAt, sent), sent);
  }
  if (section === "active") return orderValue(order, section, thread.activityAt, thread.activityAt);
  const pinnedAt = parseMs(thread.pinnedAt);
  // Chats a pinned group brings along list after the pinned ones.
  if (pinnedAt === null) return thread.activityAt - 1e13;
  return orderValue(order, section, pinnedAt, pinnedAt);
}

const compareIn = (section: OrderSection) => (a: Thread, b: Thread) =>
  sortValue(b, section) - sortValue(a, section) ||
  b.activityAt - a.activityAt ||
  a.title.localeCompare(b.title);

/**
 * Chats another chat opened list as a group under it, as in T3 Code. A chat keeps a group it was
 * given itself, and one taken out stays out.
 */
function groupOpenedThreads(threads: Thread[], parents: ReadonlyMap<string, string>) {
  const byKey = new Map(threads.map((thread) => [thread.key, thread]));
  const rootOf = (thread: Thread): Thread => {
    const seen = new Set<string>();
    let current = thread;
    while (!seen.has(current.key)) {
      seen.add(current.key);
      const parent = byKey.get(parents.get(current.key) ?? "");
      if (!parent) break;
      current = parent;
    }
    return current;
  };
  const families = new Map<Thread, Thread[]>();
  for (const thread of threads) {
    const root = rootOf(thread);
    families.set(root, [...(families.get(root) ?? []), thread]);
  }
  for (const [root, family] of families) {
    if (family.length < 2) continue;
    const group = root.group ?? openedGroup(root.agentId, root.title);
    for (const thread of family) {
      if (thread.group || optsOutOfGroup(thread.agent.metadata)) continue;
      thread.group = group;
      thread.opened = true;
    }
  }
}

const NO_TABS: readonly OpenTab[] = [];
/** The first chat of a workspace leads the others. */
export const byAge = (a: Thread, b: Thread) => a.createdAtMs - b.createdAtMs || a.key.localeCompare(b.key);

const isParked = ({ lane }: Thread) => lane === "snoozed" || lane === "settled";

/**
 * Lists what is open in one workspace as a group: chats, terminals and other tabs. The first chat
 * names it, or brings the group it is in. Groups you made and chats you took out stay as they are.
 */
function groupWorkspaces(threads: Thread[], tabs: ReadonlyMap<string, readonly OpenTab[]>) {
  const places = new Map<string, Thread[]>();
  for (const thread of threads) {
    if (!thread.workspaceRef || optsOutOfGroup(thread.agent.metadata)) continue;
    const { key } = thread.workspaceRef;
    places.set(key, [...(places.get(key) ?? []), thread]);
  }
  for (const [key, members] of places) {
    members.sort(byAge);
    const first = members[0]!;
    // Tabs of a workspace that is set aside are set aside too.
    const holder = members.find((thread) => !isParked(thread));
    const open = holder ? (tabs.get(key) ?? NO_TABS) : NO_TABS;
    if (members.length + open.length < 2) continue;
    const group = first.group ?? workspaceGroup(first.workspaceRef!.id, first.title);
    if (!group) continue;
    for (const { group: other, opened } of [...members]) {
      // Chats that one of these opened elsewhere come along.
      if (other && opened && other.id !== group.id) {
        for (const thread of threads) if (thread.opened && thread.group?.id === other.id) thread.group = group;
      }
    }
    for (const thread of members) {
      if (thread.group) continue;
      thread.group = group;
      thread.opened = true;
    }
    if (holder) holder.openTabs = open;
  }
}

/**
 * Lists what is open in one workspace inside its first chat. Chats that one of them opened come along,
 * also from another workspace; chats in a group you made stay there.
 */
function nestWorkspaces(threads: Thread[], tabs: ReadonlyMap<string, readonly OpenTab[]>) {
  const roots = new Map(threads.map((thread) => [`opened-${thread.agentId}`, thread]));
  const places = new Map<string, Thread[]>();
  for (const thread of threads) {
    const root = thread.opened ? roots.get(thread.group!.id) : undefined;
    if ((thread.group && !root) || optsOutOfGroup(thread.agent.metadata)) continue;
    const key = (root ?? thread).workspaceRef?.key;
    if (key) places.set(key, [...(places.get(key) ?? []), thread]);
  }
  for (const [key, members] of places) {
    members.sort(byAge);
    const listed = members.filter((thread) => !isParked(thread));
    // Tabs of a workspace that is set aside are set aside too.
    const open = listed.length > 0 ? (tabs.get(key) ?? NO_TABS) : NO_TABS;
    if (members.length + open.length < 2) continue;
    for (const thread of members) Object.assign(thread, { group: null, opened: false, inside: key });
    if (listed[0]) listed[0].openTabs = open;
    // They stay together: in Working only while all of them work.
    if (listed.some(({ lane }) => lane !== "working")) for (const thread of listed) if (thread.lane === "working") thread.lane = "active";
  }
}

/** The chats of each workspace by its first chat in a section, where there is more than one. */
export function chatsInside(sections: Sections): ReadonlyMap<string, readonly Thread[]> {
  const found = new Map<string, readonly Thread[]>();
  for (const threads of Object.values(sections)) {
    const places = new Map<string, Thread[]>();
    for (const thread of threads) if (thread.inside) places.set(thread.inside, [...(places.get(thread.inside) ?? []), thread]);
    for (const members of places.values()) if (members.length > 1) found.set(members.sort(byAge)[0]!.key, members);
  }
  return found;
}

/** A group holds its chats together: one that starts working stays in it instead of moving to Working. */
function keepWorkInGroups(threads: Thread[]) {
  const listed = new Map<string, number>();
  for (const { group, lane, openTabs } of threads) {
    if (group && lane !== "snoozed" && lane !== "settled") listed.set(group.id, (listed.get(group.id) ?? 0) + 1 + openTabs.length);
  }
  for (const thread of threads) {
    // A chat alone in the group it was opened into lists without a heading.
    if (thread.lane === "working" && thread.group && (!thread.opened || listed.get(thread.group.id)! > 1)) thread.lane = "active";
  }
}

function compareSnoozed(a: Thread, b: Thread): number {
  const ua = a.snoozeUntil === null ? Number.POSITIVE_INFINITY : (parseMs(a.snoozeUntil) ?? Number.POSITIVE_INFINITY);
  const ub = b.snoozeUntil === null ? Number.POSITIVE_INFINITY : (parseMs(b.snoozeUntil) ?? Number.POSITIVE_INFINITY);
  return ua - ub || b.activityAt - a.activityAt;
}

function compareSettled(a: Thread, b: Thread): number {
  const sa = parseMs(a.settledAt) ?? 0;
  const sb = parseMs(b.settledAt) ?? 0;
  return sb - sa || b.activityAt - a.activityAt || a.title.localeCompare(b.title);
}

/** Project headings already sort the chats another way. */
export const listsWorkspaces = (show: Pick<Preferences, "threadGroups" | "workspaceGroups" | "workspaceChats" | "groupByProject">) =>
  !show.groupByProject && (show.workspaceChats || (show.threadGroups && show.workspaceGroups));

/** Waits for your answer or approval, or has failed. */
export const needsYou = ({ lane, pendingInput, error }: Thread) => lane !== "settled" && lane !== "snoozed" && (pendingInput !== null || error);

/** "2 chats · 1 terminal · 1 file · 1 workflow": what else is in the workspace of `top`. */
export function insideText(top: Thread, inside: readonly Thread[], show: Pick<Preferences, "showSubagents" | "showBackgroundTasks">): string {
  const kinds = new Map<string, number>();
  for (const { kind } of [top, ...inside].flatMap(({ openTabs }) => openTabs)) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  const work = shownWork(top, show);
  return [
    ...(inside.length > 0 ? [`${inside.length} ${inside.length === 1 ? "chat" : "chats"}`] : []),
    // "Files" and "Changes" are one tab each, with a plural name.
    ...[...kinds].map(([kind, count]) => (kind.endsWith("s") ? kind.toLowerCase() : `${count} ${kind.toLowerCase()}${count === 1 ? "" : "s"}`)),
    ...(work.subagents || work.tasks ? [workTitle(top, work)] : []),
  ].join(" · ");
}

/** "2 chats · 1 other tab" */
export function groupCount(members: readonly Thread[]): { count: number; text: string } {
  const tabs = members.reduce((total, { openTabs }) => total + openTabs.length, 0);
  const chats = `${members.length} ${members.length === 1 ? "chat" : "chats"}`;
  return { count: members.length + tabs, text: tabs ? `${chats} · ${tabs} other ${tabs === 1 ? "tab" : "tabs"}` : chats };
}

export function buildThreadModel(input: {
  hosts: readonly HostDirectory[];
  preferences: Preferences;
  now: number;
  /** `<serverId>/<agentId>` keys of provider-identified subagents (from the plugin snapshot). */
  subagentKeys?: ReadonlySet<string>;
  /** Running workflows and provider subagents by host, then by chat, from the live feed. */
  runningSubagents?: ReadonlyMap<string, ReadonlyMap<string, readonly RunningSubagent[]>>;
  /** What is open beside the chats, by workspace. */
  openTabs?: ReadonlyMap<string, readonly OpenTab[]>;
}): ThreadModel {
  const { hosts, preferences, now, subagentKeys, runningSubagents } = input;
  const threads: Thread[] = [];
  /** Child to parent, both as `<serverId>/<agentId>`. */
  const parents = new Map<string, string>();

  for (const host of hosts) {
    const agents = host.entries.flatMap(({ agent }) => (agent ? [agent] : []));
    const subagents = subagentWork(agents, host.workspaces, runningSubagents?.get(host.serverId) ?? new Map());
    for (const entry of host.entries) {
      if (!entry.agent || typeof entry.agent.id !== "string" || entry.agent.id.length === 0) continue;
      const work = subagents.get(entry.agent.id);
      const agent = work ? { ...entry.agent, subagentWork: work } : entry.agent;
      if (agent.background || agent.internal || agent.archivedAt) continue;
      if (
        agent.workspaceId &&
        host.activeWorkspaceIds &&
        !host.activeWorkspaceIds.has(agent.workspaceId)
      ) {
        continue;
      }

      const key = `${host.serverId}/${agent.id}`;
      const labelParent = parentLabel(agent);
      const providerParent = subagentKeys?.has(key) ?? false;
      // A chat opened by another chat lists in its group; a provider's own helpers stay hidden.
      const isSubagent = providerParent && labelParent === null;
      if (isSubagent && !preferences.showSubagents) continue;
      if (labelParent) {
        parents.set(key, `${labelParent.parentServerId ?? host.serverId}/${labelParent.parentAgentId}`);
      }

      const stored = parseState(agent.metadata);
      const legacy = hasLegacySettled(agent.metadata) && isEmptyState(stored);
      const state: ThreadState = legacy
        ? {
            v: 1,
            settled: {
              at: agent.updatedAt ?? agent.createdAt,
              sig: attentionSignature(agent),
            },
          }
        : stored;
      const natural = laneOf(agent, state, now);
      const lane = natural === "working" && !preferences.workingSection ? "active" : natural;
      const place = projectOf(host, entry);
      const createdAtMs = parseMs(agent.createdAt) ?? 0;
      const activityAt = maxMs(
        createdAtMs,
        parseMs(agent.lastUserMessageAt),
        parseMs(agent.attentionTimestamp),
      );
      const pendingInput = pendingInputKind(agent);
      const pending = Array.isArray(agent.pendingPermissions) ? agent.pendingPermissions : [];
      const pendingPermissionTitles = pending
        .map((request) => request.title?.trim() || request.name?.trim() || "")
        .filter(Boolean);

      threads.push({
        key,
        ref: agentRef(host.serverId, agent.id),
        workspaceRef: agent.workspaceId ? workspaceRef(host.serverId, agent.workspaceId) : null,
        serverId: host.serverId,
        hostLabel: host.label,
        agentId: agent.id,
        agent,
        title: cleanTitle(agent.title, `Untitled chat ${agent.id.slice(0, 5)}`),
        provider: agent.provider,
        model: agent.model,
        state,
        legacy,
        group: preferences.threadGroups ? parseGroup(agent.metadata) : null,
        opened: false,
        inside: null,
        openTabs: NO_TABS,
        lane,
        working: isWorkingState(agent),
        waiting: isWaiting(agent) && !isError(agent),
        ...runningWork(agent),
        ultracode: isUltracode(agent),
        error: isError(agent),
        pendingInput,
        attention: needsAttention(agent) && lane !== "snoozed" && lane !== "settled",
        finished: !!agent.requiresAttention && agent.attentionReason === "finished",
        isSubagent,
        projectKey: place.key,
        projectName: place.name,
        projectRef: place.ref,
        projectPicture: place.picture,
        workspaceName: place.workspaceName,
        directory: place.directory,
        branch: place.branch,
        labels: place.labels,
        diffStat: place.diffStat,
        pullRequest: place.pullRequest,
        isDirty: place.isDirty,
        aheadBehind: place.aheadBehind,
        createdAtMs,
        activityAt,
        startedAt: parseMs(agent.activeTurn?.startedAt),
        snoozeUntil: lane === "snoozed" ? (state.snoozed?.until ?? null) : null,
        settledAt: lane === "settled" ? (state.settled?.at ?? null) : null,
        pinnedAt: state.pinned?.at ?? null,
        pendingPermissionTitles,
      });
    }
  }

  if (preferences.threadGroups) groupOpenedThreads(threads, parents);
  if (listsWorkspaces(preferences)) (preferences.workspaceChats ? nestWorkspaces : groupWorkspaces)(threads, input.openTabs ?? new Map());
  if (!preferences.groupByProject) keepWorkInGroups(threads);

  // One pinned chat brings its whole group into Pinned.
  const pinnedGroups = new Set(
    threads.flatMap((thread) => (thread.lane === "pinned" && thread.group ? [thread.group.id] : [])),
  );
  const pinnedPlaces = new Set(threads.flatMap(({ lane, inside }) => (lane === "pinned" && inside ? [inside] : [])));
  const listsPinned = (thread: Thread) =>
    thread.lane === "pinned" ||
    (thread.lane === "active" && thread.group !== null && pinnedGroups.has(thread.group.id)) ||
    (thread.lane === "active" && thread.inside !== null && pinnedPlaces.has(thread.inside));
  const sections: Sections = {
    pinned: threads.filter(listsPinned).sort(compareIn("pinned")),
    active: threads
      .filter((thread) => thread.lane === "active" && !listsPinned(thread))
      .sort(compareIn("active")),
    working: threads.filter((thread) => thread.lane === "working").sort(compareIn("working")),
    snoozed: threads.filter((thread) => thread.lane === "snoozed").sort(compareSnoozed),
    settled: threads.filter((thread) => thread.lane === "settled").sort(compareSettled),
  };

  const projectMap = new Map<string, ProjectOption>();
  for (const thread of threads) {
    projectMap.set(thread.projectKey, {
      key: thread.projectKey,
      name: thread.projectName ?? (thread.projectKey === NO_PROJECT_KEY ? "No project" : "Project"),
      hostLabel: thread.projectKey === NO_PROJECT_KEY ? null : thread.hostLabel,
    });
  }
  const projects = [...projectMap.values()].sort(
    (left, right) => left.name.localeCompare(right.name) || (left.hostLabel ?? "").localeCompare(right.hostLabel ?? ""),
  );

  const attention = [...sections.pinned, ...sections.active].filter(
    (thread) => thread.attention,
  ).length;

  return {
    threads,
    sections,
    projects,
    counts: {
      pinned: sections.pinned.length,
      active: sections.active.length,
      working: sections.working.length,
      snoozed: sections.snoozed.length,
      settled: sections.settled.length,
      attention,
    },
  };
}

/** Deep equality for JSON-like data. Equal references end it early, which is the usual case. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  if (a instanceof Map || b instanceof Map) {
    return a instanceof Map && b instanceof Map && a.size === b.size && [...a].every(([key, item]) => b.has(key) && sameValue(item, b.get(key)));
  }
  if (a instanceof Set || b instanceof Set) {
    return a instanceof Set && b instanceof Set && a.size === b.size && [...a].every((item) => b.has(item));
  }
  const left = Object.entries(a);
  return left.length === Object.keys(b).length && left.every(([key, item]) => key in b && sameValue(item, (b as Record<string, unknown>)[key]));
}

/** `next`, with every host entry and workspace that did not change kept from `previous`. */
export function keepDirectory(previous: HostDirectory | undefined, next: HostDirectory): HostDirectory {
  if (!previous || previous.serverId !== next.serverId) return next;
  const before = new Map(previous.entries.map((entry) => [entry.agent.id, entry]));
  const entries = next.entries.map((entry) => {
    const old = before.get(entry.agent.id);
    return old && sameValue(old, entry) ? old : entry;
  });
  const workspaces = new Map(
    [...next.workspaces].map(([id, info]) => {
      const old = previous.workspaces.get(id);
      return [id, old && sameValue(old, info) ? old : info];
    }),
  );
  const kept = { ...next, entries, workspaces };
  return sameValue(previous, kept) ? previous : kept;
}

/** `next`, with unchanged chats and lists kept from `previous`, so their rows need no drawing. */
export function keepThreads(previous: ThreadModel | null, next: ThreadModel): ThreadModel {
  if (!previous) return next;
  const before = new Map(previous.threads.map((thread) => [thread.key, thread]));
  const kept = new Map<string, Thread>();
  for (const thread of next.threads) {
    const old = before.get(thread.key);
    kept.set(thread.key, old && sameValue(old, thread) ? old : thread);
  }
  const keep = (old: Thread[], list: Thread[]) => {
    const mapped = list.map((thread) => kept.get(thread.key)!);
    return old.length === mapped.length && mapped.every((thread, index) => thread === old[index]) ? old : mapped;
  };
  const sections = { ...next.sections };
  for (const key of Object.keys(sections) as (keyof Sections)[]) sections[key] = keep(previous.sections[key], sections[key]);
  const model = { ...next, threads: keep(previous.threads, next.threads), sections };
  return sameValue(previous, model) ? previous : model;
}

/** "3", or "3+" when more may run. */
export const subagentsLabel = (thread: Pick<Thread, "subagents" | "moreSubagents">) => `${thread.subagents}${thread.moreSubagents ? "+" : ""}`;
export const subagentsText = ({ subagents: count, moreSubagents }: Pick<Thread, "subagents" | "moreSubagents">) =>
  `${moreSubagents ? "At least " : ""}${count} ${count === 1 ? "subagent or workflow" : "subagents and workflows"} running`;
export const backgroundText = ({ backgroundTasks: count }: Thread) => `${count} background ${count === 1 ? "task" : "tasks"} running`;

export type BackgroundTask = { id: string; name: string; startedAt: string | null };

/** What Paseo's own Background work list shows: heartbeats are left out, as they do nothing between runs. */
export const backgroundTasks = (
  items: readonly { id: string; kind: string; description: string | null; command?: string; startedAt: string }[],
): BackgroundTask[] =>
  items
    .filter(({ kind }) => kind !== "heartbeat")
    .map(({ id, kind, description, command, startedAt }) => ({
      id, startedAt, name: description?.trim() || command?.trim() || (kind === "monitor" ? "Monitor" : "Background command"),
    }));

/** What the line under a chat lists, by the settings. A settled or snoozed chat has none. */
export function shownWork(thread: Thread, show: Pick<Preferences, "showSubagents" | "showBackgroundTasks">): { subagents: boolean; tasks: boolean } {
  const listed = thread.lane !== "settled" && thread.lane !== "snoozed";
  return {
    subagents: listed && show.showSubagents && thread.subagents > 0,
    tasks: listed && show.showBackgroundTasks && thread.backgroundTasks > 0,
  };
}

/** "2 workflows · 1 background task" */
export function workTitle(thread: Thread, work: { subagents: boolean; tasks: boolean }, listedTasks: number | null = null): string {
  const { subagents, moreSubagents, subagentList: list } = thread;
  // The open list knows better than the count: it leaves heartbeats out.
  const tasks = listedTasks ?? thread.backgroundTasks;
  const parts: string[] = [];
  if (work.subagents) {
    const one = subagents === 1 && !moreSubagents;
    const workflows = list.filter(({ kind }) => kind === "Workflow").length;
    const named = list.length === subagents;
    const what = named && workflows === subagents ? ["workflow", "workflows"] : named && workflows === 0 ? ["subagent", "subagents"] : ["subagent or workflow", "subagents and workflows"];
    parts.push(`${subagentsLabel(thread)} ${what[one ? 0 : 1]}`);
  }
  if (work.tasks) parts.push(`${tasks} background ${tasks === 1 ? "task" : "tasks"}`);
  return parts.join(" · ");
}

/** All subagents of a group's chats together. */
export function groupWork(members: readonly Thread[]): Pick<Thread, "subagents" | "moreSubagents"> {
  return {
    subagents: members.reduce((total, thread) => total + thread.subagents, 0),
    moreSubagents: members.some((thread) => thread.moreSubagents),
  };
}

/** Why an Active chat may settle by itself now, as the mark stored with it. Null leaves it. */
export function autoSettleReason(thread: Thread, prefs: Preferences, now: number): string | null {
  if (thread.lane !== "active" || thread.attention || thread.pendingInput || thread.error || isBusy(thread.agent)) return null;
  const pr = thread.pullRequest;
  const closed = pr !== null && (pr.isMerged || /^(merged|closed)$/i.test(pr.state));
  const days = autoSettleDays(prefs.autoSettle);
  const idle =
    days !== null && thread.activityAt > 0 && now - thread.activityAt >= days * DAY_MS && !(prefs.keepWithPullRequest && pr && !closed);
  const reasons = [closed && prefs.settleOnMerge ? `pr:${pr.url}` : null, idle ? `idle:${thread.activityAt}` : null];
  const last = thread.agent.metadata?.[AUTO_KEY];
  // Settled for this before and brought back by you: it stays.
  if (reasons.includes(typeof last === "string" ? last : "")) return null;
  return reasons.find((reason) => reason !== null) ?? null;
}

export function providerId(provider: string): string {
  const base = provider.split("/")[0]?.trim().toLowerCase() ?? "";
  if (base === "claude" || base === "claude-code") return "claude";
  return base || provider;
}

export function matchesSearch(thread: Thread, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    thread.title,
    thread.hostLabel,
    thread.provider,
    thread.model ?? "",
    thread.projectName ?? "",
    thread.projectKey === NO_PROJECT_KEY ? "no project" : "",
    thread.workspaceName ?? "",
    thread.branch ?? "",
    thread.directory,
    thread.agentId,
    thread.group?.name ?? "",
    ...thread.openTabs.map(({ title }) => title),
    ...thread.labels,
  ]
    .join("\n")
    .toLowerCase();
  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => haystack.includes(part));
}

export function filterSections(sections: Sections, query: string, projectKey: string | null): Sections {
  const keep = (thread: Thread) =>
    (!projectKey || thread.projectKey === projectKey) && matchesSearch(thread, query);
  const filter = (items: Thread[]) => items.filter(keep);
  return {
    pinned: filter(sections.pinned),
    active: filter(sections.active),
    working: filter(sections.working),
    snoozed: filter(sections.snoozed),
    settled: filter(sections.settled),
  };
}

export function filterProjects(projects: readonly ProjectOption[], query: string): ProjectOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...projects];
  return projects.filter(
    (project) =>
      project.name.toLowerCase().includes(needle) ||
      (project.hostLabel ?? "").toLowerCase().includes(needle),
  );
}
