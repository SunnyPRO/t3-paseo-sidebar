import type { PluginTheme } from "@getpaseo/plugin";
import {
  T3_THEMES,
  type T3Appearance,
  type T3Palette,
} from "./t3-palettes.ts";

export type ResolvedT3Theme = {
  id: string;
  name: string;
  appearance: T3Appearance;
  palette: T3Palette;
  /** True when the app's active theme resolves to one of T3 Code's six palettes. */
  matched: boolean;
};

export function parseColor(value: string): { r: number; g: number; b: number } | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const raw = hex[1]!;
    const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
    };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value.trim());
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  return null;
}

export function isLightColor(value: string): boolean {
  const rgb = parseColor(value);
  if (!rgb) return false;
  return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000 > 140;
}

function sameColor(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Paseo plugin themes only carry eleven tokens. These are the values a T3 Code theme
 * contribution produces for them (see matchy233/t3-themes's palette mapping and Paseo's
 * buildPluginTheme). Matching all of them identifies the active T3 palette without a
 * non-standard host API.
 */
export function matchesPaseoTheme(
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
  const chosen = T3_THEMES.find((candidate) => candidate.id === id);
  if (!chosen) return theme;
  const light = isLightColor(theme.colors.surface0);
  const p = light ? chosen.light : chosen.dark;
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
 * Resolve the exact T3 Code palette behind the host theme. When a T3 theme is active this
 * recovers the full role set Paseo's PluginTheme omits (sidebar whites, warning/error roles,
 * secondary label). Otherwise it falls back to T3 Code's own light or dark palette so the
 * sidebar still reads as T3 Code under any Paseo theme.
 */
export function resolveT3Theme(theme: Pick<PluginTheme, "colors">): ResolvedT3Theme {
  const colors = theme.colors;
  const appearance: T3Appearance = isLightColor(colors.surface0) ? "light" : "dark";
  for (const candidate of T3_THEMES) {
    const palette = candidate[appearance];
    if (matchesPaseoTheme(colors, palette, appearance)) {
      return { id: candidate.id, name: candidate.name, appearance, palette, matched: true };
    }
  }
  const fallback = T3_THEMES[0]!;
  return {
    id: fallback.id,
    name: fallback.name,
    appearance,
    palette: fallback[appearance],
    matched: false,
  };
}
