import test from "node:test";
import assert from "node:assert/strict";
import { applySubagentUpdate, runningSubagents, type SubagentIndex, type SubagentUpdate } from "../shared/subagents.ts";

const NOW = Date.parse("2026-12-28T10:00:00.000Z");
const upsert = (id: string, status: string): SubagentUpdate => ({ kind: "upsert", subagent: { id, parentAgentId: "chat", status } });
const output = (id: string, ago: number): SubagentUpdate => ({
  kind: "timeline", parentAgentId: "chat", subagentId: id, timestamp: new Date(NOW - ago).toISOString(),
});
const run = (...updates: SubagentUpdate[]) => updates.reduce((index: SubagentIndex, update) => applySubagentUpdate(index, update, NOW), new Map());
const count = (...updates: SubagentUpdate[]) => runningSubagents(run(...updates)).get("chat") ?? 0;

test("counts what starts and forgets what ends", () => {
  assert.equal(count(upsert("a", "running"), upsert("b", "running")), 2);
  for (const end of ["completed", "failed", "canceled"]) assert.equal(count(upsert("a", "running"), upsert("a", end)), 0);
  assert.equal(count(upsert("a", "running"), { kind: "remove", parentAgentId: "chat", subagentId: "a" }), 0);
});

test("fresh output reveals one that already ran; old or late output does not", () => {
  assert.equal(count(output("a", 1000)), 1);
  assert.equal(count(output("a", 3_600_000)), 0);
  assert.equal(count(upsert("a", "completed"), output("a", 1000)), 0);
});

test("a message that changes nothing keeps the same index", () => {
  const index = run(upsert("a", "running"));
  assert.equal(applySubagentUpdate(index, upsert("a", "running"), NOW), index);
  assert.equal(applySubagentUpdate(index, output("a", 1000), NOW), index);
});
