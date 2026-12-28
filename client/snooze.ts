import { createContext } from "react";
import type { SnoozeHours } from "../shared/state";

/** The hours chosen in settings for "This evening" and the morning presets. */
export const SnoozeContext = createContext<SnoozeHours>({ evening: 18, morning: 9 });
