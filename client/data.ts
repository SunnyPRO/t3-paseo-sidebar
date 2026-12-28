import {
  getPaseoClient,
  useAgents,
  useHosts,
  usePaseo,
  useSettings,
} from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { focusManager, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_PREFERENCES,
  autoSettleDays,
  preferences as preferencesDefinition,
  type Preferences,
} from "../shared/preferences";
import {
  DAY_MS,
  LEGACY_SETTLED_KEY,
  STATE_KEY,
  canPin,
  canSettle,
  canSnooze,
  formatWakeLong,
  isBusy,
  makeSettledRecord,
  pinnedState,
  settledState,
  snoozedState,
  statePatch,
  unpinnedState,
  unsettledState,
  wokeState,
  type ThreadState,
} from "../shared/state";
import {
  buildThreadModel,
  type HostDirectory,
  type RawEntry,
  type RawAgent,
  type Thread,
  type ThreadModel,
  type WorkspaceInfo,
} from "./model";

const PAGE_LIMIT = 200;
const MAX_PAGES = 10;
const REFRESH_DEBOUNCE_MS = 750;
const BACKSTOP_REFETCH_MS = 30_000;
const REALTIME_CLOCK_MS = 30_000;

type PaseoClient = ReturnType<typeof getPaseoClient>;
type AgentEntry = Awaited<ReturnType<PaseoClient["agents"]["list"]>>["entries"][number];
type WorkspaceEntry = Awaited<ReturnType<PaseoClient["workspaces"]["list"]>>["entries"][number];

export type DirectoryData = {
  hosts: HostDirectory[];
  failedHosts: string[];
  observedAt: number;
  truncated: boolean;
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

function workspaceInfoOf(entry: WorkspaceEntry, hostId: string): WorkspaceInfo | null {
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
    projectRef,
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

async function loadHost(host: HostScope): Promise<HostDirectory> {
  const api = getPaseoClient(host.serverId);
  const [agents, workspaces] = await Promise.all([loadAgents(api), loadWorkspaces(api).catch(() => null)]);
  const workspaceMap = new Map<string, WorkspaceInfo>();
  let activeWorkspaceIds: Set<string> | null = null;
  if (workspaces && !workspaces.truncated) {
    activeWorkspaceIds = new Set<string>();
    for (const entry of workspaces.entries) {
      if (isArchivedWorkspace(entry)) continue;
      const info = workspaceInfoOf(entry, host.serverId);
      if (!info) continue;
      workspaceMap.set(info.id, info);
      activeWorkspaceIds.add(info.id);
    }
  } else if (workspaces) {
    for (const entry of workspaces.entries) {
      const info = workspaceInfoOf(entry, host.serverId);
      if (info) workspaceMap.set(info.id, info);
    }
  }
  return {
    serverId: host.serverId,
    label: host.label,
    entries: agents.entries.map(toRawEntry),
    workspaces: workspaceMap,
    activeWorkspaceIds,
  };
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

function observeHost(api: PaseoClient, invalidate: () => void): () => void {
  const lifetime = new AbortController();
  let stopped = false;
  const subscriptions = new Set<{
    unsubscribe: () => void;
    release: () => Promise<void>;
  }>();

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
      unsubscribe: subscription.subscribe({ snapshot: invalidate, update: invalidate }),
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
      unsubscribe: subscription.subscribe({ snapshot: invalidate, update: invalidate }),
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

export type SidebarModel = {
  data: DirectoryData | undefined;
  model: ThreadModel | null;
  prefs: Preferences;
  prefsReady: boolean;
  now: number;
  loading: boolean;
  fetching: boolean;
  error: string | null;
  refetch: () => void;
};

export function useSidebarModel(): SidebarModel {
  const onlineHosts = useOnlineHosts();
  const queryClient = useQueryClient();
  const hostIds = onlineHosts.map((host) => host.serverId).join(",");
  const queryKey = useMemo(() => ["t3-sidebar", "directory", hostIds], [hostIds]);

  useEffect(() => {
    if (onlineHosts.length === 0) return;
    const releases = onlineHosts.map((host) => {
      let api: PaseoClient;
      try {
        api = getPaseoClient(host.serverId);
      } catch {
        return () => {};
      }
      return retainShared(queryClient, `${queryKey.join("/")}/${host.serverId}`, () => {
        const invalidate = () => {
          if (focusManager.isFocused()) {
            void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
          }
        };
        const debounced = createDebouncedInvalidator(invalidate, REFRESH_DEBOUNCE_MS);
        const stop = observeHost(api, debounced.invalidate);
        const backstop = setInterval(() => debounced.invalidate(), BACKSTOP_REFETCH_MS);
        return () => {
          clearInterval(backstop);
          debounced.cancel();
          stop();
        };
      });
    });
    return () => {
      for (const release of releases) release();
    };
    // Only the host set and query key matter; the clients are stable per host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, queryClient, hostIds]);

  const query = useQuery<DirectoryData>({
    queryKey,
    staleTime: 20_000,
    gcTime: 5 * 60_000,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const observedAt = Date.now();
      const settled = await Promise.all(
        onlineHosts.map(async (host) => {
          try {
            return { host, directory: await loadHost(host) };
          } catch (error) {
            console.error(`[t3-sidebar] could not load ${host.label}`, error);
            return { host, directory: null };
          }
        }),
      );
      const hosts: HostDirectory[] = [];
      const failedHosts: string[] = [];
      let truncated = false;
      for (const part of settled) {
        if (part.directory) {
          hosts.push(part.directory);
        } else {
          failedHosts.push(part.host.label);
        }
      }
      return { hosts, failedHosts, observedAt, truncated };
    },
  });

  const prefsState = useSettings(preferencesDefinition);
  const prefsReady = prefsState.status === "ready";
  const prefs: Preferences =
    prefsState.status === "ready"
      ? prefsState.values
      : prefsState.status === "loading"
        ? DEFAULT_PREFERENCES
        : DEFAULT_PREFERENCES;

  // Plugin snapshot gives the first-class parent links (including for agents whose
  // raw provider metadata has no parent field on older hosts).
  const subagentRefs = useAgents({ where: (agent) => agent.parentAgentId !== null });
  const subagentKeys = useMemo(
    () => new Set(subagentRefs.map((ref) => `${ref.hostId}/${ref.id}`)),
    [subagentRefs],
  );

  const [now, setNow] = useState(() => Date.now());
  const data = query.data;
  const model = useMemo(
    () =>
      data
        ? buildThreadModel({ hosts: data.hosts, preferences: prefs, now, subagentKeys })
        : null,
    [data, prefs, now, subagentKeys],
  );

  // Schedule the next clock change exactly when the nearest snooze wakes, otherwise
  // refresh relative ages and attention states periodically. Individual Working rows
  // animate their own one-second elapsed timer.
  const nextWake = useMemo(() => {
    if (!model) return null;
    let earliest: number | null = null;
    for (const thread of model.sections.snoozed) {
      if (thread.snoozeUntil === null) continue;
      const at = Date.parse(thread.snoozeUntil);
      if (!Number.isFinite(at) || at <= now) continue;
      if (earliest === null || at < earliest) earliest = at;
    }
    return earliest;
  }, [model, now]);

  useEffect(() => {
    const untilWake = nextWake === null ? REALTIME_CLOCK_MS : Math.max(0, nextWake - now) + 60;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(REALTIME_CLOCK_MS, untilWake));
    return () => clearTimeout(timer);
  }, [now, nextWake]);

  const loading = query.isPending && !query.data;
  const error = query.isError ? (query.error instanceof Error ? query.error.message : String(query.error)) : null;
  const refetch = useCallback(() => void query.refetch(), [query]);

  return {
    data,
    model,
    prefs,
    prefsReady,
    now,
    loading,
    fetching: query.isFetching,
    error,
    refetch,
  };
}

// ---------------------------------------------------------------------------
// Metadata cache updates and thread actions
// ---------------------------------------------------------------------------

type MetadataValues = Record<string, unknown>;
type UndoEntry = {
  thread: Thread;
  previousPatch: MetadataValues;
  label: string;
};

function patchEntryInCache(
  queryClient: QueryClient,
  thread: Pick<Thread, "serverId" | "agentId">,
  patch: MetadataValues,
) {
  queryClient.setQueriesData({ queryKey: ["t3-sidebar", "directory"] }, (old: unknown) => {
    if (!old || typeof old !== "object") return old;
    const data = old as DirectoryData;
    let changed = false;
    const hosts = data.hosts.map((host) => {
      if (host.serverId !== thread.serverId) return host;
      const entries = host.entries.map((entry) => {
        if (entry.agent.id !== thread.agentId) return entry;
        changed = true;
        const metadata: Record<string, unknown> = { ...(entry.agent.metadata ?? {}) };
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === undefined) delete metadata[key];
          else metadata[key] = value;
        }
        return {
          ...entry,
          agent: { ...entry.agent, metadata },
        };
      });
      return { ...host, entries };
    });
    return changed ? { ...data, hosts } : old;
  });
}

function restorePatchOf(thread: Thread): MetadataValues {
  const previousState: ThreadState = thread.legacy ? { v: 1 } : thread.state;
  const patch = statePatch(previousState);
  if (thread.legacy) patch[LEGACY_SETTLED_KEY] = true;
  return patch;
}

function metadataArg(patch: MetadataValues) {
  // Paseo's JsonValue is a structural superset of every JSON-safe value in our patch.
  return patch as never;
}

export type ThreadActions = {
  settle: (thread: Thread) => Promise<void>;
  restore: (thread: Thread) => Promise<void>;
  snooze: (thread: Thread, until: number | null) => Promise<void>;
  wake: (thread: Thread) => Promise<void>;
  pin: (thread: Thread) => Promise<void>;
  unpin: (thread: Thread) => Promise<void>;
  archiveChat: (thread: Thread) => Promise<void>;
  migrateLegacy: (thread: Thread) => Promise<void>;
  settleSilently: (thread: Thread) => Promise<boolean>;
  renameWorkspace: (thread: Thread, title: string) => Promise<void>;
  setWorkspaceLabel: (thread: Thread, name: string, assigned: boolean) => Promise<void>;
  archiveWorkspace: (thread: Thread) => Promise<void>;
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

  const refreshDirectory = useCallback(() => {
    void queryClient.invalidateQueries(
      { queryKey: ["t3-sidebar", "directory"] },
      { cancelRefetch: false },
    );
  }, [queryClient]);

  const writeMetadataPatch = useCallback(
    async (thread: Thread, patch: MetadataValues): Promise<boolean> => {
      if (locks.current.has(thread.key)) return false;
      locks.current.add(thread.key);
      patchEntryInCache(queryClient, thread, patch);
      try {
        await paseo.agents.ref(thread.ref).setMetadata(metadataArg(patch));
        refreshDirectory();
        return true;
      } catch (error) {
        const previous = restorePatchOf(thread);
        patchEntryInCache(queryClient, thread, previous);
        refreshDirectory();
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
      const previousPatch = restorePatchOf(thread);
      const ok = await writeMetadataPatch(thread, statePatch(next));
      if (ok) {
        setUndo({ thread, previousPatch, label });
        scheduleUndoClear();
      }
      return ok;
    },
    [scheduleUndoClear, writeMetadataPatch],
  );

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
    async (thread: Thread): Promise<boolean> => {
      if (autoAttempted.current.has(thread.key)) return false;
      const check = canSettle(thread.agent);
      if (!check.ok) return false;
      autoAttempted.current.add(thread.key);
      const ok = await writeMetadataPatch(
        thread,
        statePatch(settledState(thread.agent, new Date().toISOString())),
      );
      if (!ok) autoAttempted.current.delete(thread.key);
      return ok;
    },
    [queryClient, writeMetadataPatch],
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
        refreshDirectory();
      } catch (error) {
        patchEntryInCache(queryClient, thread, restorePatchOf(thread));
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
    await writeMetadataPatch(entry.thread, entry.previousPatch);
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
        refreshDirectory();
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
        refreshDirectory();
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
        refreshDirectory();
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
        refreshDirectory();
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
      renameWorkspace,
      setWorkspaceLabel,
      archiveWorkspace,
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
      renameWorkspace,
      setWorkspaceLabel,
      archiveWorkspace,
      undo,
      undoNow,
      dismissUndo,
    ],
  );
}

/** Apply opt-in idle auto-settle once per chat while this sidebar is mounted. */
export function useAutoSettle(model: ThreadModel | null, prefs: Preferences, actions: ThreadActions, now: number) {
  const days = autoSettleDays(prefs.autoSettle);
  useEffect(() => {
    if (!days || !model) return;
    const threshold = days * DAY_MS;
    for (const thread of model.sections.active) {
      if (thread.attention || thread.pendingInput || thread.error) continue;
      if (isBusy(thread.agent)) continue;
      if (thread.activityAt <= 0 || now - thread.activityAt < threshold) continue;
      void actions.settleSilently(thread);
    }
  }, [actions, days, model, now]);
}
