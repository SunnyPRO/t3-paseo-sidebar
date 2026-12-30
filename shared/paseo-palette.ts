import type { PluginTheme } from "@getpaseo/plugin";
import { contrast, parseColor, step, toHex } from "./color.ts";
import { palette } from "./own-palettes.ts";
import { T3_THEMES, type T3Appearance, type T3Palette } from "./t3-palettes.ts";

/**
 * Paseo does not tell plugins the color of its own sidebar. For its dark themes that is this one, by
 * background and muted text. Every other theme uses its background when dark and `surface2` when
 * light, unless its author chose something else.
 */
const SIDEBARS: Readonly<Record<string, string>> = {
  "#181b1a #a1a5a4": "#141716", // Paseo
  "#18181b #a1a1aa": "#131316", // Zinc
  "#161820 #9a9db0": "#121420", // Midnight
  "#1f1f1e #ada9a5": "#1a1918", // Claude
  "#282c34 #c8ccd8": "#21252d", // Ghostty
};
/** How far Paseo's own rows stand out from its sidebar. */
const STEPS = { dark: { hover: 1.11, open: 1.245 }, light: { hover: 1.15, open: 1.35 } } as const;

/** The sidebar's colors for a theme that is not one of T3 Code's, made from what Paseo tells about it. */
export function paseoPalette(colors: PluginTheme["colors"], appearance: T3Appearance): T3Palette | null {
  const solid = (value: string, under?: string) => {
    const rgb = parseColor(value, under);
    return rgb && toHex(rgb);
  };
  const canvas = solid(colors.surface0);
  if (!canvas) return null;
  const [surface1, surface2, text, muted, accent] = [colors.surface1, colors.surface2, colors.foreground, colors.foregroundMuted, colors.accent].map((color) => solid(color, canvas));
  if (!surface1 || !surface2 || !text || !muted || !accent) return null;

  const light = appearance === "light";
  const base = T3_THEMES[0]![appearance];
  const sidebar = light ? surface2 : (SIDEBARS[`${canvas} ${muted}`] ?? canvas);
  const hover = step(sidebar, text, STEPS[appearance].hover);
  const open = step(sidebar, text, STEPS[appearance].open);
  const raised = light ? canvas : surface1;
  // Paseo's colors as they are, moved toward the text only as far as small letters need to be read.
  const readable = (value: string, spare: string, least = 4.5) => {
    let color = solid(value, sidebar) ?? spare;
    for (let i = 0; i < 40 && [sidebar, hover, open, raised].some((on) => contrast(color, on) < least); i += 1) color = step(color, text, 1.06);
    return color;
  };
  const onAccent = solid(colors.accentForeground, accent) ?? base.accentForeground;
  return {
    ...palette(base, {
      sidebar, canvas, text, label: readable(muted, muted), border: solid(colors.border, sidebar) ?? hover, hover, open, raised,
      accent, onAccent,
      info: readable(base.infoForeground, base.infoForeground), indigo: readable(base.indigo, base.indigo),
      success: readable(colors.statusSuccess, base.successForeground),
      warning: readable(colors.statusWarning, base.warningForeground),
      error: readable(colors.statusDanger, base.errorForeground),
    }),
    // White words stand on this one.
    error: base.error,
    focus: readable(accent, accent, 3),
  };
}
