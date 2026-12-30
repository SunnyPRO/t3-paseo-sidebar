// A fake Paseo host with the parts of the plugin client API the sidebar calls. It keeps its
// state in memory, applies writes a moment later like a real daemon, and logs every call.
import { useMemo, useState, useSyncExternalStore } from "react";
import { hosts, type Host } from "./demo";

export const calls: { name: string; args: unknown[] }[] = [];
let failNext = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const later = async (name: string, args: unknown[], run: () => void) => {
  calls.push({ name, args });
  await new Promise((resolve) => setTimeout(resolve, 40));
  if (failNext) {
    failNext = false;
    throw new Error("The host refused the change");
  }
  run();
  changed();
  return undefined as never;
};
const copy = <T,>(value: T): T => structuredClone(value);

/** A list and its live updates: like Paseo, each update carries the whole changed entry. */
const page = (read: () => any[], idOf: (entry: any) => string, message: (entry: any) => object, gone: (id: string) => object) => ({
  entries: read(),
  pageInfo: { hasMore: false, nextCursor: null },
  subscription: {
    subscribe: ({ update }: { update: (message: unknown) => void }) => {
      const index = () => new Map(read().map((entry) => [idOf(entry), JSON.stringify(entry)]));
      let last = index();
      const compare = () => {
        const next = index();
        for (const [id, text] of next) if (last.get(id) !== text) update({ payload: { kind: "upsert", ...message(JSON.parse(text)) } });
        for (const id of last.keys()) if (!next.has(id)) update({ payload: { kind: "remove", ...gone(id) } });
        last = next;
      };
      listeners.add(compare);
      return () => listeners.delete(compare);
    },
    release: async () => {},
  },
});

/** How often the whole chat list was read. */
const reads = { agents: 0 };
const feeds = new Map<string, Set<(message: unknown) => void>>();
function clientFor(host: Host) {
  return {
    observeEvents: () => ({
      subscribe: ({ snapshot, update }: { snapshot: () => void; update: (message: unknown) => void }) => {
        const set = feeds.get(host.serverId) ?? new Set();
        feeds.set(host.serverId, set.add(update));
        snapshot();
        return () => set.delete(update);
      },
      release: async () => {},
    }),
    terminals: {
      list: async ({ workspaceId }: { workspaceId: string }) => ({
        entries: host.workspaces.find((entry) => entry.id === workspaceId)?.terminals ?? [],
      }),
    },
    agents: {
      ref: (id: string) => ({
        backgroundWork: {
          subscribe: (listener: (items: any[]) => void) => {
            const send = () => listener(copy(backgroundItems.get(id) ?? []));
            const entry = { id, send };
            taskListeners.add(entry);
            setTimeout(send, 20);
            return () => void taskListeners.delete(entry);
          },
        },
      }),
      list: async (options?: { subscribe?: object }) => {
        if (!options?.subscribe) reads.agents += 1;
        return page(
          () => copy(host.agents)
            .filter((agent) => !agent.archivedAt)
            .map((agent) => {
              const workspace = host.workspaces.find((entry) => entry.id === agent.workspaceId)!;
              return {
                agent,
                project: {
                  projectKey: workspace.projectId,
                  projectName: workspace.projectName,
                  workspaceName: workspace.title ?? workspace.name,
                  checkout: { isGit: true, currentBranch: workspace.branch, cwd: agent.cwd },
                },
              };
            }),
          (entry) => entry.agent.id, (entry) => entry, (agentId) => ({ agentId }),
        );
      },
    },
    workspaces: { list: async () => page(() => copy(host.workspaces), (entry) => entry.id, (workspace) => ({ workspace }), (id) => ({ id })) },
    config: {
      get: async () => ({
        requestId: "r",
        config: { plugins: { "agent-inbox": { enabled: true }, "better-paseo": { enabled: true }, genui: { enabled: false }, unknown: { enabled: true } } },
      }),
    },
    projects: {
      subscribe: () => () => {},
      // One project has a picture of its own.
      list: async () => ({
        projects: [...new Set(host.workspaces.map(({ projectId }) => projectId))].map((projectId) => ({
          projectId,
          projectIconRevision: projectId === "acme/mobile" ? "automatic:1f2e" : "automatic:none:v1",
        })),
      }),
    },
  };
}
const backgroundItems = new Map<string, any[]>();
const taskListeners = new Set<{ id: string; send: () => void }>();
const clients = new Map(hosts.map((host) => [host.serverId, clientFor(host)]));
export const getPaseoClient = (serverId: string) => clients.get(serverId)!;
// `?offline=h1` shows a machine that is away.
const away = new URLSearchParams(location.search).get("offline");
const machines = hosts.map((host) => (host.serverId === away ? { ...host, status: "offline" } : host));
export const useHosts = () => machines;
export const useAgents = () => useMemo(() => [], []);

/** Terminals and other tabs, by workspace. `?tabs=1` opens some; the tests open and close them. */
type Terminal = { id: string; hostId: string; workspace: string; title: string; isScript?: boolean };
const withTabs = new URLSearchParams(location.search).get("tabs") === "1";
let terminals: Terminal[] = withTabs
  ? [
      { id: "dev", hostId: "h1", workspace: "ws-done", title: "me@macbook-pro: npm run dev" },
      { id: "logs", hostId: "h3", workspace: "ws-approve", title: "\u2802 tail -f api.log" },
    ]
  : [];
const layouts = new Map<string, { panes: any[]; tabs: any[] }>();
if (withTabs) {
  const tab = (id: string, paneId: string, panelId: string, title: string) => ({ id, paneId, panelId, title, params: {}, locations: [], modified: false });
  layouts.set("ws-done", {
    panes: [{ id: "main", kind: "main" }],
    tabs: [
      tab("t0", "main", "paseo/agent", "Fix cart total rounding"), tab("t1", "main", "paseo/terminal", "npm run dev"),
      tab("t2", "main", "paseo/file", "cart.ts"), tab("t3", "main", "paseo/browser", "localhost:3000"), tab("t4", "explorer", "paseo/files", "Files"),
    ],
  });
}
export const focused: string[] = [];
export const layoutOf = (id: string) => ({ get: () => layouts.get(id) ?? { panes: [], tabs: [] }, focus: (tab: string) => void focused.push(tab) }) as never;
/** `away` is a machine too old to list its terminals. */
const noTerminals = new URLSearchParams(location.search).get("oldhost");
export function useTerminals({ hosts: [hostId], groupBy }: { hosts: string[]; groupBy: (item: any) => string }) {
  const all = useSyncExternalStore((listener) => (listeners.add(listener), () => listeners.delete(listener)), () => terminals);
  if (hostId === noTerminals) throw new Error("This host cannot list terminals");
  return useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const { id, hostId: host, workspace, title, isScript = false } of all) {
      if (host !== hostId) continue;
      const key = groupBy({ title, isScript, workspace: { id: workspace } });
      groups.set(key, [...(groups.get(key) ?? []), { kind: "terminal", key: id, hostId, id }]);
    }
    return [...groups].map(([key, items]) => ({ key, items }));
  }, [all, hostId, groupBy]);
}

const hostOf = (ref: { hostId: string }) => hosts.find((host) => host.serverId === ref.hostId)!;
const paseo = {
  agents: {
    ref: (ref: { hostId: string; id: string }) => {
      const agent = hostOf(ref).agents.find((entry) => entry.id === ref.id)!;
      return {
        setMetadata: (patch: Record<string, unknown>) =>
          later("setMetadata", [ref.id, patch], () => {
            for (const [key, value] of Object.entries(patch)) {
              if (value === null) delete agent.metadata[key];
              else agent.metadata[key] = copy(value);
            }
          }),
        archive: () => later("archiveAgent", [ref.id], () => void (agent.archivedAt = new Date().toISOString())),
      };
    },
  },
  workspaces: {
    ref: (ref: { hostId: string; id: string }) => {
      const workspace = hostOf(ref).workspaces.find((entry) => entry.id === ref.id)!;
      return {
        setTitle: (title: string) => later("setTitle", [ref.id, title], () => void (workspace.title = title)),
        setLabel: (name: string, { assigned }: { assigned: boolean }) =>
          later("setLabel", [ref.id, name, assigned], () => {
            workspace.labels = assigned
              ? [...workspace.labels, name]
              : workspace.labels.filter((label: string) => label !== name);
          }),
        archive: () =>
          later("archiveWorkspace", [ref.id], () => void (workspace.archivingAt = new Date().toISOString())),
      };
    },
  },
};
export const usePaseo = () => paseo;

// One document per definition, kept for the tab like Paseo keeps them for the device.
const documents = new Map<string, { values: any; revision: string }>();
const settingsListeners = new Set<() => void>();
export function useSettings(definition: { id: string; schema: { parse: (value: unknown) => unknown } }) {
  const key = `paseo-settings:${definition.id}`;
  if (!documents.has(key)) {
    documents.set(key, { values: definition.schema.parse(JSON.parse(sessionStorage.getItem(key) ?? "{}")), revision: "1" });
  }
  const current = useSyncExternalStore(
    (listener) => {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    () => documents.get(key)!,
  );
  const [save] = useState(() => async (values: unknown) => {
    sessionStorage.setItem(key, JSON.stringify(values));
    documents.set(key, { values: definition.schema.parse(values), revision: `${Number(documents.get(key)!.revision) + 1}` });
    settingsListeners.forEach((listener) => listener());
    return true;
  });
  return { status: "ready", ...current, saving: false, saveError: null, error: null, save };
}

/** For the tests: read and change what the fake host holds. */
export const host = {
  agent: (id: string) => copy(hosts.flatMap((entry) => entry.agents).find((agent) => agent.id === id)),
  workspace: (id: string) => copy(hosts.flatMap((entry) => entry.workspaces).find((entry) => entry.id === `ws-${id}`)),
  update: (id: string, patch: Record<string, unknown>) => {
    Object.assign(hosts.flatMap((entry) => entry.agents).find((agent) => agent.id === id)!, patch);
    changed();
  },
  /** Names a chat's background tasks, and says how many lists follow them. */
  background: (chat: string, items: any[]) => {
    backgroundItems.set(chat, items);
    for (const entry of taskListeners) if (entry.id === chat) entry.send();
  },
  listReads: () => reads.agents,
  backgroundListeners: () => taskListeners.size,
  /** One message of the subagent feed, from the host that runs the chat. */
  subagent: (chat: string, id: string, status: string, about: Record<string, unknown> = {}) => {
    const { serverId } = hosts.find((entry) => entry.agents.some((agent) => agent.id === chat))!;
    const subagent = { id, parentAgentId: chat, status, ...about };
    feeds.get(serverId)?.forEach((send) => send({ type: "agent.provider_subagents.update", payload: { kind: "upsert", subagent } }));
  },
  updateWorkspace: (id: string, patch: Record<string, unknown>) => {
    Object.assign(hosts.flatMap((entry) => entry.workspaces).find((entry) => entry.id === `ws-${id}`)!, patch);
    changed();
  },
  preferences: () => copy(documents.get("paseo-settings:preferences")!.values),
  setPreferences: (patch: Record<string, unknown>) => {
    const key = "paseo-settings:preferences";
    const { values, revision } = documents.get(key)!;
    documents.set(key, { values: { ...values, ...patch }, revision: `${Number(revision) + 1}` });
    settingsListeners.forEach((listener) => listener());
  },
  setTerminals: (next: Terminal[]) => {
    terminals = next;
    changed();
  },
  focused,
  failNext: () => void (failNext = true),
  calls,
};
