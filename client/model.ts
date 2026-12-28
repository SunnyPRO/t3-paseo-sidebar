import type { AgentRef, ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import type { Preferences } from "../shared/preferences";
import {
  attentionSignature,
  hasLegacySettled,
  isError,
  isEmptyState,
  isWaiting,
  isWorkingState,
  laneOf,
  needsAttention,
  parseState,
  pendingInputKind,
  type InputKind,
  type Lane,
  type ThreadState,
  type AttentionSource,
} from "../shared/state.ts";

export const NO_PROJECT_KEY = "__no_project__";

export type RawPermission = { id?: string; kind?: string; title?: string; name?: string };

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
  labels?: Readonly<Record<string, string>>;
  metadata?: Readonly<Record<string, unknown>>;
  archivedAt?: string | null;
  internal?: boolean;
  background?: boolean;
};

export type RawProject = {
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
  projectRef: ProjectRef | null;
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

export type DiffStat = { additions: number; deletions: number };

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
  lane: Lane;
  working: boolean;
  waiting: boolean;
  error: boolean;
  pendingInput: InputKind | null;
  attention: boolean;
  finished: boolean;
  isSubagent: boolean;
  projectKey: string;
  projectName: string | null;
  projectRef: ProjectRef | null;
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

export function agentRef(hostId: string, id: string): AgentRef {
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

function projectOf(host: HostDirectory, entry: RawEntry): {
  key: string;
  name: string | null;
  ref: ProjectRef | null;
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

function compareActive(a: Thread, b: Thread): number {
  return b.activityAt - a.activityAt || a.title.localeCompare(b.title);
}

function comparePinned(a: Thread, b: Thread): number {
  const pa = parseMs(a.pinnedAt) ?? 0;
  const pb = parseMs(b.pinnedAt) ?? 0;
  return pb - pa || b.activityAt - a.activityAt || a.title.localeCompare(b.title);
}

function compareWorking(a: Thread, b: Thread): number {
  const sendOf = (thread: Thread) =>
    maxMs(thread.startedAt, parseMs(thread.agent.lastUserMessageAt), thread.createdAtMs);
  return sendOf(b) - sendOf(a) || a.title.localeCompare(b.title);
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

export function buildThreadModel(input: {
  hosts: readonly HostDirectory[];
  preferences: Preferences;
  now: number;
  /** `<serverId>/<agentId>` keys of provider-identified subagents (from the plugin snapshot). */
  subagentKeys?: ReadonlySet<string>;
}): ThreadModel {
  const { hosts, preferences, now, subagentKeys } = input;
  const threads: Thread[] = [];

  for (const host of hosts) {
    for (const entry of host.entries) {
      const agent = entry.agent;
      if (!agent || typeof agent.id !== "string" || agent.id.length === 0) continue;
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
      const isSubagent = providerParent || labelParent !== null;
      if (isSubagent && !preferences.showSubagents) continue;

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
      const lane = laneOf(agent, state, now);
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
        lane,
        working: isWorkingState(agent),
        waiting: isWaiting(agent) && !isError(agent),
        error: isError(agent),
        pendingInput,
        attention: needsAttention(agent) && lane !== "snoozed" && lane !== "settled",
        finished: !!agent.requiresAttention && agent.attentionReason === "finished",
        isSubagent,
        projectKey: place.key,
        projectName: place.name,
        projectRef: place.ref,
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

  const sections: Sections = {
    pinned: threads.filter((thread) => thread.lane === "pinned").sort(comparePinned),
    active: threads.filter((thread) => thread.lane === "active").sort(compareActive),
    working: threads.filter((thread) => thread.lane === "working").sort(compareWorking),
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
