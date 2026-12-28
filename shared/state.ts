/**
 * Pure state, lane and snooze logic for T3 Paseo Sidebar.
 *
 * The state lives in each chat's own Paseo agent metadata, so settle / snooze / pin
 * choices follow the chat across devices and hosts without a central server. The
 * stored signatures are the same stable Paseo markers used by Paseo's own attention
 * flags, never `updatedAt`, so a metadata write or rename cannot revive a settled chat.
 */

export const STATE_KEY = "t3-sidebar.state";
/** Why a chat was settled by itself, so one you bring back is not settled again for the same reason. */
export const AUTO_KEY = "t3-sidebar.auto";
export const LEGACY_SETTLED_KEY = "thread-inbox.settled";
export const STATE_VERSION = 1 as const;

export type AttentionSignature = {
  /** `<reason>@<attentionTimestamp>` while Paseo raises attention, else null. */
  attention: string | null;
  /** Pending permission request ids, sorted. */
  permissions: string[];
  /** `lastUserMessageAt`: moves only when a prompt starts a new task. */
  user: string | null;
  /** Error text while the agent is in error, else null. */
  error: string | null;
};

export type SettledRecord = {
  at: string;
  sig: AttentionSignature;
};

export type SnoozedRecord = {
  at: string;
  /** Absolute ISO wake time, or null for an indefinite snooze. */
  until: string | null;
  sig: AttentionSignature;
};

export type PinnedRecord = {
  at: string;
};

export type ThreadState = {
  v: typeof STATE_VERSION;
  settled?: SettledRecord;
  snoozed?: SnoozedRecord;
  pinned?: PinnedRecord;
};

/** The snapshot fields the lanes read. Everything else is presentation. */
export type AttentionSource = {
  status: string;
  requiresAttention?: boolean | null;
  attentionReason?: string | null;
  attentionTimestamp?: string | null;
  pendingPermissions?: readonly { id?: unknown; kind?: unknown }[] | null;
  lastUserMessageAt?: string | null;
  createdAt?: string | null;
  waitingOn?: number | null;
  backgroundWork?: { count?: number | null; runningCount?: number | null } | null;
  /** Workflows and provider subagents that run in this chat. Added by the sidebar, see `subagents.ts`. */
  subagentWork?: { count: number; more: boolean } | null;
  lastError?: string | null;
  activeTurn?: { startedAt?: string | null } | null;
};

export type Lane = "pinned" | "active" | "working" | "snoozed" | "settled";
export type InputKind = "question" | "approval";
export type NewEvent = "permission" | "error" | "prompt";

export type ActionCheck = { ok: true } | { ok: false; reason: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asIsoString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

function parseSignature(value: unknown): AttentionSignature | null {
  if (!isObject(value)) return null;
  const attention =
    value.attention === null || typeof value.attention === "string" ? value.attention : undefined;
  const user = value.user === null || typeof value.user === "string" ? value.user : undefined;
  const error = value.error === null || typeof value.error === "string" ? value.error : undefined;
  const permissions =
    Array.isArray(value.permissions) && value.permissions.every((entry) => typeof entry === "string")
      ? [...(value.permissions as string[])].sort()
      : undefined;
  if (attention === undefined || user === undefined || error === undefined || permissions === undefined) {
    return null;
  }
  return { attention, permissions, user, error };
}

/** Parse metadata defensively. Corrupt or partial records are ignored, never fatal. */
export function parseState(metadata?: Readonly<Record<string, unknown>> | null): ThreadState {
  const state: ThreadState = { v: STATE_VERSION };
  const raw = metadata?.[STATE_KEY];
  if (!isObject(raw)) return state;

  if (isObject(raw.settled)) {
    const at = asIsoString(raw.settled.at);
    const sig = parseSignature(raw.settled.sig);
    if (at && sig) state.settled = { at, sig };
  }
  if (isObject(raw.snoozed)) {
    const at = asIsoString(raw.snoozed.at);
    const sig = parseSignature(raw.snoozed.sig);
    const until = raw.snoozed.until === null ? null : asIsoString(raw.snoozed.until);
    if (at && sig && (raw.snoozed.until === null || until !== null)) {
      state.snoozed = { at, until, sig };
    }
  }
  if (isObject(raw.pinned)) {
    const at = asIsoString(raw.pinned.at);
    if (at) state.pinned = { at };
  }
  return state;
}

export function hasLegacySettled(metadata?: Readonly<Record<string, unknown>> | null): boolean {
  return metadata?.[LEGACY_SETTLED_KEY] === true;
}

export function isEmptyState(state: ThreadState): boolean {
  return !state.settled && !state.snoozed && !state.pinned;
}

function cleanState(state: ThreadState): ThreadState {
  const next: ThreadState = { v: STATE_VERSION };
  if (state.settled) next.settled = state.settled;
  if (state.snoozed) next.snoozed = state.snoozed;
  if (state.pinned) next.pinned = state.pinned;
  return next;
}

/**
 * Metadata patch for `agents.ref(...).setMetadata`. An empty state removes our key; the
 * legacy key is cleared once the new state is written.
 */
export function statePatch(
  state: ThreadState,
  options: { clearLegacy?: boolean } = {},
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    [STATE_KEY]: isEmptyState(state) ? null : cleanState(state),
  };
  if (options.clearLegacy !== false) patch[LEGACY_SETTLED_KEY] = null;
  return patch;
}

/** Pending user input, if any. Plans and questions read as "Needs input"; tools as "Approval". */
export function pendingInputKind(agent: AttentionSource): InputKind | null {
  const pending = Array.isArray(agent.pendingPermissions) ? agent.pendingPermissions : [];
  if (pending.some((request) => request.kind === "question" || request.kind === "plan")) {
    return "question";
  }
  if (pending.length > 0) return "approval";
  if (agent.attentionReason === "permission") return "approval";
  return null;
}

export function isError(agent: AttentionSource): boolean {
  return agent.status === "error" || agent.attentionReason === "error";
}

/** Background work, workflows or subagents the agent is currently waiting on. */
export function waitingCount(agent: AttentionSource): number {
  const subagents = agent.subagentWork?.count ?? 0;
  if (typeof agent.waitingOn === "number" && agent.waitingOn > 0) return agent.waitingOn + subagents;
  const background = agent.backgroundWork;
  return (background?.runningCount ?? background?.count ?? 0) + subagents;
}

export function isWaiting(agent: AttentionSource): boolean {
  return waitingCount(agent) > 0 && agent.status !== "running" && agent.status !== "initializing";
}

/** A turn is in flight or the agent is waiting on work it started. */
export function isBusy(agent: AttentionSource): boolean {
  return (
    agent.status === "running" ||
    agent.status === "initializing" ||
    waitingCount(agent) > 0
  );
}

/** Working threads are busy without an error or a pending request to the user. */
export function isWorkingState(agent: AttentionSource): boolean {
  return isBusy(agent) && !isError(agent) && pendingInputKind(agent) === null;
}

export function attentionSignature(agent: AttentionSource): AttentionSignature {
  const pending = Array.isArray(agent.pendingPermissions) ? agent.pendingPermissions : [];
  const permissions = pending
    .map((request) => (typeof request.id === "string" ? request.id : ""))
    .filter((id) => id.length > 0)
    .sort();
  const attention = agent.requiresAttention
    ? `${agent.attentionReason ?? "attention"}@${agent.attentionTimestamp ?? "?"}`
    : null;
  const user = typeof agent.lastUserMessageAt === "string" ? agent.lastUserMessageAt : null;
  const error =
    agent.status === "error"
      ? (typeof agent.lastError === "string" && agent.lastError.trim()) || "error"
      : null;
  return { attention, permissions, user, error };
}

function hasPendingPermissionOrError(agent: AttentionSource): boolean {
  const pending = Array.isArray(agent.pendingPermissions) ? agent.pendingPermissions : [];
  return (
    pending.length > 0 ||
    agent.attentionReason === "permission" ||
    agent.status === "error" ||
    agent.attentionReason === "error"
  );
}

function isNewerTimestamp(stored: string | null, current: string | null): boolean {
  if (current === null) return false;
  if (stored === null) return true;
  const currentMs = Date.parse(current);
  const storedMs = Date.parse(stored);
  if (Number.isFinite(currentMs) && Number.isFinite(storedMs)) return currentMs > storedMs;
  return current !== stored;
}

/**
 * The most important event in `current` that `stored` did not contain. Ordinary status
 * refreshes, renames, metadata writes, reads and completed background work are not events.
 * A newer user prompt is an event; heartbeats and scheduled turns do not move it.
 */
export function newEventSince(
  stored: AttentionSignature,
  current: AttentionSignature,
): NewEvent | null {
  if (current.permissions.some((id) => !stored.permissions.includes(id))) return "permission";
  const newAttention = current.attention !== null && current.attention !== stored.attention;
  if (newAttention && current.attention?.startsWith("permission@")) return "permission";
  if (newAttention && current.attention?.startsWith("error@")) return "error";
  if (current.error !== null && current.error !== stored.error) return "error";
  if (isNewerTimestamp(stored.user, current.user)) return "prompt";
  return null;
}

/**
 * A turn that began or ended after the settle, whoever started it: you, another agent or a
 * schedule. Settling is refused while a turn runs, so a running one without a time is new too.
 */
export function turnSinceSettled(record: SettledRecord, agent: AttentionSource): boolean {
  if (agent.status === "running" || agent.status === "initializing") {
    const startedAt = agent.activeTurn?.startedAt ?? null;
    return startedAt === null || isNewerTimestamp(record.at, startedAt);
  }
  return agent.attentionReason === "finished" && isNewerTimestamp(record.at, agent.attentionTimestamp ?? null);
}

/**
 * A settle holds until a new turn, a new permission request, an error or a new prompt arrives,
 * as in T3 Code. If it
 * was made on a pending request, it stops covering once that request is gone and the agent
 * is idle again, so the result that follows still reaches the inbox.
 */
export function settledHolds(
  record: SettledRecord,
  agent: AttentionSource,
  _now?: number,
): boolean {
  if (
    record.sig.permissions.length > 0 &&
    !isBusy(agent) &&
    !hasPendingPermissionOrError(agent)
  ) {
    return false;
  }
  return !turnSinceSettled(record, agent) && newEventSince(record.sig, attentionSignature(agent)) === null;
}

/**
 * A snooze holds until its wake time and wakes early only on a new request for the user,
 * an error or a new prompt. Completed background work does not end it.
 */
export function snoozedHolds(record: SnoozedRecord, agent: AttentionSource, now: number): boolean {
  if (record.until !== null) {
    const until = Date.parse(record.until);
    if (!Number.isFinite(until) || until <= now) return false;
  }
  return newEventSince(record.sig, attentionSignature(agent)) === null;
}

/**
 * Where a chat belongs right now. Mirrors T3 Code's partition precedence:
 * snoozed > settled > pinned > working > active. Pending requests and errors live in
 * Active (or Pinned when pinned) rather than being hidden inside Working.
 */
export function laneOf(agent: AttentionSource, state: ThreadState, now: number): Lane {
  if (state.snoozed && snoozedHolds(state.snoozed, agent, now)) return "snoozed";
  if (state.settled && settledHolds(state.settled, agent, now)) return "settled";
  if (state.pinned) return "pinned";
  if (isWorkingState(agent)) return "working";
  return "active";
}

/** Whether a chat currently needs the user, for badges and visual emphasis. */
export function needsAttention(agent: AttentionSource): boolean {
  return pendingInputKind(agent) !== null || isError(agent) || !!agent.requiresAttention;
}

export function makeSettledRecord(agent: AttentionSource, at: string): SettledRecord {
  return { at, sig: attentionSignature(agent) };
}

export function makeSnoozedRecord(
  agent: AttentionSource,
  at: string,
  until: string | null,
): SnoozedRecord {
  return { at, until, sig: attentionSignature(agent) };
}

/** T3 Code settle: parks the chat, unpins it and clears any snooze. */
export function settledState(agent: AttentionSource, at: string): ThreadState {
  return { v: STATE_VERSION, settled: makeSettledRecord(agent, at) };
}

/** Snoozing clears a settle but keeps a pin; a snoozed pinned chat returns to Pinned. */
export function snoozedState(
  state: ThreadState,
  agent: AttentionSource,
  at: string,
  until: string | null,
): ThreadState {
  return {
    v: STATE_VERSION,
    ...(state.pinned ? { pinned: state.pinned } : {}),
    snoozed: makeSnoozedRecord(agent, at, until),
  };
}

export function wokeState(state: ThreadState): ThreadState {
  const next: ThreadState = { v: STATE_VERSION };
  if (state.pinned) next.pinned = state.pinned;
  return next;
}

export function unsettledState(state: ThreadState): ThreadState {
  const next: ThreadState = { v: STATE_VERSION };
  if (state.snoozed) next.snoozed = state.snoozed;
  if (state.pinned) next.pinned = state.pinned;
  return next;
}

/** Pinning promotes a settled or snoozed chat back to Pinned, as T3 Code's pin does. */
export function pinnedState(at: string): ThreadState {
  return { v: STATE_VERSION, pinned: { at } };
}

export function unpinnedState(state: ThreadState): ThreadState {
  const next: ThreadState = { v: STATE_VERSION };
  if (state.settled) next.settled = state.settled;
  if (state.snoozed) next.snoozed = state.snoozed;
  return next;
}

export function canSettle(agent: AttentionSource): ActionCheck {
  if (pendingInputKind(agent) !== null) {
    return { ok: false, reason: "Answer the pending request before settling." };
  }
  if (isBusy(agent)) {
    return { ok: false, reason: "Stop the chat before settling." };
  }
  return { ok: true };
}

export function canSnooze(agent: AttentionSource): ActionCheck {
  if (pendingInputKind(agent) !== null) {
    return { ok: false, reason: "Answer the pending request before snoozing." };
  }
  return { ok: true };
}

export function canPin(_agent: AttentionSource): ActionCheck {
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Snooze times and formatting
// ---------------------------------------------------------------------------

export const HOUR_MS = 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export type SnoozePresetId = "hour" | "three" | "evening" | "tomorrow" | "monday";

export type SnoozeOption = {
  id: SnoozePresetId;
  label: string;
  until: number;
  /** Local clock time for the menu's right-hand detail, e.g. "14:20" or "Mon 09:00". */
  detail: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatClock(ms: number): string {
  const date = new Date(ms);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatWeekday(ms: number): string {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(ms).getDay()] ?? "";
}

function atLocal(now: number, daysAhead: number, hour: number, minute = 0): number {
  const date = new Date(now);
  date.setDate(date.getDate() + daysAhead);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function detailFor(until: number, now: number): string {
  const date = new Date(until);
  const base = new Date(now);
  const sameDay =
    date.getFullYear() === base.getFullYear() &&
    date.getMonth() === base.getMonth() &&
    date.getDate() === base.getDate();
  if (sameDay) return formatClock(until);
  const tomorrow = new Date(base);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow =
    date.getFullYear() === tomorrow.getFullYear() &&
    date.getMonth() === tomorrow.getMonth() &&
    date.getDate() === tomorrow.getDate();
  if (isTomorrow) return `Tomorrow ${formatClock(until)}`;
  return `${formatWeekday(until)} ${formatClock(until)}`;
}

/** Local hours for "This evening" and for the morning presets. */
export type SnoozeHours = { evening: number; morning: number };

export function snoozeOptions(now: number, hours: SnoozeHours = { evening: 18, morning: 9 }): SnoozeOption[] {
  const options: SnoozeOption[] = [];
  const add = (id: SnoozePresetId, label: string, until: number) => {
    if (until > now) options.push({ id, label, until, detail: detailFor(until, now) });
  };
  add("hour", "In 1 hour", now + HOUR_MS);
  add("three", "In 3 hours", now + 3 * HOUR_MS);
  add("evening", "This evening", atLocal(now, 0, hours.evening));
  add("tomorrow", "Tomorrow", atLocal(now, 1, hours.morning));
  const daysToMonday = (8 - new Date(now).getDay()) % 7 || 7;
  add("monday", "Next Monday", atLocal(now, daysToMonday, hours.morning));
  return options.sort((left, right) => left.until - right.until);
}

export type DurationUnit = "minutes" | "hours" | "days";

export type CustomSnoozeInput =
  | { mode: "duration"; amount: string; unit: DurationUnit }
  | { mode: "datetime"; date: string; time: string };

export type CustomSnoozeResult = { ok: true; until: number } | { ok: false; error: string };

const UNIT_MS: Record<DurationUnit, number> = {
  minutes: MINUTE_MS,
  hours: HOUR_MS,
  days: DAY_MS,
};

export function resolveCustomSnooze(input: CustomSnoozeInput, now: number): CustomSnoozeResult {
  if (input.mode === "duration") {
    const amount = Number(input.amount.trim());
    if (!input.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
      return { ok: false, error: "Enter a duration greater than zero." };
    }
    const until = now + amount * UNIT_MS[input.unit];
    if (!Number.isFinite(until) || until <= now) {
      return { ok: false, error: "Enter a valid duration." };
    }
    if (until - now > 366 * DAY_MS) {
      return { ok: false, error: "Choose a time within one year." };
    }
    return { ok: true, until };
  }

  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.date.trim());
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(input.time.trim());
  if (!dateMatch || !timeMatch) {
    return { ok: false, error: "Use YYYY-MM-DD and HH:MM." };
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return { ok: false, error: "Enter a valid date and time." };
  }
  const wake = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    wake.getFullYear() !== year ||
    wake.getMonth() !== month - 1 ||
    wake.getDate() !== day ||
    wake.getHours() !== hour ||
    wake.getMinutes() !== minute
  ) {
    return { ok: false, error: "Enter a valid date and time." };
  }
  const until = wake.getTime();
  if (until <= now) return { ok: false, error: "Choose a time in the future." };
  if (until - now > 366 * DAY_MS) return { ok: false, error: "Choose a time within one year." };
  return { ok: true, until };
}

/** Short relative age: now, 3m, 2h, 4d, 2w. */
export function formatRelative(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const diff = Math.max(0, now - at);
  if (diff < MINUTE_MS) return "now";
  const minutes = Math.floor(diff / MINUTE_MS);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** Live elapsed timer text for Working rows: 42s, 2m 05s, 1h 02m, 1d 3h. */
export function formatElapsed(startMs: number | null, now: number): string {
  if (startMs === null || !Number.isFinite(startMs)) return "";
  const seconds = Math.max(0, Math.floor((now - startMs) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${pad2(seconds % 60)}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${pad2(minutes % 60)}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

/** Remaining snooze time for a row: in 2h, in 3d, or "indefinitely". */
export function formatWakeShort(untilIso: string | null, now: number): string {
  if (untilIso === null) return "indefinitely";
  const until = Date.parse(untilIso);
  if (!Number.isFinite(until)) return "indefinitely";
  const diff = until - now;
  if (diff <= 0) return "waking";
  if (diff < HOUR_MS) return `in ${Math.max(1, Math.ceil(diff / MINUTE_MS))}m`;
  if (diff < DAY_MS) return `in ${Math.ceil(diff / HOUR_MS)}h`;
  return `in ${Math.ceil(diff / DAY_MS)}d`;
}

/** Absolute wake label for menus: Today 14:20, Tomorrow 09:00, Mon 09:00, or "Indefinitely". */
export function formatWakeLong(until: number | null, now: number): string {
  if (until === null) return "Indefinitely";
  return detailFor(until, now);
}
