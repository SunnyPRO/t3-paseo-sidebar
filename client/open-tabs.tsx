import { Component, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useHosts, useTerminals, type PluginWorkspaceLayout, type TerminalRef } from "@getpaseo/plugin/client";
import type { PluginTerminalSnapshot } from "@getpaseo/plugin";
import { sameValue, workspaceRef, type OpenTab, type Thread } from "./model";
import { useEverySecond } from "./second";

/**
 * What is open in each workspace beside its chats, by the workspace's ref key. Terminals come from
 * every machine. Files, browsers and the like are tabs of this device, and Paseo names them only for
 * the machine this plugin was loaded from.
 */
export type OpenTabs = ReadonlyMap<string, readonly OpenTab[]>;
export type LayoutOf = (workspaceId: string) => PluginWorkspaceLayout;

const NONE: OpenTabs = new Map();
const store = { tabs: NONE, terminals: new Map<string, OpenTabs>(), others: NONE, listeners: new Set<() => void>() };

function publish() {
  const next = new Map<string, readonly OpenTab[]>();
  for (const source of [...store.terminals.values(), store.others]) {
    for (const [key, tabs] of source) next.set(key, [...(next.get(key) ?? []), ...tabs]);
  }
  if (sameValue(store.tabs, next)) return;
  store.tabs = next;
  for (const listener of [...store.listeners]) listener();
}

const subscribe = (listener: () => void) => {
  store.listeners.add(listener);
  return () => void store.listeners.delete(listener);
};
export const useOpenTabs = () => useSyncExternalStore(subscribe, () => store.tabs, () => store.tabs);

/** Without the spinner a program turns in its title, and without the "user@machine:" of a shell. */
const terminalTitle = (title: string) =>
  title.replace(/^[\s\u2800-\u28ff·∗✢✳✶✻✽*]+/u, "").replace(/^[\w.-]+@[\w.-]+:\s*(?=\S)/, "").trim() || "Terminal";

type Described = [workspaceId: string, title: string, isScript: boolean];
const describe = ({ workspace, title, isScript }: PluginTerminalSnapshot) =>
  JSON.stringify([workspace.id, terminalTitle(title), isScript] satisfies Described);

function HostTerminals({ hostId }: { hostId: string }) {
  const groups = useTerminals({ hosts: [hostId], orderBy: "createdAt", groupBy: describe });
  useEffect(() => {
    const tabs = new Map<string, OpenTab[]>();
    for (const { key, items } of groups) {
      const [workspaceId, title, isScript] = JSON.parse(key) as Described;
      const { key: place } = workspaceRef(hostId, workspaceId);
      tabs.set(place, [
        ...(tabs.get(place) ?? []),
        ...items.map((ref: TerminalRef): OpenTab => ({
          key: `terminal:${ref.id}`, title, icon: isScript ? "Play" : "Terminal", kind: isScript ? "Script" : "Terminal", terminal: ref,
        })),
      ]);
    }
    store.terminals.set(hostId, tabs);
    publish();
  }, [groups, hostId]);
  useEffect(() => () => {
    store.terminals.delete(hostId);
    publish();
  }, [hostId]);
  return null;
}

/** An older machine cannot list its terminals, and Paseo reports that by throwing. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[t3-sidebar] terminals are unavailable on a machine", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const KINDS: Record<string, readonly [icon: string, kind: string]> = {
  "paseo/browser": ["Globe", "Browser"],
  "paseo/file": ["FileText", "File"],
  "paseo/files": ["Folder", "Files"],
  "paseo/changes": ["GitCompare", "Changes"],
  "paseo/diff": ["GitCompare", "Changes"],
  "paseo/commit-diff": ["GitCommitHorizontal", "Commit"],
  "paseo/pull-request": ["GitPullRequest", "Pull request"],
  "paseo/subagent": ["Bot", "Subagent"],
};
/** Chats and terminals list by themselves; the others hold nothing yet. */
const SKIPPED = new Set(["paseo/agent", "paseo/terminal", "paseo/new_tab", "paseo/draft", "paseo/setup"]);

function layoutTabs(state: ReturnType<PluginWorkspaceLayout["get"]>): OpenTab[] {
  // The Explorer's own tabs are always there, so they say nothing.
  const main = new Set(state.panes.flatMap(({ id, kind }) => (kind === "main" ? [id] : [])));
  return state.tabs.flatMap(({ id, paneId, panelId, title }) => {
    if (SKIPPED.has(panelId) || (paneId !== null && !main.has(paneId))) return [];
    const [icon, kind] = KINDS[panelId] ?? ["PanelTop", "Tab"];
    return [{ key: `tab:${id}`, title: title.trim() || kind, icon, kind, tabId: id }];
  });
}

/** Follows what is open while it is mounted, and forgets it afterwards. */
export function WatchOpenTabs({ threads, layoutOf }: { threads: readonly Thread[]; layoutOf?: LayoutOf }) {
  const hosts = useHosts();
  const latest = useRef(threads);
  latest.current = threads;
  // One look a second: following each layout would run at every change anywhere in the app.
  const look = () => {
    if (!layoutOf) return;
    const tabs = new Map<string, OpenTab[]>();
    for (const { workspaceRef: place } of latest.current) {
      if (!place || tabs.has(place.key)) continue;
      try {
        tabs.set(place.key, layoutTabs(layoutOf(place.id).get()));
      } catch {
        // Paseo does not know the workspace yet.
      }
    }
    store.others = new Map([...tabs].filter(([, list]) => list.length > 0));
    publish();
  };
  useEverySecond(look, layoutOf !== undefined);
  useEffect(() => {
    look();
    return () => {
      store.others = NONE;
      publish();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutOf]);
  return (
    <>
      {hosts.filter((host) => host.status === "online").map(({ serverId }) => (
        <Quiet key={serverId}>
          <HostTerminals hostId={serverId} />
        </Quiet>
      ))}
    </>
  );
}
