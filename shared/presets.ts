import type { Preferences, Style } from "./preferences.ts";

/** What a style sets. Colors, the font and what each row lists stay as you chose them. */
const STYLE_KEYS = ["corners", "cardRows", "rowSize", "statusLook", "statusEdge", "turningMarks", "smoothStatus", "stateMotion"] as const satisfies readonly (keyof Style)[];

const T3_CODE: Style = {
  corners: "soft", cardRows: false, rowSize: "three", statusLook: "mark", statusEdge: false, turningMarks: false, smoothStatus: false, stateMotion: "pulse",
};

export const STYLES = [
  { id: "t3-code", name: "T3 Code", hint: "As T3 Code draws it.", values: T3_CODE },
  { id: "calm", name: "Calm", hint: "Nothing moves or blinks; states fade softly.", values: { ...T3_CODE, smoothStatus: true, stateMotion: "off" } },
  { id: "colorful", name: "Colorful", hint: "Round cards with a moving gradient in the color of the state.", values: { ...T3_CODE, corners: "round", cardRows: true, statusLook: "gradient-right", turningMarks: true, smoothStatus: true, stateMotion: "wave" } },
  { id: "compact", name: "Compact", hint: "One line for each chat, with a colored edge for its state.", values: { ...T3_CODE, rowSize: "one", statusEdge: true } },
] as const satisfies readonly { id: string; name: string; hint: string; values: Style }[];
export type StyleId = (typeof STYLES)[number]["id"] | "own";

const styleOf = (values: Style): Style => Object.fromEntries(STYLE_KEYS.map((key) => [key, values[key]])) as Style;

/** The style the settings amount to; "own" is a mix of yours. */
export const styleId = (values: Style): StyleId =>
  STYLES.find((style) => STYLE_KEYS.every((key) => style.values[key] === values[key]))?.id ?? "own";

/** What choosing a style changes. A mix of yours is kept, so "own" brings it back. */
export function chooseStyle(values: Preferences, id: StyleId): Partial<Preferences> {
  const current = styleId(values);
  if (id === current) return {};
  const next = id === "own" ? values.ownStyle : STYLES.find((style) => style.id === id)?.values;
  return next ? { ...next, ...(current === "own" ? { ownStyle: styleOf(values) } : {}) } : {};
}
