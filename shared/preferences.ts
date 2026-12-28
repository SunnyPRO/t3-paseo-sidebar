import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const AUTO_SETTLE_VALUES = ["off", "7", "14", "30"] as const;
export type AutoSettleValue = (typeof AUTO_SETTLE_VALUES)[number];

/** Per-device display preferences. They never change chats or sync writes. */
export const preferences = defineSettings({
  id: "preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    showSubagents: z.boolean().default(false),
    showBranch: z.boolean().default(true),
    /** "off" or the number of idle days after which an untouched Active chat is settled. */
    autoSettle: z.enum(AUTO_SETTLE_VALUES).default("off"),
  }),
});

export type Preferences = z.infer<typeof preferences.schema>;

export const DEFAULT_PREFERENCES: Preferences = {
  showSubagents: false,
  showBranch: true,
  autoSettle: "off",
};

export function autoSettleDays(value: AutoSettleValue): number | null {
  if (value === "off") return null;
  const days = Number(value);
  return Number.isFinite(days) && days > 0 ? days : null;
}
