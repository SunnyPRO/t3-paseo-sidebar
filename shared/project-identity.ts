// Port of T3 Code's projectIdentity.ts, projectIconColors.ts and the common path of
// projectMonogram.ts (MIT, T3 Tools Inc. See LICENSE.upstream-t3code).

/** Tailwind 600 (light) and 400 (dark), in T3 Code's order: the order decides the color. */
const PROJECT_COLORS = [
  { light: "#4a5565", dark: "#99a1af" }, // gray
  { light: "#e7000b", dark: "#ff6467" }, // red
  { light: "#f54900", dark: "#ff8904" }, // orange
  { light: "#e17100", dark: "#ffb900" }, // amber
  { light: "#d08700", dark: "#fdc700" }, // yellow
  { light: "#5ea500", dark: "#9ae600" }, // lime
  { light: "#00a63e", dark: "#05df72" }, // green
  { light: "#009966", dark: "#00d492" }, // emerald
  { light: "#009689", dark: "#00d5be" }, // teal
  { light: "#0092b8", dark: "#00d3f2" }, // cyan
  { light: "#0084d1", dark: "#00bcff" }, // sky
  { light: "#155dfc", dark: "#51a2ff" }, // blue
  { light: "#4f39f6", dark: "#7c86ff" }, // indigo
  { light: "#7f22fe", dark: "#a684ff" }, // violet
  { light: "#9810fa", dark: "#c27aff" }, // purple
  { light: "#c800de", dark: "#ed6aff" }, // fuchsia
  { light: "#e60076", dark: "#fb64b6" }, // pink
  { light: "#ec003f", dark: "#ff637e" }, // rose
] as const;

const SINGLE_GLYPH = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

function upperInitial(glyph: string): string {
  return Array.from(glyph.toUpperCase())[0] ?? glyph;
}

export function projectMonogram(projectName: string): string {
  const words = projectName.normalize("NFKC").trim().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  const firstWord = words[0];
  if (!firstWord) return "PR";
  const glyphs = firstWord.match(/\P{M}\p{M}*/gu) ?? [];
  const first = glyphs[0] ?? "P";
  if (SINGLE_GLYPH.test(first)) return first;
  const second =
    glyphs.slice(1).find((glyph) => /\p{N}/u.test(glyph)) ??
    (words.length > 1 ? Array.from(words[words.length - 1] ?? "")[0] : glyphs[glyphs.length - 1]) ??
    first;
  return `${upperInitial(first)}${upperInitial(second)}`;
}

export function projectColor(projectName: string, appearance: "light" | "dark"): string {
  const seed = projectName.normalize("NFKC").trim().toLowerCase() || "project";
  let index = 0;
  for (const glyph of seed) {
    index = (index * 31 + (glyph.codePointAt(0) ?? 0)) % PROJECT_COLORS.length;
  }
  return PROJECT_COLORS[index]![appearance];
}
