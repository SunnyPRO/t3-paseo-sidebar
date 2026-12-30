import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { OWN_THEME_IDS } from "./own-palettes.ts";

export const AUTO_SETTLE_VALUES = ["off", "3", "7", "14", "30"] as const;
export type AutoSettleValue = (typeof AUTO_SETTLE_VALUES)[number];

/** How a row shows that its chat just changed state. */
export const STATE_MOTION_VALUES = ["off", "blink", "pulse", "wave"] as const;
export type StateMotion = (typeof STATE_MOTION_VALUES)[number];

/** "auto" follows Paseo's theme; the others are the ids in T3_THEMES and OWN_THEMES. */
export const PALETTE_VALUES = ["auto", "t3-code", "t3-chat", "grove", "ocean", "ember", "iris", ...OWN_THEME_IDS] as const;

export const CORNER_VALUES = ["square", "soft", "round"] as const;
export type Corners = (typeof CORNER_VALUES)[number];

export const EVENING_VALUES = ["17", "18", "19", "20", "21"] as const;
export const MORNING_VALUES = ["6", "7", "8", "9", "10"] as const;

/** How tall a chat's row is. T3 Code's cards have three lines. */
export const ROW_SIZE_VALUES = ["three", "two", "one"] as const;

/** How a row shows its chat's status: T3 Code's small mark, the row's color, a gradient, or a large mark cut by the edge. */
export const STATUS_LOOK_VALUES = ["mark", "row", "gradient-right", "gradient-left", "large-right", "large-left"] as const;
export type StatusLook = (typeof STATUS_LOOK_VALUES)[number];

/** What a style chooses in one go; see presets.ts. */
const style = z.object({
  corners: z.enum(CORNER_VALUES),
  cardRows: z.boolean(),
  rowSize: z.enum(ROW_SIZE_VALUES),
  statusLook: z.enum(STATUS_LOOK_VALUES),
  statusEdge: z.boolean(),
  turningMarks: z.boolean(),
  smoothStatus: z.boolean(),
  stateMotion: z.enum(STATE_MOTION_VALUES),
});
export type Style = z.infer<typeof style>;

/** Per-device display preferences. */
export const preferences = defineSettings({
  id: "preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    showSubagents: z.boolean().default(false),
    showBackgroundTasks: z.boolean().default(false),
    showBranch: z.boolean().default(true),
    showMachine: z.boolean().default(true),
    /** Lines added and removed. */
    showChanges: z.boolean().default(true),
    /** Commits to push or pull, and the dot for uncommitted work. */
    showCommits: z.boolean().default(true),
    showLabels: z.boolean().default(true),
    showPullRequest: z.boolean().default(true),
    /** Running subagents and the Ultracode mark. */
    showAgents: z.boolean().default(true),
    /** Off lists working chats among the active ones, as T3 Code can. */
    workingSection: z.boolean().default(true),
    rowSize: z.enum(ROW_SIZE_VALUES).default("three"),
    detailsCard: z.boolean().default(true),
    /** Phones: a tap on a pinned chat's pin unpins it, instead of opening the chat. */
    tapToUnpin: z.boolean().default(false),
    palette: z.enum(PALETTE_VALUES).default("auto"),
    corners: z.enum(CORNER_VALUES).default("soft"),
    /** Each chat on a card of its own instead of flat on the sidebar. */
    cardRows: z.boolean().default(false),
    /** A colored edge says what state a chat is in. */
    statusEdge: z.boolean().default(false),
    roundedFont: z.boolean().default(false),
    /** T3 Code's Labs setting "Thread groups". Off lists every chat on its own. */
    threadGroups: z.boolean().default(true),
    /** Everything open in one workspace lists as a group: its chats, terminals and other tabs. */
    workspaceGroups: z.boolean().default(false),
    /** The same, but inside the workspace's first chat instead of under a heading. Goes before `workspaceGroups`. */
    workspaceChats: z.boolean().default(false),
    /** A button beside the search that leaves only the chats waiting for you. */
    needsYouButton: z.boolean().default(false),
    /** T3 Code's folder view: active chats listed under expandable project headings. */
    groupByProject: z.boolean().default(false),
    /** The marks of working chats turn. Off keeps them still, as T3 Code does. */
    turningMarks: z.boolean().default(false),
    statusLook: z.enum(STATUS_LOOK_VALUES).default("mark"),
    /** Marks move smoothly and one state fades into the next. Off moves in steps and switches at once. */
    smoothStatus: z.boolean().default(false),
    stateMotion: z.enum(STATE_MOTION_VALUES).default("pulse"),
    /** Your own mix, kept while one of the ready styles is chosen. */
    ownStyle: style.nullable().default(null),
    snoozeEvening: z.enum(EVENING_VALUES).default("18"),
    snoozeMorning: z.enum(MORNING_VALUES).default("9"),
    /** "off" or the number of idle days after which an untouched Active chat is settled. */
    autoSettle: z.enum(AUTO_SETTLE_VALUES).default("off"),
    /** Idle chats with an open pull request stay. */
    keepWithPullRequest: z.boolean().default(false),
    settleOnMerge: z.boolean().default(false),
  }),
});

export type Preferences = z.infer<typeof preferences.schema>;

export const DEFAULT_PREFERENCES: Preferences = preferences.schema.parse({});

/** What is open in the sidebar. The browser keeps this itself; phone apps need a place for it. */
export const viewState = defineSettings({
  id: "view-state",
  scope: "device",
  version: 1,
  schema: z.object({
    collapsed: z
      .object({ working: z.boolean(), snoozed: z.boolean(), settled: z.boolean() })
      .default({ working: false, snoozed: true, settled: true }),
    toggledGroups: z.array(z.string()).default([]),
  }),
});

export function autoSettleDays(value: AutoSettleValue): number | null {
  if (value === "off") return null;
  const days = Number(value);
  return Number.isFinite(days) && days > 0 ? days : null;
}
