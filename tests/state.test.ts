import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_SETTLED_KEY,
  STATE_KEY,
  attentionSignature,
  canSettle,
  canSnooze,
  formatElapsed,
  formatRelative,
  formatWakeShort,
  hasLegacySettled,
  laneOf,
  parseState,
  pendingInputKind,
  pinnedState,
  resolveCustomSnooze,
  settledHolds,
  settledState,
  snoozeOptions,
  snoozedHolds,
  snoozedState,
  statePatch,
  unpinnedState,
  unsettledState,
  wokeState,
  type AttentionSource,
} from "../shared/state.ts";

const NOW = Date.parse("2026-12-28T10:00:00.000Z");

function agent(overrides: Partial<AttentionSource> = {}): AttentionSource {
  return {
    status: "idle",
    requiresAttention: false,
    attentionReason: null,
    attentionTimestamp: null,
    pendingPermissions: [],
    lastUserMessageAt: "2026-12-28T09:00:00.000Z",
    createdAt: "2026-12-28T08:00:00.000Z",
    waitingOn: 0,
    backgroundWork: { count: 0 },
    lastError: null,
    ...overrides,
  };
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

test("parseState reads valid metadata and ignores corrupt records", () => {
  const state = settledState(agent(), iso(NOW));
  const parsed = parseState({ [STATE_KEY]: JSON.parse(JSON.stringify(state)) });
  assert.deepEqual(parsed, state);
  assert.deepEqual(parseState({ [STATE_KEY]: { v: 1, settled: "nope" } }), { v: 1 });
  assert.deepEqual(parseState(null), { v: 1 });
  assert.equal(hasLegacySettled({ [LEGACY_SETTLED_KEY]: true }), true);
  assert.equal(hasLegacySettled({ [LEGACY_SETTLED_KEY]: false }), false);
});

test("statePatch removes empty state and clears legacy key", () => {
  const patch = statePatch({ v: 1 });
  assert.equal(patch[STATE_KEY], null);
  assert.equal(patch[LEGACY_SETTLED_KEY], null);
  const pinned = pinnedState(iso(NOW));
  assert.deepEqual(patchFor(pinned)[STATE_KEY], pinned);
  function patchFor(value: ReturnType<typeof pinnedState>) {
    return JSON.parse(JSON.stringify(statePatch(value)));
  }
});

test("lanes match T3 priority: snoozed > settled > pinned > working > active", () => {
  const idle = agent();
  assert.equal(laneOf(idle, { v: 1 }, NOW), "active");

  const settled = settledState(idle, iso(NOW));
  assert.equal(laneOf(idle, settled, NOW), "settled");

  const snoozed = snoozedState(settled, idle, iso(NOW), iso(NOW + 60_000));
  assert.equal(laneOf(idle, snoozed, NOW), "snoozed");

  const pinned = pinnedState(iso(NOW));
  assert.equal(laneOf(idle, pinned, NOW), "pinned");
  assert.equal(laneOf(agent({ status: "running" }), pinned, NOW), "pinned");
  assert.equal(laneOf(agent({ status: "running" }), { v: 1 }, NOW), "working");
});

test("pending requests and errors stay out of Working", () => {
  const question = agent({
    status: "running",
    pendingPermissions: [{ id: "p1", kind: "question" }],
  });
  assert.equal(pendingInputKind(question), "question");
  assert.equal(laneOf(question, { v: 1 }, NOW), "active");
  assert.equal(canSettle(question).ok, false);
  assert.equal(canSnooze(question).ok, false);

  const approval = agent({ pendingPermissions: [{ id: "p2", kind: "tool" }] });
  assert.equal(pendingInputKind(approval), "approval");

  const error = agent({ status: "error", lastError: "boom" });
  assert.equal(laneOf(error, { v: 1 }, NOW), "active");
  assert.equal(canSettle(error).ok, true);

  assert.equal(
    laneOf(agent({ status: "idle", waitingOn: 2 }), { v: 1 }, NOW),
    "working",
  );
  assert.equal(
    canSettle(agent({ status: "running" })).ok,
    false,
  );
});

test("settle holds across reading and metadata noise, opens on a new prompt or error", () => {
  const source = agent();
  const record = settledState(source, iso(NOW)).settled!;
  assert.equal(settledHolds(record, source, NOW + 1000), true);
  // Same prompt, no attention: still settled.
  assert.equal(settledHolds(record, agent({ updatedAt: iso(NOW + 9999) } as Partial<AttentionSource>), NOW), true);
  // New prompt reactivates.
  const prompt = agent({ lastUserMessageAt: iso(NOW + 2000) });
  assert.equal(settledHolds(record, prompt, NOW + 3000), false);
  // New error reactivates.
  const failed = agent({ status: "error", lastError: "boom" });
  assert.equal(settledHolds(record, failed, NOW + 3000), false);
  // A turn someone else started reactivates, while it runs and when it is done.
  const running = agent({ status: "running", activeTurn: { startedAt: iso(NOW + 2000) } });
  assert.equal(settledHolds(record, running, NOW + 3000), false);
  const answered = agent({ requiresAttention: true, attentionReason: "finished", attentionTimestamp: iso(NOW + 4000) });
  assert.equal(settledHolds(record, answered, NOW + 5000), false);
  // The answer it was settled on does not, also after it was read.
  const before = agent({ requiresAttention: true, attentionReason: "finished", attentionTimestamp: iso(NOW - 4000) });
  assert.equal(settledHolds(settledState(before, iso(NOW)).settled!, before, NOW + 5000), true);
  assert.equal(settledHolds(settledState(before, iso(NOW)).settled!, source, NOW + 5000), true);
  // A new permission request reactivates.
  const permission = agent({ pendingPermissions: [{ id: "p3", kind: "tool" }] });
  assert.equal(settledHolds(record, permission, NOW + 3000), false);
});

test("snooze wakes at its timer and early on new requests/errors/prompts, not on completion", () => {
  const source = agent({
    requiresAttention: true,
    attentionReason: "finished",
    attentionTimestamp: iso(NOW),
  });
  const state = snoozedState({ v: 1 }, source, iso(NOW), iso(NOW + 3_600_000));
  assert.equal(laneOf(source, state, NOW + 1000), "snoozed");
  // Completion/background churn does not wake it.
  assert.equal(
    laneOf(
      agent({
        requiresAttention: true,
        attentionReason: "finished",
        attentionTimestamp: iso(NOW + 5000),
        waitingOn: 0,
      }),
      state,
      NOW + 6000,
    ),
    "snoozed",
  );
  // Timer expiry wakes it.
  assert.equal(laneOf(source, state, NOW + 3_600_001), "active");
  // New approval wakes it early.
  assert.equal(
    laneOf(agent({ pendingPermissions: [{ id: "p9", kind: "tool" }] }), state, NOW + 1000),
    "active",
  );
  // Indefinite snooze still wakes on a new prompt.
  const indefinite = snoozedState({ v: 1 }, source, iso(NOW), null);
  assert.equal(laneOf(source, indefinite, NOW + 100 * 86_400_000), "snoozed");
  assert.equal(
    laneOf(agent({ lastUserMessageAt: iso(NOW + 1000) }), indefinite, NOW + 2000),
    "active",
  );
});

test("action transitions match T3 semantics", () => {
  const source = agent();
  const pinned = pinnedState(iso(NOW));
  const snoozed = snoozedState(pinned, source, iso(NOW), iso(NOW + 60_000));
  assert.equal(snoozed.pinned?.at, iso(NOW));
  assert.equal(snoozed.settled, undefined);
  const woken = wokeState(snoozed);
  assert.equal(woken.pinned?.at, iso(NOW));
  assert.equal(woken.snoozed, undefined);
  const settled = settledState(source, iso(NOW));
  assert.equal(settled.pinned, undefined);
  assert.equal(settled.snoozed, undefined);
  const restored = unsettledState(settled);
  assert.equal(restored.settled, undefined);
  const unpinned = unpinnedState(pinned);
  assert.equal(unpinned.pinned, undefined);
  const repinned = pinnedState(iso(NOW));
  assert.equal(repinned.settled, undefined);
});

test("snooze presets are sensible and sorted", () => {
  const options = snoozeOptions(NOW);
  const labels = options.map((option) => option.label);
  assert.deepEqual(labels, [
    "In 1 hour",
    "In 3 hours",
    "This evening",
    "Tomorrow",
    "Next Monday",
  ]);
  for (let i = 1; i < options.length; i += 1) {
    assert.ok(options[i]!.until >= options[i - 1]!.until);
  }
  // After 18:00 local time "This evening" is no longer offered.
  const late = new Date(NOW);
  late.setHours(19, 0, 0, 0);
  assert.equal(snoozeOptions(late.getTime()).some((option) => option.id === "evening"), false);
});

test("custom snooze validates duration and local date/time", () => {
  assert.equal(resolveCustomSnooze({ mode: "duration", amount: "2", unit: "hours" }, NOW).ok, true);
  assert.equal(resolveCustomSnooze({ mode: "duration", amount: "0", unit: "hours" }, NOW).ok, false);
  assert.equal(resolveCustomSnooze({ mode: "duration", amount: "abc", unit: "hours" }, NOW).ok, false);

  const future = new Date(NOW + 2 * 86_400_000);
  const date = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, "0")}-${String(future.getDate()).padStart(2, "0")}`;
  const time = "09:30";
  const result = resolveCustomSnooze({ mode: "datetime", date, time }, NOW);
  assert.equal(result.ok, true);
  if (result.ok) {
    const wake = new Date(result.until);
    assert.equal(wake.getHours(), 9);
    assert.equal(wake.getMinutes(), 30);
  }
  assert.equal(
    resolveCustomSnooze({ mode: "datetime", date: "2026-02-31", time: "09:00" }, NOW).ok,
    false,
  );
  assert.equal(
    resolveCustomSnooze({ mode: "datetime", date: "2020-01-01", time: "09:00" }, NOW).ok,
    false,
  );
});

test("time formatting helpers", () => {
  const start = NOW - 125_000;
  assert.equal(formatElapsed(start, NOW), "2m 05s");
  assert.equal(formatElapsed(NOW - 42_000, NOW), "42s");
  assert.equal(formatRelative(iso(NOW - 3 * 60_000), NOW), "3m");
  assert.equal(formatRelative(iso(NOW - 2 * 3_600_000), NOW), "2h");
  assert.equal(formatWakeShort(iso(NOW + 3_600_000), NOW), "in 1h");
  assert.equal(formatWakeShort(null, NOW), "indefinitely");
  assert.equal(attentionSignature(agent()).user, "2026-12-28T09:00:00.000Z");
});

test("snooze presets follow the chosen hours", () => {
  const morning = new Date(2026, 11, 28, 10).getTime();
  const at = Object.fromEntries(snoozeOptions(morning, { evening: 20, morning: 7 }).map((option) => [option.id, new Date(option.until).getHours()]));
  assert.deepEqual([at.evening, at.tomorrow, at.monday], [20, 7, 7]);
});
