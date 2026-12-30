import { canSettle, canSnooze } from "../shared/state";
import type { ThreadActions } from "./data";
import type { Thread } from "./model";

const NOT_YET = "Another chat in this workspace is still working or needs an answer.";

export const canSettleAll = (threads: readonly Thread[]) => threads.every((thread) => canSettle(thread.agent).ok);

/**
 * The same actions, where the first chat of a workspace stands for all of it: what you do to that
 * chat happens to the chats listed inside it too. `insideOf` gives them all, with the first one.
 */
export function forWorkspaces(
  base: ThreadActions,
  insideOf: (thread: Thread) => readonly Thread[] | undefined,
  warn: (reason: string) => void,
): ThreadActions {
  const expand = (threads: readonly Thread[]) => [...new Map(threads.flatMap((thread) => insideOf(thread) ?? [thread]).map((thread) => [thread.key, thread])).values()];
  const nameOf = (threads: readonly Thread[]) => `“${threads[0]!.title}” and ${threads.length - 1} more ${threads.length === 2 ? "chat" : "chats"}`;
  const nameFor = (all: readonly Thread[], given: readonly Thread[], name: string) => (all.length === given.length ? name : `${all.length} chats`);
  const each = (one: (thread: Thread) => Promise<void>, all: (threads: readonly Thread[], name: string) => Promise<void>) => async (thread: Thread) => {
    const inside = insideOf(thread);
    return inside ? all(inside, nameOf(inside)) : one(thread);
  };
  return {
    ...base,
    settle: each(base.settle, async (threads, name) => (canSettleAll(threads) ? base.settleAll(threads, name) : warn(NOT_YET))),
    restore: each(base.restore, base.restoreAll),
    wake: each(base.wake, base.wakeAll),
    unpin: each(base.unpin, (threads, name) => {
      const pinned = threads.filter((thread) => thread.lane === "pinned");
      return pinned.length === 1 ? base.unpin(pinned[0]!) : base.unpinAll(pinned, name);
    }),
    snooze: (thread, until) => {
      const inside = insideOf(thread);
      return each(
        (one) => base.snooze(one, until),
        async (threads, name) => (threads.every(({ agent }) => canSnooze(agent).ok) ? base.snoozeAll(threads, until, name) : warn(NOT_YET)),
      )(inside?.[0] ?? thread);
    },
    settleAll: async (threads, name) => {
      const able = threads.filter((thread) => canSettleAll(insideOf(thread) ?? [thread]));
      if (able.length < threads.length) warn(NOT_YET);
      const all = expand(able);
      if (all.length > 0) await base.settleAll(all, nameFor(all, threads, name));
    },
    restoreAll: (threads, name) => base.restoreAll(expand(threads), nameFor(expand(threads), threads, name)),
    wakeAll: (threads, name) => base.wakeAll(expand(threads), nameFor(expand(threads), threads, name)),
    snoozeAll: async (threads, until, name) => {
      const able = threads.filter((thread) => (insideOf(thread) ?? [thread]).every(({ agent }) => canSnooze(agent).ok));
      if (able.length < threads.length) warn(NOT_YET);
      const all = expand(able);
      if (all.length > 0) await base.snoozeAll(all, until, nameFor(all, threads, name));
    },
    setGroup: (threads, group, label) => base.setGroup(expand(threads), group, label),
  };
}
