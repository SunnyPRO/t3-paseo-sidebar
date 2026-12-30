import test from "node:test";
import assert from "node:assert/strict";
import { applyChanges, type HostChange } from "../client/live.ts";
import { runningWork, type HostDirectory, type RawEntry, type WorkspaceInfo } from "../client/model.ts";

const entry = (id: string, title = id) => ({ agent: { id, title }, project: { projectKey: "p", projectName: "P" } }) as unknown as RawEntry;
const place = (id: string, project = "p", extra: Partial<WorkspaceInfo> = {}) =>
  ({ id, projectRef: { id: project }, projectPicture: null, branch: null, ...extra }) as unknown as WorkspaceInfo;
const directory: HostDirectory = {
  serverId: "s", label: "S", entries: [entry("b"), entry("a")],
  workspaces: new Map([["w", place("w", "p", { projectPicture: true })]]), activeWorkspaceIds: new Set(["w"]),
};
const after = (...changes: HostChange[]) => applyChanges(directory, changes);
const agent = (id: string, title = id): HostChange => ({ kind: "agent", agent: entry(id, title).agent, project: entry(id).project });
const bare = (id: string, title = id): HostChange => ({ kind: "agent", agent: entry(id, title).agent, project: undefined });

test("a chat changes in place, a new one comes first, a gone or archived one leaves", () => {
  const next = after(bare("a", "New title"), agent("c"), { kind: "agent-gone", id: "b" })!;
  assert.deepEqual(next.entries.map((e) => [e.agent.id, e.agent.title]), [["c", "c"], ["a", "New title"]]);
  assert.equal(next.entries[1]!.project, directory.entries[1]!.project);
  assert.deepEqual(after({ kind: "agent", agent: { ...entry("a").agent, archivedAt: "2026-12-29T10:00:00.000Z" }, project: null })!.entries.map((e) => e.agent.id), ["b"]);
  assert.equal(directory.entries.length, 2);
});

test("a workspace keeps its project's picture, and leaves when archived", () => {
  const next = after({ kind: "workspace", info: place("w2"), archiving: false }, { kind: "workspace", info: place("w"), archiving: true })!;
  assert.deepEqual([...next.workspaces.keys()], ["w2"]);
  assert.equal(next.workspaces.get("w2")!.projectPicture, true);
  assert.deepEqual([...next.activeWorkspaceIds!], ["w2"]);
});

test("asks for the lists again when a change does not say enough", () => {
  assert.equal(after({ kind: "workspace", info: place("n", "unknown"), archiving: false }), null);
  assert.equal(after(bare("new")), null);
  assert.equal(after(), directory);
});

test("a heartbeat is no background task and hides no subagent", () => {
  const { subagents, backgroundTasks } = runningWork({ waitingOn: 2, backgroundWork: { count: 2, runningCount: 1 } } as never);
  assert.deepEqual([subagents, backgroundTasks], [1, 1]);
});
