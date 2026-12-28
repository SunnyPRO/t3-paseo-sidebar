import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const AUTO_SETTLE_VALUES = ["off", "3", "7", "14", "30"] as const;
export type AutoSettleValue = (typeof AUTO_SETTLE_VALUES)[number];

/** How a row shows that its chat just changed state. */
export const STATE_MOTION_VALUES = ["off", "blink", "pulse", "wave"] as const;
export type StateMotion = (typeof STATE_MOTION_VALUES)[number];

/** "auto" follows Paseo's theme; the others are the ids in T3_THEMES. */
export const PALETTE_VALUES = ["auto", "t3-code", "t3-chat", "grove", "ocean", "ember", "iris"] as const;
export type PaletteChoice = (typeof PALETTE_VALUES)[number];

export const EVENING_VALUES = ["17", "18", "19", "20", "21"] as const;
export const MORNING_VALUES = ["6", "7", "8", "9", "10"] as const;

/** How tall a chat's row is. T3 Code's cards have three lines. */
export const ROW_SIZE_VALUES = ["three", "two", "one"] as const;
export type RowSize = (typeof ROW_SIZE_VALUES)[number];

/** Per-device display preferences. */
export const preferences = defineSettings({
  id: "preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    showSubagents: z.boolean().default(false),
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
    palette: z.enum(PALETTE_VALUES).default("auto"),
    /** T3 Code's Labs setting "Thread groups". Off lists every chat on its own. */
    threadGroups: z.boolean().default(true),
    /** T3 Code's folder view: active chats listed under expandable project headings. */
    groupByProject: z.boolean().default(false),
    stateMotion: z.enum(STATE_MOTION_VALUES).default("pulse"),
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
