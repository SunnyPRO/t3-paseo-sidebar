/**
 * Work Claude and other providers run inside a chat: workflows and their own subagents.
 * Paseo lists it apart from background tasks, and a chat's own snapshot does not mention it:
 * the chat reads as idle. A live feed names each subagent as it starts and ends, and the
 * workspace reads as running for as long as one runs, also when the app opens halfway.
 */

/** Chat id to its subagents: true while one runs, false once it ended. */
export type SubagentIndex = ReadonlyMap<string, ReadonlyMap<string, boolean>>;

export type SubagentUpdate =
  | { kind: "upsert"; subagent: { id: string; parentAgentId: string; status: string } }
  | { kind: "timeline"; parentAgentId: string; subagentId: string; timestamp: string }
  | { kind: "remove"; parentAgentId: string; subagentId: string };

const MAX_PER_CHAT = 300;
/** Older output is history the host reads again, not work going on. */
const FRESH_MS = 2 * 60_000;

/** Applies one message of the feed; the same index comes back when nothing changed. */
export function applySubagentUpdate(index: SubagentIndex, update: SubagentUpdate, now: number): SubagentIndex {
  const chat = update.kind === "upsert" ? update.subagent.parentAgentId : update.parentAgentId;
  const id = update.kind === "upsert" ? update.subagent.id : update.subagentId;
  const before = index.get(chat)?.get(id);
  // Fresh output of one that started before the app listened. Late output does not restart an ended one.
  if (update.kind === "timeline" && (before !== undefined || !(Math.abs(now - Date.parse(update.timestamp)) < FRESH_MS))) return index;
  const running = update.kind === "timeline" || (update.kind === "upsert" && update.subagent.status === "running");
  if (before === running) return index;
  const chats = new Map(index);
  const subagents = new Map(index.get(chat));
  subagents.delete(id);
  subagents.set(id, running);
  for (const [old, runs] of subagents) {
    if (subagents.size <= MAX_PER_CHAT) break;
    if (!runs) subagents.delete(old);
  }
  chats.set(chat, subagents);
  return chats;
}

/** Running subagents per chat; chats without one are left out. */
export function runningSubagents(index: SubagentIndex): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const [chat, subagents] of index) {
    const count = [...subagents.values()].filter(Boolean).length;
    if (count > 0) counts.set(chat, count);
  }
  return counts;
}

type Chat = { id: string; status: string; workspaceId?: string; updatedAt: string; archivedAt?: string | null; background?: boolean };
type Place = { status?: string | null; mayBeTerminal?: boolean; subagentsKnown?: boolean };
/** `more` when some may have started before the feed opened, so that `count` is only the least it can be. */
export type SubagentWork = { count: number; more: boolean };

/** Paseo's workspace states that can hide or show a running subagent. The others rule one out. */
const MAY_RUN = new Set(["running", "needs_input", "failed"]);
export const mayRunSubagents = (status: string | null | undefined) => !status || MAY_RUN.has(status);

/** Which chats have subagents running, from the live counts and the state of their workspaces. */
export function subagentWork(
  chats: readonly Chat[],
  workspaces: ReadonlyMap<string, Place>,
  counts: ReadonlyMap<string, number>,
): ReadonlyMap<string, SubagentWork> {
  const work = new Map<string, SubagentWork>();
  const unexplained = new Map<string, Chat[]>();
  for (const [id, place] of workspaces) if (place.status === "running" && !place.mayBeTerminal) unexplained.set(id, []);
  for (const chat of chats) {
    if (chat.archivedAt || chat.background) continue;
    const workspace = chat.workspaceId;
    const place = workspace ? workspaces.get(workspace) : undefined;
    const known = mayRunSubagents(place?.status) ? (counts.get(chat.id) ?? 0) : 0;
    if (known > 0) work.set(chat.id, { count: known, more: !place?.subagentsKnown });
    if (!workspace) continue;
    if (known > 0 || chat.status === "running") unexplained.delete(workspace);
    else if (chat.status !== "closed") unexplained.get(workspace)?.push(chat);
  }
  for (const candidates of unexplained.values()) {
    // Several quiet chats in one workspace: the last one that did something is the likely one.
    const [chat] = candidates.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    if (chat) work.set(chat.id, { count: 1, more: true });
  }
  return work;
}
