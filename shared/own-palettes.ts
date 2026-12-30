import { T3_THEMES, type T3Appearance, type T3Palette } from "./t3-palettes.ts";

/** Themes of this plugin itself, not from T3 Code. One without a light or dark side looks the same under any Paseo theme. */
export type OwnTheme = { readonly id: OwnThemeId; readonly name: string } & { readonly [Side in T3Appearance]?: T3Palette };
export const OWN_THEME_IDS = ["paper", "terminal", "contrast"] as const;
export type OwnThemeId = (typeof OWN_THEME_IDS)[number];

type Colors = {
  sidebar: string; canvas: string; text: string; label: string; border: string; hover: string; open: string; raised: string;
  accent: string; onAccent: string; info: string; success: string; warning: string; error: string; indigo: string;
};

/** The full set of roles from a few colors. The text colors all have a contrast of at least 4.5 on the sidebar. */
export const palette = (base: T3Palette, c: Colors): T3Palette => ({
  ...base,
  canvas: c.canvas, surface: c.raised, surfaceRaised: c.raised, surfaceOverlay: c.raised,
  text: c.text, textMuted: c.label, border: c.border, input: c.border,
  accent: c.accent, accentForeground: c.onAccent, focus: c.accent,
  messageAction: c.accent, messageActionForeground: c.onAccent,
  secondary: c.hover, muted: c.hover, mutedForeground: c.label, placeholder: c.label, secondaryLabel: c.label, iconMuted: c.label,
  accentSurface: c.hover, accentSurfaceForeground: c.text,
  sidebar: c.sidebar, sidebarForeground: c.text, sidebarMutedForeground: c.label, sidebarControlSurface: c.hover,
  sidebarRowHover: c.hover, sidebarRowActive: c.open, sidebarRowSelected: c.open, sidebarBorder: c.border,
  error: c.error, errorForeground: c.error, warning: c.warning, warningForeground: c.warning,
  success: c.success, successForeground: c.success, info: c.info, infoForeground: c.info, indigo: c.indigo,
});

const { light, dark } = T3_THEMES[0]!;

export const OWN_THEMES: readonly OwnTheme[] = [
  {
    id: "paper",
    name: "Paper",
    light: palette(light, {
      sidebar: "#f4ecdc", canvas: "#faf5ea", text: "#2b2118", label: "#6b5a47", border: "#d9cbb2", hover: "#ede2cd", open: "#fffaf0", raised: "#fbf6ec",
      accent: "#9a3f1d", onAccent: "#ffffff", info: "#1d5688", success: "#2c682d", warning: "#8a4b00", error: "#a32a1c", indigo: "#54429c",
    }),
  },
  {
    id: "terminal",
    name: "Terminal",
    dark: palette(dark, {
      sidebar: "#000000", canvas: "#050a06", text: "#b9f8c8", label: "#62b078", border: "#12331c", hover: "#081a0d", open: "#0c2914", raised: "#06120a",
      accent: "#33ff66", onAccent: "#000000", info: "#4de1ff", success: "#33ff66", warning: "#ffd23f", error: "#ff7070", indigo: "#c9b3ff",
    }),
  },
  {
    id: "contrast",
    name: "High contrast",
    light: palette(light, {
      sidebar: "#ffffff", canvas: "#ffffff", text: "#000000", label: "#333333", border: "#000000", hover: "#e6e6e6", open: "#ffe97a", raised: "#ffffff",
      accent: "#0033cc", onAccent: "#ffffff", info: "#0033cc", success: "#00591d", warning: "#7a3d00", error: "#b00000", indigo: "#4a00b4",
    }),
    dark: palette(dark, {
      sidebar: "#000000", canvas: "#000000", text: "#ffffff", label: "#dadada", border: "#ffffff", hover: "#262626", open: "#0a3a80", raised: "#000000",
      accent: "#6cc5ff", onAccent: "#000000", info: "#6cc5ff", success: "#4dff88", warning: "#ffd500", error: "#ff9a9a", indigo: "#d0bfff",
    }),
  },
];
