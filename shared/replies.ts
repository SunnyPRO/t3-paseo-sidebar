/** The parts of a chat that tell whether its agent just answered. */
export type ReplyFacts = {
  /** The running turn; null between turns, also while background work goes on. */
  turnId: string | null;
  lastUserMessageAt: string | null;
  /** When the unread answer arrived; null once the chat is read or its next turn starts. */
  finishedAt: string | null;
  /** The chat is open on screen. */
  open: boolean;
};

/**
 * When the agent gave an answer you have not seen, or null. Paseo rings for an answer but forgets it
 * as soon as the agent goes on by itself, so a chat that is Working before and after looks unchanged.
 */
export function unseenReply(
  before: ReplyFacts | undefined,
  now: ReplyFacts,
  known: number | null,
  clock: number,
): number | null {
  if (now.open) return null;
  if (now.finishedAt !== null) {
    if (known !== null && before?.finishedAt === now.finishedAt) return known;
    const at = Date.parse(now.finishedAt);
    return Number.isFinite(at) ? Math.min(at, clock) : clock;
  }
  if (!before) return known;
  // You wrote to it, so you know where it stands.
  if (before.lastUserMessageAt !== now.lastUserMessageAt) return null;
  // One turn ended, whether or not the next one has begun.
  if (before.turnId !== null && before.turnId !== now.turnId) return clock;
  // Read somewhere else: the answer is no longer unread and no new turn explains it.
  if (before.finishedAt !== null && now.turnId === null) return null;
  return known;
}
