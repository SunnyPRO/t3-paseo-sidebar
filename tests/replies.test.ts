import test from "node:test";
import assert from "node:assert/strict";
import { unseenReply, type ReplyFacts } from "../shared/replies.ts";

const CLOCK = Date.parse("2026-12-28T10:00:00.000Z");
const FINISHED = "2026-12-28T09:59:58.000Z";
const facts = (patch: Partial<ReplyFacts> = {}): ReplyFacts => ({
  turnId: "a", lastUserMessageAt: "u1", finishedAt: null, open: false, ...patch,
});

test("a new turn without a new message from you means it answered and went on", () => {
  assert.equal(unseenReply(facts(), facts({ turnId: "b" }), null, CLOCK), CLOCK);
});
test("a turn that ends while background work goes on counts", () => {
  assert.equal(unseenReply(facts(), facts({ turnId: null }), null, CLOCK), CLOCK);
});
test("an unread answer keeps its own time, and stays after the next turn starts", () => {
  const at = unseenReply(facts(), facts({ turnId: null, finishedAt: FINISHED }), null, CLOCK);
  assert.equal(at, Date.parse(FINISHED));
  const done = facts({ turnId: null, finishedAt: FINISHED });
  assert.equal(unseenReply(done, facts({ turnId: "b" }), at, CLOCK), at);
});
test("opening the chat, writing to it or reading it elsewhere clears the mark", () => {
  const done = facts({ turnId: null, finishedAt: FINISHED });
  assert.equal(unseenReply(done, { ...done, open: true }, CLOCK, CLOCK), null);
  assert.equal(unseenReply(facts(), facts({ turnId: "b", lastUserMessageAt: "u2" }), CLOCK, CLOCK), null);
  assert.equal(unseenReply(done, facts({ turnId: null }), CLOCK, CLOCK), null);
});
test("nothing new keeps things as they are", () => {
  assert.equal(unseenReply(facts(), facts(), null, CLOCK), null);
  assert.equal(unseenReply(facts(), facts(), 5, CLOCK), 5);
  assert.equal(unseenReply(undefined, facts(), null, CLOCK), null);
  assert.equal(unseenReply(facts({ turnId: null }), facts({ turnId: "a" }), null, CLOCK), null);
});
