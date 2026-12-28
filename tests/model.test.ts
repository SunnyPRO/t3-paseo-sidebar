import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_SETTLED_KEY,
  STATE_KEY,
  settledState,
  snoozedState,
  pinnedState,
} from "../shared/state.ts";
import {
  buildThreadModel,
  filterSections,
  matchesSearch,
  providerId,
  type HostDirectory,
  type RawAgent,
} from "../client/model.ts";
import type { Preferences } from "../shared/preferences.ts";

const NOW = Date.parse("2026-12-28T10:00:00.000Z");
const PREFERENCES: Preferences = { showSubagents: false, showBranch: true, autoSettle: "off" };

function rawAgent(id: string, overrides: Partial<RawAgent> = {}): RawAgent {
  return {
    id,
    provider: "claude/claude-sonnet-5-6",
    cwd: `/repo/${id}`,
    workspaceId: `ws-${id}`,
    model: "claude-sonnet-5-6",
    createdAt: "2026-12-28T08:00:00.000Z",
    updatedAt: "2026-12-28T09:00:00.000Z",
    lastUserMessageAt: "2026-12-28T09:00:00.000Z",
    status: "idle",
    waitingOn: 0,
    backgroundWork: { count: 0 },
    pendingPermissions: [],
    title: `Chat ${id}`,
    labels: {},
    metadata: {},
    requiresAttention: false,
    attentionReason: null,
    attentionTimestamp: null,
    ...overrides,
  };
}

function host(entries: { agent: RawAgent; project?: { projectKey: string; projectName: string } | null }[]): HostDirectory {
  return {
    serverId: "srv1",
    label: "Devbox",
    entries: entries.map(({ agent, project }) => ({
      agent,
      project: project
        ? {
            projectKey: project.projectKey,
            projectName: project.projectName,
            workspaceName: agent.workspaceId ?? null,
            checkout: { isGit: true, currentBranch: "feature/x", cwd: agent.cwd },
          }
        : null,
    })),
    workspaces: new Map(),
    activeWorkspaceIds: null,
  };
}

test("model places chats into T3 lanes with priority", () => {
  const source = rawAgent("active");
  const entries = [
    {
      agent: rawAgent("active", {
        requiresAttention: true,
        attentionReason: "finished",
        attentionTimestamp: "2026-12-28T09:30:00.000Z",
      }),
      project: { projectKey: "p1", projectName: "Alpha" },
    },
    { agent: rawAgent("running", { status: "running" }), project: { projectKey: "p1", projectName: "Alpha" } },
    {
      agent: rawAgent("question", { pendingPermissions: [{ id: "q1", kind: "question" }] }),
      project: { projectKey: "p1", projectName: "Alpha" },
    },
    {
      agent: rawAgent("snoozed", { metadata: { [STATE_KEY]: snoozedState({ v: 1 }, source, "2026-12-28T09:00:00.000Z", "2026-12-28T12:00:00.000Z") } }),
      project: { projectKey: "p2", projectName: "Beta" },
    },
    {
      agent: rawAgent("settled", { metadata: { [STATE_KEY]: settledState(source, "2026-12-28T09:30:00.000Z") } }),
      project: { projectKey: "p2", projectName: "Beta" },
    },
    {
      agent: rawAgent("pinned", { metadata: { [STATE_KEY]: pinnedState("2026-12-28T09:40:00.000Z") } }),
      project: { projectKey: "p1", projectName: "Alpha" },
    },
    {
      agent: rawAgent("subagent"),
      project: { projectKey: "p1", projectName: "Alpha" },
    },
  ];
  const model = buildThreadModel({
    hosts: [host(entries)],
    preferences: PREFERENCES,
    now: NOW,
    subagentKeys: new Set(["srv1/subagent"]),
  });
  assert.deepEqual(
    model.sections.pinned.map((thread) => thread.agentId),
    ["pinned"],
  );
  assert.deepEqual(
    model.sections.working.map((thread) => thread.agentId),
    ["running"],
  );
  assert.deepEqual(
    model.sections.active.map((thread) => thread.agentId).sort(),
    ["active", "question"],
  );
  assert.deepEqual(
    model.sections.snoozed.map((thread) => thread.agentId),
    ["snoozed"],
  );
  assert.deepEqual(
    model.sections.settled.map((thread) => thread.agentId),
    ["settled"],
  );
  assert.equal(model.sections.active.find((t) => t.agentId === "question")?.pendingInput, "question");
  assert.equal(model.counts.attention, 2); // question + active (finished requiresAttention false here)
  assert.ok(model.projects.some((project) => project.name === "Alpha"));
  assert.ok(model.projects.some((project) => project.name === "Beta"));
});

test("model hides subagents by default and can include them", () => {
  const entries = [
    { agent: rawAgent("parent"), project: { projectKey: "p1", projectName: "Alpha" } },
    { agent: rawAgent("child"), project: { projectKey: "p1", projectName: "Alpha" } },
  ];
  const hidden = buildThreadModel({
    hosts: [host(entries)],
    preferences: PREFERENCES,
    now: NOW,
    subagentKeys: new Set(["srv1/child"]),
  });
  assert.equal(hidden.threads.length, 1);
  const shown = buildThreadModel({
    hosts: [host(entries)],
    preferences: { ...PREFERENCES, showSubagents: true },
    now: NOW,
    subagentKeys: new Set(["srv1/child"]),
  });
  assert.equal(shown.threads.length, 2);
  assert.equal(shown.threads.find((thread) => thread.agentId === "child")?.isSubagent, true);
});

test("legacy settled metadata is read as settled and marked for migration", () => {
  const model = buildThreadModel({
    hosts: [
      host([
        {
          agent: rawAgent("legacy", { metadata: { [LEGACY_SETTLED_KEY]: true } }),
          project: { projectKey: "p1", projectName: "Alpha" },
        },
      ]),
    ],
    preferences: PREFERENCES,
    now: NOW,
  });
  const thread = model.sections.settled[0];
  assert.ok(thread);
  assert.equal(thread.legacy, true);
});

test("search and project filtering match title, metadata and project", () => {
  const model = buildThreadModel({
    hosts: [
      host([
        {
          agent: rawAgent("one", { title: "Fix checkout race", model: "gpt-6.3" }),
          project: { projectKey: "p1", projectName: "Storefront" },
        },
        {
          agent: rawAgent("two", { title: "Write docs" }),
          project: { projectKey: "p2", projectName: "Handbook" },
        },
      ]),
    ],
    preferences: PREFERENCES,
    now: NOW,
  });
  const checkout = model.threads.find((thread) => thread.agentId === "one")!;
  assert.equal(matchesSearch(checkout, "checkout"), true);
  assert.equal(matchesSearch(checkout, "storefront gpt"), true);
  assert.equal(matchesSearch(checkout, "handbook"), false);
  const filtered = filterSections(model.sections, "docs", "srv1:p2");
  assert.equal(filtered.active.length, 1);
  assert.equal(filtered.active[0]?.agentId, "two");
});

test("provider handling and rich workspace facts", () => {
  assert.equal(providerId("claude/claude-opus-5-6"), "claude");
  assert.equal(providerId("codex"), "codex");
  const model = buildThreadModel({
    hosts: [
      {
        ...host([
          {
            agent: rawAgent("one"),
            project: { projectKey: "p1", projectName: "Alpha" },
          },
        ]),
        workspaces: new Map([
          [
            "ws-one",
            {
              id: "ws-one",
              name: "alpha",
              title: "Feature work",
              directory: "/repo/alpha",
              branch: "feat/rich-rows",
              labels: ["frontend", "urgent"],
              diffStat: { additions: 1500, deletions: 42 },
              pullRequest: {
                number: 42,
                url: "https://github.com/example/alpha/pull/42",
                title: "Rich rows",
                state: "open",
                isDraft: false,
                isMerged: false,
                checksStatus: "success",
                reviewDecision: "approved",
                mergeable: "MERGEABLE",
              },
              isDirty: true,
              aheadBehind: { ahead: 2, behind: 1 },
            },
          ],
        ]),
      },
    ],
    preferences: PREFERENCES,
    now: NOW,
  });
  const thread = model.threads[0]!;
  assert.equal(thread.branch, "feat/rich-rows");
  assert.deepEqual(thread.diffStat, { additions: 1500, deletions: 42 });
  assert.equal(thread.pullRequest?.number, 42);
  assert.equal(thread.isDirty, true);
  assert.deepEqual(thread.labels, ["frontend", "urgent"]);
});
