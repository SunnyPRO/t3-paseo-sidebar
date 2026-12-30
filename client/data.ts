import { applyChanges, type HostChange } from "./live";
import { useOpenTabs } from "./open-tabs";
import { Platform } from "react-native";
import { GROUP_KEY, NO_GROUP, optsOutOfGroup, type ThreadGroup } from "../shared/groups";
import { ORDER_KEY, type OrderSection } from "../shared/order";
import {
  getPaseoClient,
  useAgents,
  useHosts,
  usePaseo,
  useSettings,
} from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { focusManager, useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_PREFERENCES,
  preferences as preferencesDefinition,
  type Preferences,
} from "../shared/preferences";
import {
  AUTO_KEY,
  LEGACY_SETTLED_KEY,
  STATE_KEY,
  canPin,
  canSettle,
  canSnooze,
  formatWakeLong,
  makeSettledRecord,
  pinnedState,
  settledState,
  snoozedState,
  statePatch,
  unpinnedState,
  turnSinceSettled,
  unsettledState,
  wokeState,
  type ThreadState,
} from "../shared/state";
import { applySubagentUpdate, mayRunSubagents, runningSubagents, type RunningSubagent, type SubagentIndex, type SubagentUpdate } from "../shared/subagents";
import {
  autoSettleReason,
  buildThreadModel,
  keepDirectory,
  keepThreads,
  sameValue,
  type HostDirectory,
  type RawEntry,
  type Thread,
  type ThreadModel,
  type WorkspaceInfo,
} from "./model";

const PAGE_LIMIT = 200;
const MAX_PAGES = 10;
const REFRESH_DEBOUNCE_MS = 750;
/** The live changes keep the list right; this only catches one that got lost. */
const BACKSTOP_REFETCH_MS = 120_000;
const APPLY_DEBOUNCE_MS = 300;
const REALTIME_CLOCK_MS = 30_000;
const SUBAGENT_DEBOUNCE_MS = 250;

type PaseoClient = ReturnType<typeof getPaseoClient>;
type AgentEntry = Awaited<ReturnType<PaseoClient["agents"]["list"]>>["entries"][number];
type WorkspaceEntry = Awaited<ReturnType<PaseoClient["workspaces"]["list"]>>["entries"][number];

type DirectoryData = {
  hosts: readonly HostDirectory[];
  failedHosts: readonly string[];
};

type HostScope = { serverId: string; label: string };

async function loadAgents(api: PaseoClient): Promise<{ entries: AgentEntry[]; truncated: boolean }> {
  const entries: AgentEntry[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await api.agents.list({
      includeBackground: true,
      sort: [{ key: "created_at", direction: "desc" }],
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    entries.push(...result.entries);
    if (!result.pageInfo.hasMore) return { entries, truncated: false };
    const next = result.pageInfo.nextCursor ?? undefined;
    if (!next || seen.has(next)) return { entries, truncated: true };
    seen.add(next);
    cursor = next;
  }
  return { entries, truncated: true };
}

async function loadWorkspaces(api: PaseoClient): Promise<{ entries: WorkspaceEntry[]; truncated: boolean }> {
  const entries: WorkspaceEntry[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await api.workspaces.list({
      includeBackground: true,
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    entries.push(...result.entries);
    if (!result.pageInfo.hasMore) return { entries, truncated: false };
    const next = result.pageInfo.nextCursor ?? undefined;
    if (!next || seen.has(next)) return { entries, truncated: true };
    seen.add(next);
    cursor = next;
  }
  return { entries, truncated: true };
}

function asAgentRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Which projects have a picture, by project id. Paseo writes "automatic:none" for one without. */
async function loadPictures(api: PaseoClient): Promise<ReadonlyMap<string, boolean>> {
  const { projects } = await api.projects.list();
  return new Map(
    projects.flatMap(({ projectId, projectIconRevision: revision }) =>
      revision ? [[projectId, !/^\w+:none\b/.test(revision)] as const] : [],
    ),
  );
}

function workspaceInfoOf(entry: WorkspaceEntry, hostId: string, pictures: ReadonlyMap<string, boolean> | null): WorkspaceInfo | null {
  const raw = asAgentRecord(entry);
  const id = typeof raw.id === "string" ? raw.id : null;
  if (!id) return null;
  const projectId = optionalString(raw.projectId);
  const projectRef: WorkspaceInfo["projectRef"] = projectId
    ? { kind: "project", key: JSON.stringify([hostId, projectId]), hostId, id: projectId }
    : null;
  const title = typeof raw.title === "string" ? raw.title : null;
  const name = typeof raw.name === "string" ? raw.name : null;
  const directory =
    typeof raw.workspaceDirectory === "string"
      ? raw.workspaceDirectory
      : typeof raw.directory === "string"
        ? raw.directory
        : null;
  const gitRuntime = asAgentRecord(raw.gitRuntime);
  const githubRuntime = asAgentRecord(raw.githubRuntime);
  const branch =
    optionalString(raw.branch) ?? optionalString(gitRuntime.currentBranch) ?? null;
  const labels = Array.isArray(raw.labels)
    ? raw.labels.filter((value): value is string => typeof value === "string")
    : [];
  const diffRaw = asAgentRecord(raw.diffStat);
  const additions = optionalNumber(diffRaw.additions);
  const deletions = optionalNumber(diffRaw.deletions);
  const diffStat =
    additions !== null && deletions !== null
      ? { additions, deletions }
      : additions !== null
        ? { additions, deletions: 0 }
        : deletions !== null
          ? { additions: 0, deletions }
          : null;
  const aheadBehindRaw = asAgentRecord(gitRuntime.aheadBehind);
  const ahead = optionalNumber(aheadBehindRaw.ahead);
  const behind = optionalNumber(aheadBehindRaw.behind);
  const aheadBehind = ahead !== null && behind !== null ? { ahead, behind } : null;
  const prRaw = asAgentRecord(githubRuntime.pullRequest);
  const prUrl = optionalString(prRaw.url);
  const prTitle = optionalString(prRaw.title);
  const pullRequest: WorkspaceInfo["pullRequest"] =
    prUrl && prTitle
      ? {
          number: optionalNumber(prRaw.number),
          url: prUrl,
          title: prTitle,
          state: optionalString(prRaw.state) ?? "open",
          isDraft: prRaw.isDraft === true,
          isMerged: prRaw.isMerged === true,
          checksStatus: optionalString(prRaw.checksStatus),
          reviewDecision: optionalString(prRaw.reviewDecision),
          mergeable: optionalString(prRaw.mergeable),
        }
      : null;
  const isDirty = typeof gitRuntime.isDirty === "boolean" ? gitRuntime.isDirty : null;
  return {
    id,
    status: optionalString(raw.status),
    projectRef,
    projectPicture: projectId ? (pictures?.get(projectId) ?? null) : null,
    name,
    title,
    directory,
    branch,
    labels,
    diffStat,
    pullRequest,
    isDirty,
    aheadBehind,
  };
}

function isArchivedWorkspace(entry: WorkspaceEntry): boolean {
  const raw = asAgentRecord(entry);
  return raw.archivingAt != null;
}

function toRawEntry(entry: AgentEntry): RawEntry {
  return entry as unknown as RawEntry;
}

/**
 * A workspace that runs while none of its chats does: an agent in a terminal can be why. Paseo tells
 * plugins which terminals exist but not what they do, so with one open the reason stays unknown.
 */
async function findTerminals(api: PaseoClient, { entries, workspaces }: Pick<HostDirectory, "entries" | "workspaces">): Promise<ReadonlySet<string>> {
  const busy = new Set(entries.flatMap(({ agent }) => (agent.status === "running" && !agent.background ? [agent.workspaceId] : [])));
  const found = await Promise.all(
    [...workspaces.values()]
      .filter((info) => info.status === "running" && !busy.has(info.id))
      .map(async ({ id }) => {
        const list = await api.terminals.list({ workspaceId: id }).catch(() => null);
        return !list || list.entries.length > 0 ? [id] : [];
      }),
  );
  return new Set(found.flat());
}

/** Workspaces per host that were quiet since the subagent feed opened: the feed names all that starts after. */
const quietSince = new Map<string, Set<string>>();
function markWorkspaces(directory: HostDirectory, terminals: ReadonlySet<string>): HostDirectory {
  const quiet = quietSince.get(directory.serverId);
  const workspaces = new Map(
    [...directory.workspaces].map(([id, { mayBeTerminal: _terminal, subagentsKnown: _known, ...info }]) => {
      if (!mayRunSubagents(info.status)) quiet?.add(id);
      return [id, { ...info, ...(terminals.has(id) ? { mayBeTerminal: true } : null), ...(quiet?.has(id) ? { subagentsKnown: true } : null) }] as const;
    }),
  );
  return { ...directory, workspaces };
}

async function loadHost(host: HostScope): Promise<HostDirectory> {
  const api = getPaseoClient(host.serverId);
  const [agents, workspaces, pictures] = await Promise.all([
    loadAgents(api),
    loadWorkspaces(api).catch(() => null),
    // Only phone apps need it: in a browser a style rule sees whether Paseo drew a picture.
    Platform.OS === "web" ? null : loadPictures(api).catch(() => null),
  ]);
  const workspaceMap = new Map<string, WorkspaceInfo>();
  let activeWorkspaceIds: Set<string> | null = null;
  if (workspaces && !workspaces.truncated) {
    activeWorkspaceIds = new Set<string>();
    for (const entry of workspaces.entries) {
      if (isArchivedWorkspace(entry)) continue;
      const info = workspaceInfoOf(entry, host.serverId, pictures);
      if (!info) continue;
      workspaceMap.set(info.id, info);
      activeWorkspaceIds.add(info.id);
    }
  } else if (workspaces) {
    for (const entry of workspaces.entries) {
      const info = workspaceInfoOf(entry, host.serverId, pictures);
      if (info) workspaceMap.set(info.id, info);
    }
  }
  const directory = {
    serverId: host.serverId,
    label: host.label,
    entries: agents.entries.map(toRawEntry),
    workspaces: workspaceMap,
    activeWorkspaceIds,
    ...(agents.truncated ? { partial: true } : {}),
  };
  return markWorkspaces(directory, await findTerminals(api, directory));
}

// ---------------------------------------------------------------------------
// Live observations: one shared subscription per host and query client
// ---------------------------------------------------------------------------

type SharedEntry = { holders: number; stop: () => void };
const sharedObservations = new WeakMap<QueryClient, Map<string, SharedEntry>>();

function retainShared(queryClient: QueryClient, key: string, start: () => () => void): () => void {
  let entries = sharedObservations.get(queryClient);
  if (!entries) {
    entries = new Map();
    sharedObservations.set(queryClient, entries);
  }
  let entry = entries.get(key);
  if (!entry) {
    entry = { holders: 0, stop: start() };
    entries.set(key, entry);
  }
  const held = entry;
  held.holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.holders -= 1;
    if (held.holders > 0) return;
    entries.delete(key);
    held.stop();
  };
}

function agentChange(payload: Record<string, unknown>): HostChange | null {
  if (payload.kind === "remove" && typeof payload.agentId === "string") return { kind: "agent-gone", id: payload.agentId };
  const agent = payload.kind === "upsert" ? asAgentRecord(payload.agent) : {};
  if (typeof agent.id !== "string") return null;
  return { kind: "agent", agent: agent as RawEntry["agent"], project: payload.project as RawEntry["project"] | undefined };
}

function workspaceChange(payload: Record<string, unknown>, serverId: string): HostChange | null {
  if (payload.kind === "remove" && typeof payload.id === "string") return { kind: "workspace-gone", id: payload.id };
  const entry = payload.workspace as WorkspaceEntry;
  const info = payload.kind === "upsert" ? workspaceInfoOf(entry, serverId, null) : null;
  return info && { kind: "workspace", info, archiving: isArchivedWorkspace(entry) };
}

function observeHost(api: PaseoClient, serverId: string, changed: (change: HostChange) => void, invalidate: () => void): () => void {
  const lifetime = new AbortController();
  let stopped = false;
  const subscriptions = new Set<{
    unsubscribe: () => void;
    release: () => Promise<void>;
  }>();

  const read = (message: unknown, changeOf: (payload: Record<string, unknown>) => HostChange | null) => {
    const change = changeOf(asAgentRecord(asAgentRecord(message).payload));
    if (change) changed(change);
    else invalidate();
  };

  const attachAgents = async () => {
    const { subscription } = await api.agents.list({
      subscribe: {},
      includeBackground: true,
      signal: lifetime.signal,
    });
    if (stopped) {
      await subscription.release().catch((error: unknown) => {
        console.error("[t3-sidebar] agent observation cleanup failed", error);
      });
      return;
    }
    subscriptions.add({
      unsubscribe: subscription.subscribe({ snapshot: invalidate, update: (message) => read(message, agentChange) }),
      release: subscription.release,
    });
  };

  const attachWorkspaces = async () => {
    const { subscription } = await api.workspaces.list({
      subscribe: {},
      includeBackground: true,
    });
    if (stopped) {
      await subscription.release().catch((error: unknown) => {
        console.error("[t3-sidebar] workspace observation cleanup failed", error);
      });
      return;
    }
    subscriptions.add({
      unsubscribe: subscription.subscribe({ snapshot: invalidate, update: (message) => read(message, (payload) => workspaceChange(payload, serverId)) }),
      release: subscription.release,
    });
  };

  const report = (kind: string) => (error: unknown) => {
    if (!stopped) console.error(`[t3-sidebar] ${kind} observation failed`, error);
  };
  void attachAgents().catch(report("agent"));
  void attachWorkspaces().catch(report("workspace"));
  const offProjects = api.projects.subscribe(invalidate);

  return () => {
    stopped = true;
    offProjects();
    for (const subscription of subscriptions) {
      subscription.unsubscribe();
      void subscription.release().catch((error: unknown) => {
        console.error("[t3-sidebar] observation cleanup failed", error);
      });
    }
    subscriptions.clear();
    lifetime.abort();
  };
}

// Running workflows and subagents by host, then by chat. Shared by the launcher badge and the sidebar.
const subagents = { running: new Map() as ReadonlyMap<string, ReadonlyMap<string, readonly RunningSubagent[]>>, listeners: new Set<() => void>() };
const subscribeSubagents = (listener: () => void) => {
  subagents.listeners.add(listener);
  return () => void subagents.listeners.delete(listener);
};
function setSubagents(serverId: string, running: ReadonlyMap<string, readonly RunningSubagent[]>): boolean {
  if (sameValue(subagents.running.get(serverId) ?? new Map(), running)) return false;
  subagents.running = new Map(subagents.running).set(serverId, running);
  for (const listener of [...subagents.listeners]) listener();
  return true;
}

/** Follows the workflows and subagents of one host. The feed only tells changes, not what already runs. */
function observeSubagents(api: PaseoClient, serverId: string, invalidate: () => void): () => void {
  let index: SubagentIndex = new Map();
  let opened = false;
  // They often start together: one new count for all of them.
  const publish = createDebouncedInvalidator(() => {
    if (setSubagents(serverId, runningSubagents(index))) invalidate();
  }, SUBAGENT_DEBOUNCE_MS);
  const apply = (next: SubagentIndex) => {
    if (next === index) return;
    index = next;
    publish.invalidate();
  };
  const feed = api.observeEvents(["agent.provider_subagents.update"]);
  const unsubscribe = feed.subscribe({
    snapshot() {
      // Connected again: what ended in between was not told.
      if (opened) apply(new Map());
      opened = true;
      quietSince.set(serverId, new Set());
      invalidate();
    },
    update(message) {
      if (message.type !== "agent.provider_subagents.update") return;
      apply(applySubagentUpdate(index, message.payload as SubagentUpdate, Date.now()));
    },
    error: (error: unknown) => console.error("[t3-sidebar] subagent observation failed", error),
  });
  return () => {
    publish.cancel();
    unsubscribe();
    quietSince.delete(serverId);
    setSubagents(serverId, new Map());
    void feed.release().catch((error: unknown) => console.error("[t3-sidebar] subagent observation cleanup failed", error));
  };
}

function createDebouncedInvalidator(invalidate: () => void, delayMs: number) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return {
    invalidate() {
      if (timeout) return;
      timeout = setTimeout(() => {
        timeout = undefined;
        invalidate();
      }, delayMs);
    },
    cancel() {
      if (timeout) clearTimeout(timeout);
      timeout = undefined;
    },
  };
}

function useOnlineHosts(): HostScope[] {
  const hosts = useHosts();
  return useMemo(
    () =>
      hosts
        .filter((host) => host.status === "online")
        .map((host) => ({ serverId: host.serverId, label: host.label }))
        .sort((left, right) => left.serverId.localeCompare(right.serverId)),
    [hosts],
  );
}

const DIRECTORY_KEY = ["t3-sidebar", "directory"] as const;
const directoryKey = (serverId: string) => [...DIRECTORY_KEY, serverId] as const;

/** Keeps the first of equal values, so what depends on it is not computed again. */
export function useKept<T>(value: T): T {
  const kept = useRef(value);
  if (!sameValue(kept.current, value)) kept.current = value;
  return kept.current;
}

// The launcher badge and the sidebar show the same chats at the same time: one clock and one model.
const clock = { now: Date.now(), listeners: new Set<() => void>() };
const subscribeClock = (listener: () => void) => {
  clock.listeners.add(listener);
  return () => void clock.listeners.delete(listener);
};
/** Moves the clock on, once for everyone who waited since `seen`. */
function tick(seen: number) {
  if (clock.now !== seen) return;
  clock.now = Date.now();
  for (const listener of [...clock.listeners]) listener();
}

type ModelInput = Parameters<typeof buildThreadModel>[0];
let latest: { input: ModelInput; model: ThreadModel } | null = null;
function sharedModel(input: ModelInput): ThreadModel {
  if (latest && sameValue(latest.input, input)) return latest.model;
  const model = keepThreads(latest?.model ?? null, buildThreadModel(input));
  latest = { input, model };
  return model;
}

type SidebarModel = {
  data: DirectoryData | undefined;
  model: ThreadModel | null;
  prefs: Preferences;
  now: number;
  loading: boolean;
  /** Every chat of every machine is in the model, so one that is missing is gone. */
  complete: boolean;
  error: string | null;
  refetch: () => void;
};

export function useSidebarModel(): SidebarModel {
  const machines = useHosts();
  const onlineHosts = useKept(useOnlineHosts());
  const queryClient = useQueryClient();

  useEffect(() => {
    const releases = onlineHosts.map(({ serverId }) => {
      let api: PaseoClient;
      try {
        api = getPaseoClient(serverId);
      } catch {
        return () => {};
      }
      return retainShared(queryClient, serverId, () => {
        const queryKey = directoryKey(serverId);
        const loading = () => queryClient.isFetching({ queryKey }) > 0;
        let missed = false;
        const reload = createDebouncedInvalidator(() => {
          if (!focusManager.isFocused()) return void (missed = true);
          // A load that already runs may have read the host before this change.
          if (loading()) return reload.invalidate();
          changes = [];
          void queryClient.invalidateQueries({ queryKey });
        }, REFRESH_DEBOUNCE_MS);
        // A change brings the whole chat along, so it goes straight into the list.
        let changes: HostChange[] = [];
        let applying = false;
        const apply = createDebouncedInvalidator(async () => {
          if (!focusManager.isFocused()) {
            changes = [];
            missed = true;
            return;
          }
          if (applying) return apply.invalidate();
          const batch = changes;
          changes = [];
          const base = queryClient.getQueryData<HostDirectory>(queryKey);
          const next = base && !loading() ? applyChanges(base, batch) : null;
          if (!next) return reload.invalidate();
          applying = true;
          const terminals = await findTerminals(api, next).catch(() => null);
          applying = false;
          if (stopped) return;
          if (!terminals || loading()) return reload.invalidate();
          // From the list as it is now: you may have moved a chat meanwhile.
          queryClient.setQueryData<HostDirectory>(queryKey, (now) => {
            const applied = now && applyChanges(now, batch);
            return applied ? markWorkspaces(applied, terminals) : now;
          });
        }, APPLY_DEBOUNCE_MS);
        let stopped = false;
        const stop = observeHost(api, serverId, (change) => {
          changes.push(change);
          apply.invalidate();
        }, reload.invalidate);
        const stopSubagents = observeSubagents(api, serverId, apply.invalidate);
        const backstop = setInterval(() => reload.invalidate(), BACKSTOP_REFETCH_MS);
        const stopFocus = focusManager.subscribe((focused) => {
          if (!focused || !missed) return;
          missed = false;
          reload.invalidate();
        });
        return () => {
          stopped = true;
          clearInterval(backstop);
          stopFocus();
          reload.cancel();
          apply.cancel();
          stopSubagents();
          stop();
        };
      });
    });
    return () => {
      for (const release of releases) release();
    };
  }, [onlineHosts, queryClient]);

  // One query per host: a change on one machine does not load the others again.
  const results = useQueries({
    queries: onlineHosts.map((host) => ({
      queryKey: directoryKey(host.serverId),
      staleTime: 20_000,
      gcTime: 5 * 60_000,
      retry: false,
      queryFn: () => loadHost(host),
      structuralSharing: (previous: unknown, next: unknown) =>
        keepDirectory(previous as HostDirectory | undefined, next as HostDirectory),
    })),
  });
  const loading = results.some((result) => result.isPending);
  const hosts = useKept(results.flatMap((result) => (result.data ? [result.data] : [])));
  const failedHosts = useKept(onlineHosts.filter((_, index) => results[index]?.isError).map((host) => host.label));
  const failure = results.find((result) => result.error)?.error;
  const data = useMemo<DirectoryData | undefined>(
    () => (hosts.length > 0 || !loading ? { hosts, failedHosts } : undefined),
    [failedHosts, hosts, loading],
  );

  const prefsState = useSettings(preferencesDefinition);
  const prefs = useKept<Preferences>(prefsState.status === "ready" ? prefsState.values : DEFAULT_PREFERENCES);

  // Plugin snapshot gives the first-class parent links (including for agents whose
  // raw provider metadata has no parent field on older hosts).
  const subagentRefs = useAgents({ where: (agent) => agent.parentAgentId !== null });
  const subagentKeys = useMemo(
    () => new Set(subagentRefs.map((ref) => `${ref.hostId}/${ref.id}`)),
    [subagentRefs],
  );

  const openTabs = useOpenTabs();
  const now = useSyncExternalStore(subscribeClock, () => clock.now, () => clock.now);
  const runningNow = useSyncExternalStore(subscribeSubagents, () => subagents.running, () => subagents.running);
  const model = useMemo(
    () => (data ? sharedModel({ hosts: data.hosts, preferences: prefs, now, subagentKeys, runningSubagents: runningNow, openTabs }) : null),
    [data, prefs, now, subagentKeys, runningNow, openTabs],
  );

  // Schedule the next clock change exactly when the nearest snooze wakes, otherwise
  // refresh relative ages and attention states periodically. Individual Working rows
  // animate their own one-second elapsed timer.
  const nextWake = useMemo(() => {
    let earliest: number | null = null;
    for (const thread of model?.sections.snoozed ?? []) {
      if (thread.snoozeUntil === null) continue;
      const at = Date.parse(thread.snoozeUntil);
      if (!Number.isFinite(at) || at <= now) continue;
      if (earliest === null || at < earliest) earliest = at;
    }
    return earliest;
  }, [model, now]);

  useEffect(() => {
    const untilWake = nextWake === null ? REALTIME_CLOCK_MS : Math.max(0, nextWake - Date.now()) + 60;
    const timer = setTimeout(() => tick(now), Math.min(REALTIME_CLOCK_MS, untilWake));
    return () => clearTimeout(timer);
  }, [now, nextWake]);

  const refetch = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: DIRECTORY_KEY }),
    [queryClient],
  );

  return {
    data,
    model,
    prefs,
    now,
    loading,
    complete: hosts.length === machines.length && failedHosts.length === 0 && !hosts.some((host) => host.partial),
    error: failure && hosts.length === 0 ? (failure instanceof Error ? failure.message : String(failure)) : null,
    refetch,
  };
}

// ---------------------------------------------------------------------------
// Metadata cache updates and thread actions
// ---------------------------------------------------------------------------

type MetadataValues = Record<string, unknown>;
type UndoEntry = {
  changes: readonly { thread: Thread; previousPatch: MetadataValues }[];
  label: string;
};

function patchEntryInCache(
  queryClient: QueryClient,
  thread: Pick<Thread, "serverId" | "agentId">,
  patch: MetadataValues,
) {
  queryClient.setQueryData<HostDirectory>(directoryKey(thread.serverId), (host) => {
    if (!host) return host;
    const entries = host.entries.map((entry) => {
      if (entry.agent.id !== thread.agentId) return entry;
      const metadata: Record<string, unknown> = { ...(entry.agent.metadata ?? {}) };
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined) delete metadata[key];
        else metadata[key] = value;
      }
      return { ...entry, agent: { ...entry.agent, metadata } };
    });
    return { ...host, entries };
  });
}

/** Undoes only the keys `patch` writes, so undoing a settle leaves a later regroup alone. */
function restorePatchOf(thread: Thread, written: MetadataValues): MetadataValues {
  // The stored value, not `thread.group`: that one can come from the chat that opened this one.
  const group: MetadataValues = {};
  for (const key of [GROUP_KEY, ORDER_KEY, AUTO_KEY]) {
    if (key in written) group[key] = thread.agent.metadata?.[key] ?? null;
  }
  if (!(STATE_KEY in written)) return group;
  const previousState: ThreadState = thread.legacy ? { v: 1 } : thread.state;
  const patch = statePatch(previousState);
  if (thread.legacy) patch[LEGACY_SETTLED_KEY] = true;
  return { ...patch, ...group };
}

function metadataArg(patch: MetadataValues) {
  // Paseo's JsonValue is a structural superset of every JSON-safe value in our patch.
  return patch as never;
}

/** What a drop writes to one chat. Left-out fields stay as they are. */
export type ThreadMove = {
  thread: Thread;
  /** `pinned` pins, `active` brings back to the inbox and unpins. */
  to?: OrderSection;
  group?: ThreadGroup | null;
  place?: { section: OrderSection; rank: number };
};

/** A chat taken out of the group of the chat that opened it must not be grouped again. */
function groupValue(thread: Thread, group: ThreadGroup | null): unknown {
  if (group) return { id: group.id, name: group.name };
  const automatic =
    thread.opened ||
    optsOutOfGroup(thread.agent.metadata) ||
    Boolean(thread.agent.labels?.["paseo.parent-agent-id"]);
  return automatic ? NO_GROUP : null;
}

export type ThreadActions = {
  /** Applies a drop as one step. Without a label it is a plain reorder and offers no undo. */
  move: (moves: readonly ThreadMove[], label: string | null) => Promise<void>;
  settle: (thread: Thread) => Promise<void>;
  restore: (thread: Thread) => Promise<void>;
  snooze: (thread: Thread, until: number | null) => Promise<void>;
  wake: (thread: Thread) => Promise<void>;
  pin: (thread: Thread) => Promise<void>;
  unpin: (thread: Thread) => Promise<void>;
  archiveChat: (thread: Thread) => Promise<void>;
  migrateLegacy: (thread: Thread) => Promise<void>;
  settleSilently: (thread: Thread, reason: string) => Promise<boolean>;
  reopenSilently: (thread: Thread) => Promise<void>;
  renameWorkspace: (thread: Thread, title: string) => Promise<void>;
  setWorkspaceLabel: (thread: Thread, name: string, assigned: boolean) => Promise<void>;
  archiveWorkspace: (thread: Thread) => Promise<void>;
  setGroup: (threads: readonly Thread[], group: ThreadGroup | null, label: string) => Promise<void>;
  settleAll: (threads: readonly Thread[], name: string) => Promise<void>;
  restoreAll: (threads: readonly Thread[], name: string) => Promise<void>;
  snoozeAll: (threads: readonly Thread[], until: number | null, name: string) => Promise<void>;
  wakeAll: (threads: readonly Thread[], name: string) => Promise<void>;
  pinAll: (threads: readonly Thread[], name: string) => Promise<void>;
  unpinAll: (threads: readonly Thread[], name: string) => Promise<void>;
  undo: UndoEntry | null;
  undoNow: () => Promise<void>;
  dismissUndo: () => void;
};

export function useThreadActions(): ThreadActions {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const toast = useToast();
  const locks = useRef(new Set<string>());
  const migrating = useRef(new Set<string>());
  const autoAttempted = useRef(new Set<string>());
  const [undo, setUndo] = useState<UndoEntry | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    };
  }, []);

  const scheduleUndoClear = useCallback(() => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      setUndo(null);
    }, 8000);
  }, []);

  const refreshDirectory = useCallback(
    (thread: Thread) => void queryClient.invalidateQueries({ queryKey: directoryKey(thread.serverId) }),
    [queryClient],
  );

  const writeMetadataPatch = useCallback(
    async (thread: Thread, patch: MetadataValues): Promise<boolean> => {
      if (locks.current.has(thread.key)) return false;
      locks.current.add(thread.key);
      patchEntryInCache(queryClient, thread, patch);
      try {
        await paseo.agents.ref(thread.ref).setMetadata(metadataArg(patch));
        refreshDirectory(thread);
        return true;
      } catch (error) {
        const previous = restorePatchOf(thread, patch);
        patchEntryInCache(queryClient, thread, previous);
        refreshDirectory(thread);
        toast.error(
          `Could not update “${thread.title}”: ${error instanceof Error ? error.message : String(error)}`,
        );
        return false;
      } finally {
        locks.current.delete(thread.key);
      }
    },
    [paseo, queryClient, refreshDirectory, toast],
  );

  const writeState = useCallback(
    async (thread: Thread, next: ThreadState, label: string): Promise<boolean> => {
      const patch = statePatch(next);
      const ok = await writeMetadataPatch(thread, patch);
      if (ok) {
        setUndo({ changes: [{ thread, previousPatch: restorePatchOf(thread, patch) }], label });
        scheduleUndoClear();
      }
      return ok;
    },
    [scheduleUndoClear, writeMetadataPatch],
  );

  /** Writes one change to several chats as a single undoable step. */
  const writeAll = useCallback(
    async (threads: readonly Thread[], patchOf: (thread: Thread) => MetadataValues, label: string | null) => {
      const results = await Promise.all(
        threads.map(async (thread) => {
          const patch = patchOf(thread);
          const ok = await writeMetadataPatch(thread, patch);
          return ok ? [{ thread, previousPatch: restorePatchOf(thread, patch) }] : [];
        }),
      );
      const changes = results.flat();
      if (changes.length === 0 || label === null) return;
      setUndo({ changes, label });
      scheduleUndoClear();
    },
    [scheduleUndoClear, writeMetadataPatch],
  );

  const groupActions = useMemo(() => {
    const base = (thread: Thread): ThreadState => (thread.legacy ? { v: 1 } : thread.state);
    const at = () => new Date().toISOString();
    return {
      setGroup: (threads: readonly Thread[], group: ThreadGroup | null, label: string) =>
        writeAll(threads, (t) => ({ [GROUP_KEY]: groupValue(t, group) }), label),
      move: (moves: readonly ThreadMove[], label: string | null) => {
        const byKey = new Map(moves.map((move) => [move.thread.key, move]));
        const now = Date.now();
        return writeAll(
          moves.map((move) => move.thread),
          (t) => {
            const { to, group, place } = byKey.get(t.key)!;
            return {
              ...(to ? statePatch(to === "pinned" ? pinnedState(new Date(now).toISOString()) : { v: 1 }) : {}),
              ...(group !== undefined ? { [GROUP_KEY]: groupValue(t, group) } : {}),
              ...(place ? { [ORDER_KEY]: { ...place, at: now } } : {}),
            };
          },
          label,
        );
      },
      settleAll: (threads: readonly Thread[], name: string) =>
        writeAll(threads, (t) => statePatch(settledState(t.agent, at())), `Settled ${name}`),
      restoreAll: (threads: readonly Thread[], name: string) =>
        writeAll(threads, (t) => statePatch(unsettledState(base(t))), `Reopened ${name}`),
      snoozeAll: (threads: readonly Thread[], until: number | null, name: string) =>
        writeAll(
          threads,
          (t) => statePatch(snoozedState(base(t), t.agent, at(), until === null ? null : new Date(until).toISOString())),
          `Snoozed ${name}`,
        ),
      wakeAll: (threads: readonly Thread[], name: string) =>
        writeAll(threads, (t) => statePatch(wokeState(base(t))), `Woke ${name}`),
      pinAll: (threads: readonly Thread[], name: string) =>
        writeAll(threads, () => statePatch(pinnedState(at())), `Pinned ${name}`),
      unpinAll: (threads: readonly Thread[], name: string) =>
        writeAll(threads, (t) => statePatch(unpinnedState(base(t))), `Unpinned ${name}`),
    };
  }, [writeAll]);

  const showBlocked = useCallback(
    (reason: string) => {
      toast.show(reason, { variant: "warning" });
    },
    [toast],
  );

  const settle = useCallback(
    async (thread: Thread) => {
      const check = canSettle(thread.agent);
      if (!check.ok) return showBlocked(check.reason);
      await writeState(
        thread,
        settledState(thread.agent, new Date().toISOString()),
        `Settled “${thread.title}”`,
      );
    },
    [showBlocked, writeState],
  );

  const settleSilently = useCallback(
    async (thread: Thread, reason: string): Promise<boolean> => {
      const attempt = `${thread.key} ${reason}`;
      if (autoAttempted.current.has(attempt)) return false;
      const check = canSettle(thread.agent);
      if (!check.ok) return false;
      autoAttempted.current.add(attempt);
      const ok = await writeMetadataPatch(
        thread,
        { ...statePatch(settledState(thread.agent, new Date().toISOString())), [AUTO_KEY]: reason },
      );
      if (!ok) autoAttempted.current.delete(attempt);
      return ok;
    },
    [queryClient, writeMetadataPatch],
  );

  /** A new turn brought it back. Written down, because reading the answer clears the only trace of that turn. */
  const reopenSilently = useCallback(
    async (thread: Thread): Promise<void> => {
      const attempt = `${thread.key} reopen:${thread.state.settled?.at}`;
      if (thread.legacy || autoAttempted.current.has(attempt)) return;
      autoAttempted.current.add(attempt);
      if (!(await writeMetadataPatch(thread, statePatch(unsettledState(thread.state))))) autoAttempted.current.delete(attempt);
    },
    [writeMetadataPatch],
  );

  const restore = useCallback(
    async (thread: Thread) => {
      const base: ThreadState = thread.legacy ? { v: 1 } : thread.state;
      await writeState(thread, unsettledState(base), `Restored “${thread.title}”`);
    },
    [writeState],
  );

  const snooze = useCallback(
    async (thread: Thread, until: number | null) => {
      const check = canSnooze(thread.agent);
      if (!check.ok) return showBlocked(check.reason);
      const base: ThreadState = thread.legacy ? { v: 1 } : thread.state;
      const at = new Date().toISOString();
      const untilIso = until === null ? null : new Date(until).toISOString();
      const label =
        until === null
          ? `Snoozed “${thread.title}” indefinitely`
          : `Snoozed “${thread.title}” until ${formatWakeLong(until, Date.now())}`;
      await writeState(thread, snoozedState(base, thread.agent, at, untilIso), label);
    },
    [showBlocked, writeState],
  );

  const wake = useCallback(
    async (thread: Thread) => {
      const base: ThreadState = thread.legacy ? { v: 1 } : thread.state;
      await writeState(thread, wokeState(base), `Woke “${thread.title}”`);
    },
    [writeState],
  );

  const pin = useCallback(
    async (thread: Thread) => {
      const check = canPin(thread.agent);
      if (!check.ok) return showBlocked(check.reason);
      await writeState(thread, pinnedState(new Date().toISOString()), `Pinned “${thread.title}”`);
    },
    [showBlocked, writeState],
  );

  const unpin = useCallback(
    async (thread: Thread) => {
      const base: ThreadState = thread.legacy ? { v: 1 } : thread.state;
      await writeState(thread, unpinnedState(base), `Unpinned “${thread.title}”`);
    },
    [writeState],
  );

  const migrateLegacy = useCallback(
    async (thread: Thread) => {
      if (migrating.current.has(thread.key)) return;
      migrating.current.add(thread.key);
      const next: ThreadState = { v: 1, settled: makeSettledRecord(thread.agent, new Date().toISOString()) };
      patchEntryInCache(queryClient, thread, statePatch(next));
      try {
        await paseo.agents.ref(thread.ref).setMetadata(metadataArg(statePatch(next)));
        refreshDirectory(thread);
      } catch (error) {
        patchEntryInCache(queryClient, thread, restorePatchOf(thread, statePatch(next)));
        migrating.current.delete(thread.key);
        console.error("[t3-sidebar] legacy settlement migration failed", error);
      }
    },
    [paseo, queryClient, refreshDirectory],
  );

  const undoNow = useCallback(async () => {
    const entry = undo;
    if (!entry) return;
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    await Promise.all(
      entry.changes.map((change) => writeMetadataPatch(change.thread, change.previousPatch)),
    );
  }, [undo, writeMetadataPatch]);

  const dismissUndo = useCallback(() => {
    setUndo(null);
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
  }, []);

  const archiveChat = useCallback(
    async (thread: Thread) => {
      try {
        await paseo.agents.ref(thread.ref).archive();
        refreshDirectory(thread);
      } catch (error) {
        toast.error(
          `Could not archive chat: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    },
    [paseo, refreshDirectory, toast],
  );

  const renameWorkspace = useCallback(
    async (thread: Thread, title: string) => {
      if (!thread.workspaceRef) return;
      try {
        await paseo.workspaces.ref(thread.workspaceRef).setTitle(title);
        refreshDirectory(thread);
      } catch (error) {
        toast.error(
          `Could not rename workspace: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    },
    [paseo, refreshDirectory, toast],
  );

  const setWorkspaceLabel = useCallback(
    async (thread: Thread, name: string, assigned: boolean) => {
      if (!thread.workspaceRef) return;
      try {
        await paseo.workspaces.ref(thread.workspaceRef).setLabel(name, { assigned });
        refreshDirectory(thread);
      } catch (error) {
        toast.error(
          `Could not update labels: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    },
    [paseo, refreshDirectory, toast],
  );

  const archiveWorkspace = useCallback(
    async (thread: Thread) => {
      if (!thread.workspaceRef) return;
      try {
        const result = await paseo.workspaces.ref(thread.workspaceRef).archive();
        if (result && typeof result === "object" && "archivedAt" in result && !result.archivedAt) {
          const error =
            "error" in result && typeof result.error === "string" && result.error
              ? result.error
              : "This workspace could not be archived.";
          throw new Error(error);
        }
        refreshDirectory(thread);
      } catch (error) {
        toast.error(
          `Could not archive workspace: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    },
    [paseo, refreshDirectory, toast],
  );

  return useMemo<ThreadActions>(
    () => ({
      settle,
      restore,
      snooze,
      wake,
      pin,
      unpin,
      archiveChat,
      migrateLegacy,
      settleSilently,
      reopenSilently,
      renameWorkspace,
      setWorkspaceLabel,
      archiveWorkspace,
      ...groupActions,
      undo,
      undoNow,
      dismissUndo,
    }),
    [
      settle,
      restore,
      snooze,
      wake,
      pin,
      unpin,
      archiveChat,
      migrateLegacy,
      settleSilently,
      reopenSilently,
      renameWorkspace,
      setWorkspaceLabel,
      archiveWorkspace,
      groupActions,
      undo,
      undoNow,
      dismissUndo,
    ],
  );
}

/** Settles what the auto-settle settings ask for while this sidebar is open. */
export function useAutoSettle(model: ThreadModel | null, prefs: Preferences, actions: ThreadActions, now: number) {
  const { settleSilently, reopenSilently } = actions;
  useEffect(() => {
    for (const thread of model?.threads ?? []) {
      const { settled } = thread.state;
      if (settled && thread.lane !== "settled" && thread.lane !== "snoozed" && turnSinceSettled(settled, thread.agent)) void reopenSilently(thread);
    }
  }, [model, reopenSilently]);
  useEffect(() => {
    for (const thread of model?.sections.active ?? []) {
      const reason = autoSettleReason(thread, prefs, now);
      if (reason) void settleSilently(thread, reason);
    }
  }, [model, now, prefs, settleSilently]);
}
