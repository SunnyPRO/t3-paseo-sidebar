import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_SETTLED_KEY,
  STATE_KEY,
  canSettle,
  settledState,
  snoozedState,
  pinnedState,
} from "../shared/state.ts";
import {
  autoSettleReason,
  buildThreadModel,
  keepDirectory,
  keepThreads,
  filterSections,
  matchesSearch,
  providerId,
  subagentsLabel,
  type HostDirectory,
  type RawAgent,
} from "../client/model.ts";
import { DEFAULT_PREFERENCES, type Preferences } from "../shared/preferences.ts";

const NOW = Date.parse("2026-12-28T10:00:00.000Z");
const PREFERENCES: Preferences = DEFAULT_PREFERENCES;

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

const build = (agents: RawAgent[], preferences = PREFERENCES) =>
  buildThreadModel({ hosts: [host(agents.map((agent) => ({ agent })))], preferences, now: NOW });

test("chats opened by a chat group under it, unless taken out", () => {
  const child = (id: string, metadata = {}) =>
    rawAgent(id, { labels: { "paseo.parent-agent-id": "root" }, metadata });
  const agents = [rawAgent("root"), child("one"), child("two", { "t3-sidebar.group": { id: "none" } }), rawAgent("other")];
  const groups = (preferences = PREFERENCES) =>
    Object.fromEntries(build(agents, preferences).threads.map((t) => [t.agentId, t.group?.name ?? null]));
  assert.deepEqual(groups(), { root: "Chat root", one: "Chat root", two: null, other: null });
  assert.deepEqual(groups({ ...PREFERENCES, threadGroups: false }), { root: null, one: null, two: null, other: null });
  assert.equal(build(agents).threads.length, 4);
});

test("one pinned chat brings its group into Pinned", () => {
  const group = { "t3-sidebar.group": { id: "g1", name: "G" } };
  const { sections } = build([
    rawAgent("a", { metadata: { ...group, [STATE_KEY]: pinnedState("2026-12-28T09:40:00.000Z") } }),
    rawAgent("b", { metadata: group }),
    rawAgent("c"),
  ]);
  assert.deepEqual(sections.pinned.map((t) => t.agentId), ["a", "b"]);
  assert.deepEqual(sections.active.map((t) => t.agentId), ["c"]);
});

test("a dragged order wins over activity", () => {
  const { sections } = build([
    rawAgent("new"),
    rawAgent("old", {
      lastUserMessageAt: "2026-12-28T08:30:00.000Z",
      metadata: { "t3-sidebar.order": { section: "active", rank: Date.parse("2026-12-28T11:00:00.000Z"), at: Date.parse("2026-12-28T09:00:00.000Z") } },
    }),
  ]);
  assert.deepEqual(sections.active.map((t) => t.agentId), ["old", "new"]);
});

test("a running workflow makes its idle chat wait", () => {
  const place = (id: string, status: string, subagentsKnown = false) => [id, { id, status, subagentsKnown } as never] as const;
  const at = (minute: number) => `2026-12-28T09:${minute}:00.000Z`;
  const directory: HostDirectory = {
    ...host([
      { agent: rawAgent("counted") },
      { agent: rawAgent("missed-end") },
      { agent: rawAgent("older", { workspaceId: "ws-shared", updatedAt: at(10) }) },
      { agent: rawAgent("newer", { workspaceId: "ws-shared", updatedAt: at(20) }) },
      { agent: rawAgent("turn", { workspaceId: "ws-turn", status: "running" }) },
      { agent: rawAgent("beside", { workspaceId: "ws-turn" }) },
      { agent: rawAgent("asks", { pendingPermissions: [{ id: "p", kind: "tool" }] }) },
    ]),
    workspaces: new Map([place("ws-counted", "running", true), place("ws-missed-end", "done"), place("ws-shared", "running"), place("ws-turn", "running"), place("ws-asks", "needs_input")]),
  };
  const counts = new Map([["srv1", new Map([["counted", 13], ["missed-end", 1], ["asks", 2]])]]);
  const { threads } = buildThreadModel({ hosts: [directory], preferences: PREFERENCES, now: NOW, subagentCounts: counts });
  const look = Object.fromEntries(threads.map((t) => [t.agentId, [t.lane, t.waiting, subagentsLabel(t)]]));
  assert.deepEqual(look, {
    counted: ["working", true, "13"],
    "missed-end": ["active", false, "0"],
    older: ["active", false, "0"],
    newer: ["working", true, "1+"],
    turn: ["working", false, "0"],
    beside: ["active", false, "0"],
    asks: ["active", true, "2+"],
  });
  assert.equal(canSettle(threads[0]!.agent).ok, false);
});

test("running tasks and Ultracode come from the chat's own snapshot", () => {
  const [plain, busy] = build([
    rawAgent("plain"),
    rawAgent("busy", {
      status: "running",
      waitingOn: 5,
      backgroundWork: { count: 4, runningCount: 3 },
      options: { ultracode: true },
    }),
  ]).threads;
  assert.deepEqual([plain!.subagents, plain!.backgroundTasks, plain!.ultracode], [0, 0, false]);
  assert.deepEqual([busy!.subagents, busy!.backgroundTasks, busy!.ultracode], [1, 3, true]);
});

const DAY = 86_400_000;
const modelOf = (entries: Parameters<typeof host>[0], preferences = PREFERENCES, now = NOW) =>
  buildThreadModel({ hosts: [host(entries)], preferences, now });

test("without the Working section, working chats list in Active and still read as working", () => {
  const entries = [{ agent: rawAgent("run", { status: "running" }) }];
  assert.equal(modelOf(entries).sections.working.length, 1);
  const off = modelOf(entries, { ...PREFERENCES, workingSection: false });
  assert.deepEqual([off.sections.working.length, off.sections.active[0]?.working], [0, true]);
});

test("unchanged chats and lists keep their objects, changed ones do not", () => {
  const entries = () => [{ agent: rawAgent("a") }, { agent: rawAgent("b") }];
  const first = modelOf(entries());
  assert.equal(keepThreads(first, modelOf(entries(), PREFERENCES, NOW + 30_000)), first);
  const next = keepThreads(first, modelOf([{ agent: rawAgent("a") }, { agent: rawAgent("b", { status: "running" }) }]));
  const of = (model: typeof first, id: string) => model.threads.find((thread) => thread.agentId === id);
  assert.equal(of(next, "a"), of(first, "a"));
  assert.notEqual(of(next, "b"), of(first, "b"));
  assert.equal(next.sections.settled, first.sections.settled);
  assert.ok(next.sections.active.every((thread) => next.threads.includes(thread)));
  const directory = host(entries());
  assert.equal(keepDirectory(directory, host(entries())), directory);
  assert.notEqual(keepDirectory(directory, host([{ agent: rawAgent("a") }])), directory);
});

test("auto-settle: idle time, pull requests, and never twice for one reason", () => {
  const pr = (state: string) => ({ number: 1, url: "u", title: "t", state, isDraft: false, isMerged: state === "merged", checksStatus: null, reviewDecision: null, mergeable: null });
  const thread = (overrides: Partial<RawAgent>, pullRequest: ReturnType<typeof pr> | null = null) => ({
    ...modelOf([{ agent: rawAgent("x", overrides) }]).threads[0]!, pullRequest,
  });
  const idle = { ...PREFERENCES, autoSettle: "3" as const };
  const old = { createdAt: new Date(NOW - 5 * DAY).toISOString(), lastUserMessageAt: new Date(NOW - 4 * DAY).toISOString() };
  const reason = `idle:${NOW - 4 * DAY}`;
  assert.equal(autoSettleReason(thread({}), idle, NOW), null);
  assert.equal(autoSettleReason(thread(old), PREFERENCES, NOW), null);
  assert.equal(autoSettleReason(thread(old), idle, NOW), reason);
  assert.equal(autoSettleReason(thread({ ...old, metadata: { "t3-sidebar.auto": reason } }), idle, NOW), null);
  assert.equal(autoSettleReason(thread(old, pr("open")), { ...idle, keepWithPullRequest: true }, NOW), null);
  const merge = { ...PREFERENCES, settleOnMerge: true };
  assert.equal(autoSettleReason(thread({}, pr("merged")), merge, NOW), "pr:u");
  assert.equal(autoSettleReason(thread({}, pr("closed")), merge, NOW), "pr:u");
  assert.equal(autoSettleReason(thread({}, pr("open")), merge, NOW), null);
  assert.equal(autoSettleReason(thread({ status: "running" }, pr("merged")), merge, NOW), null);
  assert.equal(autoSettleReason(thread({ requiresAttention: true, attentionReason: "finished" }, pr("merged")), merge, NOW), null);
});
