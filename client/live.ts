import type { HostDirectory, RawEntry, WorkspaceInfo } from "./model";

/** One live message of a host. Paseo sends the whole chat or workspace each time, so nothing has to be fetched. */
export type HostChange =
  | { kind: "agent"; agent: RawEntry["agent"]; project: RawEntry["project"] | undefined }
  | { kind: "agent-gone"; id: string }
  | { kind: "workspace"; info: WorkspaceInfo; archiving: boolean }
  | { kind: "workspace-gone"; id: string };

/** The directory with these changes in it. Null when they do not say enough and the lists must be read again. */
export function applyChanges(directory: HostDirectory, changes: readonly HostChange[]): HostDirectory | null {
  if (changes.length === 0) return directory;
  const entries = new Map(directory.entries.map((entry) => [entry.agent.id, entry]));
  const added: RawEntry[] = [];
  const workspaces = new Map(directory.workspaces);
  const active = directory.activeWorkspaceIds ? new Set(directory.activeWorkspaceIds) : null;
  for (const change of changes) {
    if (change.kind === "agent-gone") entries.delete(change.id);
    else if (change.kind === "workspace-gone") {
      workspaces.delete(change.id);
      active?.delete(change.id);
    } else if (change.kind === "workspace") {
      const { info } = change;
      if (change.archiving) {
        workspaces.delete(info.id);
        active?.delete(info.id);
        continue;
      }
      // Whether a project has a picture comes with the project list, not with its workspaces.
      const known = [...workspaces.values()].find((other) => other.projectRef?.id === info.projectRef?.id);
      if (info.projectRef && !known) return null;
      workspaces.set(info.id, { ...info, projectPicture: known?.projectPicture ?? null });
      active?.add(info.id);
    } else {
      const { agent } = change;
      const before = entries.get(agent.id);
      if (agent.archivedAt) {
        entries.delete(agent.id);
        continue;
      }
      if (!before && change.project === undefined) return null;
      const entry = { agent, project: change.project === undefined ? before!.project : change.project };
      if (!before) added.push(entry);
      entries.set(agent.id, entry);
    }
  }
  // The list is newest first; one that is not in the old list is new.
  const isNew = new Set(added.map((entry) => entry.agent.id));
  const list = [...entries.values()];
  return {
    ...directory,
    entries: [...list.filter(({ agent }) => isNew.has(agent.id)).reverse(), ...list.filter(({ agent }) => !isNew.has(agent.id))],
    workspaces,
    activeWorkspaceIds: active,
  };
}
