/**
 * T3 Code thread groups. A group has no record of its own: each chat stores the group's id and
 * name in its Paseo metadata, under a separate key so settle, snooze and pin never touch it.
 */
export const GROUP_KEY = "t3-sidebar.group";
export const GROUP_NAME_MAX = 80;

export type ThreadGroup = { id: string; name: string };

export function cleanGroupName(value: string): string {
  return value.replace(/\p{Cc}+/gu, " ").trim().slice(0, GROUP_NAME_MAX).trim();
}

export function parseGroup(metadata?: Readonly<Record<string, unknown>> | null): ThreadGroup | null {
  const raw = metadata?.[GROUP_KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const { id, name } = raw as Record<string, unknown>;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || typeof name !== "string") return null;
  const clean = cleanGroupName(name);
  return clean ? { id, name: clean } : null;
}

export function newGroupId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Stored on a chat taken out of the group it was opened into, so it is not grouped again. */
export const NO_GROUP = { id: "none" } as const;

export function optsOutOfGroup(metadata?: Readonly<Record<string, unknown>> | null): boolean {
  const raw = metadata?.[GROUP_KEY];
  return typeof raw === "object" && raw !== null && (raw as { id?: unknown }).id === NO_GROUP.id;
}

/** The group of the chats another chat opened, named after the chat that opened them. */
export function openedGroup(rootAgentId: string, title: string): ThreadGroup | null {
  const id = `opened-${rootAgentId}`;
  const name = cleanGroupName(title);
  return name && /^[a-zA-Z0-9_-]{1,64}$/.test(id) ? { id, name } : null;
}

export type Cluster<T> = { group: ThreadGroup | null; members: T[] };

/** Gathers each group at its first member's place; ungrouped chats keep theirs. */
export function clusterByGroup<T>(
  items: readonly T[],
  groupOf: (item: T) => ThreadGroup | null,
  groupsFirst = false,
): Cluster<T>[] {
  const clusters: Cluster<T>[] = [];
  const byId = new Map<string, Cluster<T>>();
  for (const item of items) {
    const group = groupOf(item);
    const existing = group ? byId.get(group.id) : undefined;
    if (existing) {
      existing.members.push(item);
      continue;
    }
    const cluster: Cluster<T> = { group, members: [item] };
    clusters.push(cluster);
    if (group) byId.set(group.id, cluster);
  }
  if (!groupsFirst) return clusters;
  // T3 Code's active inbox lists every group before the single chats.
  return [...clusters.filter((c) => c.group), ...clusters.filter((c) => !c.group)];
}
