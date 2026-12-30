import type { PluginTheme } from "@getpaseo/plugin";
import {
  T3_THEMES,
  type T3Appearance,
  type T3Palette,
} from "./t3-palettes.ts";
import { isLightColor } from "./color.ts";
import { OWN_THEMES } from "./own-palettes.ts";
import { paseoPalette } from "./paseo-palette.ts";

const THEMES: readonly { id: string; name: string; light?: T3Palette; dark?: T3Palette }[] = [...T3_THEMES, ...OWN_THEMES];

export type ResolvedT3Theme = {
  id: string;
  name: string;
  appearance: T3Appearance;
  palette: T3Palette;
  /** One of this plugin's own themes. */
  own: boolean;
  /** True when the app's active theme resolves to one of T3 Code's six palettes. */
  matched: boolean;
};

function sameColor(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Paseo plugin themes only carry eleven tokens. These are the values a T3 Code theme
 * contribution produces for them (see matchy233/t3-themes's palette mapping and Paseo's
 * buildPluginTheme). Matching all of them identifies the active T3 palette without a
 * non-standard host API.
 */
function matchesPaseoTheme(
  colors: PluginTheme["colors"],
  palette: T3Palette,
  appearance: T3Appearance,
): boolean {
  return (
    sameColor(colors.surface0, palette.canvas) &&
    sameColor(colors.surface1, appearance === "light" ? palette.surfaceRaised : palette.canvas) &&
    sameColor(colors.surface2, appearance === "light" ? palette.secondary : palette.muted) &&
    sameColor(colors.border, palette.border) &&
    sameColor(colors.foreground, palette.text) &&
    sameColor(colors.foregroundMuted, palette.mutedForeground) &&
    sameColor(colors.accent, appearance === "light" ? palette.accent : palette.focus)
  );
}

/** `theme` with the tokens a T3 Code palette gives them, so everything resolves to that palette. */
export function withPalette<T extends Pick<PluginTheme, "colors">>(theme: T, id: string): T {
  const chosen = THEMES.find((candidate) => candidate.id === id);
  if (!chosen) return theme;
  // A theme with only one side shows that one, whatever Paseo's own theme is.
  const light = chosen.dark === undefined || (chosen.light !== undefined && isLightColor(theme.colors.surface0));
  const p = (light ? chosen.light : chosen.dark)!;
  return {
    ...theme,
    colors: {
      ...theme.colors,
      surface0: p.canvas,
      surface1: light ? p.surfaceRaised : p.canvas,
      surface2: light ? p.secondary : p.muted,
      border: p.border,
      foreground: p.text,
      foregroundMuted: p.mutedForeground,
      accent: light ? p.accent : p.focus,
    },
  };
}

/**
 * The palette behind the host theme. When a T3 theme is active this recovers the full role set
 * Paseo's PluginTheme omits (sidebar whites, warning/error roles, secondary label). For any other
 * theme it is made from that theme's own colors.
 */
export function resolveT3Theme(theme: Pick<PluginTheme, "colors">): ResolvedT3Theme {
  const colors = theme.colors;
  const appearance: T3Appearance = isLightColor(colors.surface0) ? "light" : "dark";
  for (const candidate of THEMES) {
    const palette = candidate[appearance];
    if (palette && matchesPaseoTheme(colors, palette, appearance)) {
      return { id: candidate.id, name: candidate.name, appearance, palette, own: OWN_THEMES.some(({ id }) => id === candidate.id), matched: true };
    }
  }
  return {
    id: "paseo",
    name: "Paseo",
    appearance,
    palette: paseoPalette(colors, appearance) ?? T3_THEMES[0]![appearance],
    own: false,
    matched: false,
  };
}
