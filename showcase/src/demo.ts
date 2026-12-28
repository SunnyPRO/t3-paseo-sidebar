// Made-up machines, projects and chats that together show every field and state the sidebar has.
import { attentionSignature } from "../../shared/state";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();
const iso = (ago: number) => new Date(now - ago).toISOString();

export type Workspace = Record<string, any>;
export type Agent = Record<string, any>;
export type Host = { serverId: string; label: string; status: "online"; agents: Agent[]; workspaces: Workspace[] };

export const hosts: Host[] = [
  { serverId: "h1", label: "macbook-pro", status: "online", agents: [], workspaces: [] },
  { serverId: "h2", label: "studio-desktop", status: "online", agents: [], workspaces: [] },
  { serverId: "h3", label: "build-server", status: "online", agents: [], workspaces: [] },
];

type Spec = {
  host?: number;
  project?: string;
  branch?: string;
  provider?: string;
  ago?: number;
  diff?: [number, number];
  sync?: [number, number];
  dirty?: boolean;
  labels?: string[];
  pr?: [number, "open" | "draft" | "closed" | "merged"];
  group?: [string, string];
  parent?: string;
  status?: string;
  done?: boolean;
  permission?: "tool" | "question";
  waiting?: number;
  runningFor?: number;
  /** Subagents and background commands running. */
  tasks?: number;
  ultracode?: boolean;
  pinned?: number;
  snoozeFor?: number;
  settled?: number;
};

let count = 0;
function chat(id: string, title: string, spec: Spec) {
  count += 1;
  const host = hosts[spec.host ?? 0]!;
  const project = spec.project ?? "acme/storefront";
  const ago = spec.ago ?? count * HOUR;
  const agent: Agent = {
    id,
    provider: spec.provider ?? "claude",
    cwd: `/work/${id}`,
    workspaceId: `ws-${id}`,
    model: "demo-model",
    createdAt: iso(ago + HOUR),
    updatedAt: iso(ago),
    lastUserMessageAt: iso(spec.runningFor ?? ago),
    activeTurn: spec.runningFor ? { turnId: "t", startedAt: iso(spec.runningFor) } : null,
    status: spec.status ?? (spec.runningFor && !spec.waiting ? "running" : "idle"),
    waitingOn: spec.waiting ?? spec.tasks ?? 0,
    backgroundWork: { count: spec.tasks ?? spec.waiting ?? 0 },
    options: spec.ultracode ? { ultracode: true } : {},
    pendingPermissions: spec.permission ? [{ id: `p-${id}`, kind: spec.permission, title: "Run command" }] : [],
    requiresAttention: Boolean(spec.done || spec.permission || spec.status === "error"),
    attentionReason: spec.done ? "finished" : spec.permission ? "permission" : spec.status === "error" ? "error" : null,
    attentionTimestamp: spec.done || spec.permission || spec.status === "error" ? iso(ago) : null,
    lastError: spec.status === "error" ? "Build failed" : null,
    title,
    labels: spec.parent ? { "paseo.parent-agent-id": spec.parent, "paseo.parent-server-id": "h1" } : {},
    metadata: {} as Record<string, unknown>,
  };
  const sig = attentionSignature(agent as never);
  const state: Record<string, unknown> = { v: 1 };
  if (spec.pinned) state.pinned = { at: iso(spec.pinned) };
  if (spec.snoozeFor) state.snoozed = { at: iso(MIN), until: new Date(now + spec.snoozeFor).toISOString(), sig };
  if (spec.settled) state.settled = { at: iso(spec.settled), sig };
  if (spec.pinned || spec.snoozeFor || spec.settled) agent.metadata["t3-sidebar.state"] = state;
  if (spec.group) agent.metadata["t3-sidebar.group"] = { id: spec.group[0], name: spec.group[1] };
  host.agents.push(agent);
  host.workspaces.push({
    id: `ws-${id}`,
    projectId: project,
    projectName: project,
    name: id,
    title: null,
    workspaceDirectory: `/work/${id}`,
    branch: spec.branch ?? "main",
    labels: spec.labels ?? [],
    diffStat: spec.diff ? { additions: spec.diff[0], deletions: spec.diff[1] } : null,
    gitRuntime: {
      currentBranch: spec.branch ?? "main",
      isDirty: spec.dirty ?? false,
      aheadBehind: spec.sync ? { ahead: spec.sync[0], behind: spec.sync[1] } : null,
    },
    githubRuntime: spec.pr
      ? {
          pullRequest: {
            number: spec.pr[0],
            url: `https://example.com/${project}/pull/${spec.pr[0]}`,
            title,
            state: spec.pr[1] === "draft" ? "open" : spec.pr[1],
            isDraft: spec.pr[1] === "draft",
            isMerged: spec.pr[1] === "merged",
          },
        }
      : null,
  });
}

/** `?row=1` shows one chat with every field at once, for the labelled picture. */
export const single = new URLSearchParams(location.search).get("row") === "1";

const API = "acme/api";
const MOBILE = "acme/mobile";
const DOCS = "docs-site";

chat("release", "Prepare the 4.2 release", { host: 0, branch: "release/4.2", ago: 25 * MIN, diff: [1240, 318], sync: [6, 0], pr: [482, "open"], pinned: HOUR, dirty: true });

chat("models", "Compare three search models", { ultracode: true, host: 0, project: API, branch: "search-models", ago: 4 * MIN, provider: "claude", diff: [96, 12] });
chat("model-a", "Vector search", { host: 0, project: API, branch: "search-vector", ago: 6 * MIN, provider: "codex", parent: "models", diff: [412, 37], pr: [1190, "open"], done: true });
chat("model-b", "Keyword search", { host: 2, project: API, branch: "search-keyword", ago: 7 * MIN, provider: "claude", parent: "models", diff: [208, 64], pr: [1191, "draft"] });
chat("model-c", "Hybrid search", { host: 1, project: API, branch: "search-hybrid", ago: 8 * MIN, provider: "gemini", parent: "models", permission: "question" });

const SPEED: [string, string] = ["g-speed", "Cut page load in half"];
chat("speed-1", "Lazy load product images", { host: 1, branch: "lazy-images", ago: 30 * MIN, group: SPEED, pr: [477, "merged"], done: true, diff: [74, 22] });
chat("speed-2", "Split the checkout bundle", { host: 2, branch: "split-checkout", ago: 50 * MIN, provider: "codex", group: SPEED, pr: [479, "open"], diff: [310, 280] });
const MIGRATE: [string, string] = ["g-db", "Database migration timeouts"];
chat("db-1", "Batch the orders backfill", { host: 2, project: API, branch: "orders-backfill", ago: 70 * MIN, group: MIGRATE, permission: "tool", pr: [1184, "open"] });
chat("db-2", "Add a lock timeout", { host: 2, project: API, branch: "lock-timeout", ago: 80 * MIN, provider: "codex", group: MIGRATE });

chat("approve", "Delete unused S3 buckets", { host: 2, project: API, branch: "cleanup-buckets", ago: 9 * MIN, permission: "tool", diff: [18, 402], labels: ["infra", "cleanup"] });
chat("ask", "Pick a date library", { host: 0, branch: "date-library", ago: 14 * MIN, permission: "question", provider: "codex" });
chat("failed", "Upgrade the payments SDK", { host: 1, project: MOBILE, branch: "payments-sdk", ago: 22 * MIN, status: "error", diff: [57, 31], sync: [2, 5], pr: [903, "open"] });
chat("done", "Fix cart total rounding", { host: 0, branch: "cart-rounding", ago: 35 * MIN, done: true, diff: [23, 8], pr: [481, "open"], labels: ["bug"] });
chat("dark", "Dark mode for order emails", { host: 1, branch: "email-dark", ago: 2 * HOUR, provider: "gemini", diff: [164, 90], pr: [470, "draft"], dirty: true });
chat("docs", "Rewrite the webhook guide", { host: 0, project: DOCS, branch: "webhook-guide", ago: 5 * HOUR, provider: "opencode", diff: [380, 122], sync: [3, 0] });
chat("closed", "Try server components", { host: 2, branch: "server-components", ago: DAY, provider: "codex", pr: [455, "closed"] });

chat("work-1", "Add Apple Pay to checkout", { host: 0, project: MOBILE, branch: "apple-pay", runningFor: 3 * MIN + 12_000, tasks: 7, ultracode: true, diff: [131, 4], pr: [911, "draft"] });
chat("work-2", "Run the full test matrix", { host: 2, project: API, branch: "test-matrix", runningFor: 18 * MIN, waiting: 2, provider: "codex", diff: [12, 3] });

chat("snooze-1", "Rotate the staging keys", { host: 2, project: API, ago: 6 * HOUR, snoozeFor: 3 * HOUR });
chat("snooze-2", "Review the cookie banner", { host: 1, ago: 8 * HOUR, snoozeFor: 20 * HOUR, provider: "codex" });

chat("settled-1", "Fix the flaky login test", { host: 0, project: MOBILE, ago: 9 * HOUR, settled: 2 * HOUR, pr: [899, "merged"] });
chat("settled-2", "Rename the metrics tables", { host: 2, project: API, ago: DAY, settled: 5 * HOUR, provider: "codex" });
for (let index = 3; index <= 14; index += 1) {
  chat(`settled-${index}`, `Update dependency batch ${index - 2}`, { host: index % 3, ago: index * DAY, settled: index * 6 * HOUR });
}

if (single) {
  for (const host of hosts) host.agents.length = 0;
  chat("all", "Add Apple Pay to checkout", { host: 0, project: MOBILE, branch: "apple-pay", runningFor: 3 * MIN + 12_000, diff: [131, 4], sync: [2, 0], dirty: true, labels: ["payments"], pr: [911, "open"], tasks: 7, ultracode: true, pinned: HOUR });
}

/** `?many=300` adds that many chats, to measure speed. */
const many = Number(new URLSearchParams(location.search).get("many") ?? 0);
for (let index = 0; index < many; index += 1) {
  chat(`many-${index}`, `Chat number ${index}`, { host: index % 3, ago: (index + 60) * MIN, branch: `branch-${index}`, diff: [index, 3], labels: ["load"], pr: [2000 + index, "open"], done: index % 5 === 0 });
}
