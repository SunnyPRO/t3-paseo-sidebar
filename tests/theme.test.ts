import test from "node:test";
import assert from "node:assert/strict";
import type { PluginTheme } from "@getpaseo/plugin";
import { T3_THEMES } from "../shared/t3-palettes.ts";
import { OWN_THEMES } from "../shared/own-palettes.ts";
import { contrast, isLightColor } from "../shared/color.ts";
import { resolveT3Theme, withPalette } from "../shared/t3-theme.ts";

function paseoThemeFor(theme: (typeof T3_THEMES)[number], appearance: "light" | "dark"): PluginTheme {
  const p = theme[appearance];
  const light = appearance === "light";
  return {
    colors: {
      // The exact contribution `matchy233/t3-themes` registers for each T3 palette.
      surface0: p.canvas,
      surface1: light ? p.surfaceRaised : p.canvas,
      surface2: light ? p.secondary : p.muted,
      border: p.border,
      foreground: p.text,
      foregroundMuted: p.mutedForeground,
      accent: light ? p.accent : p.focus,
      accentForeground: p.canvas,
      statusSuccess: "#00bc7d",
      statusWarning: "#fe9a00",
      statusDanger: "#fb2c36",
    },
  };
}

test("T3 Code palette keeps its source colors", () => {
  const code = T3_THEMES.find((theme) => theme.id === "t3-code");
  assert.ok(code);
  assert.equal(code.light.canvas, "#fcfcfc");
  assert.equal(code.light.sidebar, "#fafafa");
  assert.equal(code.light.sidebarRowHover, "#fcfcfc");
  assert.equal(code.light.sidebarRowSelected, "#ffffff");
  assert.equal(code.light.text, "#27272a");
  assert.equal(code.light.accent, "#1b4ed8");
  assert.equal(code.dark.canvas, "#0a0a0a");
  assert.equal(code.dark.sidebar, "#000000");
  assert.equal(code.dark.sidebarRowHover, "#131313");
  assert.equal(code.dark.sidebarRowActive, "#1a1b1b");
  assert.equal(code.dark.sidebarRowSelected, "#111111");
  assert.equal(code.dark.text, "#f5f5f5");
  assert.equal(code.dark.accent, "#346bf1");
  assert.equal(code.dark.sidebarForeground, "#f1f3f7");
  assert.equal(code.dark.warningForeground, "#ffb900");
  assert.equal(code.dark.errorForeground, "#ff6467");
});

test("all six T3 themes are present, each with both appearances", () => {
  assert.deepEqual(
    T3_THEMES.map((theme) => theme.id),
    ["t3-code", "t3-chat", "grove", "ocean", "ember", "iris"],
  );
  for (const theme of T3_THEMES) {
    assert.ok(isLightColor(theme.light.sidebar), `${theme.id} light sidebar`);
    assert.equal(isLightColor(theme.dark.sidebar), false, `${theme.id} dark sidebar`);
  }
});

test("resolves every T3 theme contribution back to its exact palette", () => {
  for (const theme of T3_THEMES) {
    for (const appearance of ["light", "dark"] as const) {
      const resolved = resolveT3Theme(paseoThemeFor(theme, appearance));
      assert.equal(resolved.matched, true, `${theme.id} ${appearance}`);
      assert.equal(resolved.id, theme.id);
      assert.equal(resolved.name, theme.name);
      assert.equal(resolved.appearance, appearance);
      assert.deepEqual(resolved.palette, theme[appearance]);
    }
  }
});

const darkStatus = { statusSuccess: "#6cb17b", statusWarning: "#c09664", statusDanger: "#d8847b" };
const dark = (sidebar: string, surface0: string, surface1: string, surface2: string, foregroundMuted: string, accent: string, foreground = "#fafafa", accentForeground = "#ffffff") =>
  ({ sidebar, colors: { surface0, surface1, surface2, border: "#ffffff0d", foreground, foregroundMuted, accent, accentForeground, ...darkStatus } });
/** Paseo's built-in themes, with the sidebar color it does not pass to plugins. */
const PASEO: Record<string, { sidebar: string; colors: PluginTheme["colors"] }> = {
  light: {
    sidebar: "#f4f4f5",
    colors: {
      surface0: "#ffffff", surface1: "#fafafa", surface2: "#f4f4f5", border: "#0000000f", foreground: "#1a1a1e", foregroundMuted: "#71717a",
      accent: "#20744A", accentForeground: "#ffffff", statusSuccess: "#3e704a", statusWarning: "#7b5d39", statusDanger: "#9d433b",
    },
  },
  paseo: dark("#141716", "#181B1A", "#1E2120", "#272A29", "#A1A5A4", "#20744A"),
  zinc: dark("#131316", "#18181b", "#1f1f22", "#27272a", "#a1a1aa", "#e4e4e7", "#fafafa", "#18181b"),
  midnight: dark("#121420", "#161820", "#1c1e27", "#252731", "#9a9db0", "#3b6fcf"),
  claude: dark("#1a1918", "#1f1f1e", "#262523", "#2f2d2b", "#ada9a5", "#d97757"),
  ghostty: dark("#21252d", "#282c34", "#2f333d", "#383c48", "#c8ccd8", "#3570e0"),
  nikus: dark("#222222", "#222222", "#262626", "#2f2e2c", "#9b968c", "#e1cd81", "#dad7cb", "#1e1d1b"),
};
const TEXT_ROLES = ["sidebarForeground", "secondaryLabel", "infoForeground", "successForeground", "warningForeground", "errorForeground", "indigo"] as const;
const SURFACES = ["sidebar", "sidebarRowActive", "sidebarRowHover", "surfaceRaised"] as const;

test("every other Paseo theme gives the sidebar its own colors, all readable", () => {
  for (const [name, { sidebar, colors }] of Object.entries(PASEO)) {
    const { id, matched, appearance, palette: p } = resolveT3Theme({ colors });
    assert.deepEqual([id, matched, appearance], ["paseo", false, name === "light" ? "light" : "dark"]);
    assert.equal(p.sidebar, sidebar, name);
    assert.equal(p.sidebarForeground, colors.foreground, name);
    assert.equal(p.accent, colors.accent.toLowerCase(), name);
    assert.match(p.border, /^#[0-9a-f]{6}$/, name);
    assert.equal(new Set([p.sidebar, p.sidebarRowHover, p.sidebarRowActive]).size, 3, name);
    for (const role of TEXT_ROLES) for (const surface of SURFACES) {
      assert.ok(contrast(p[role], p[surface]) >= 4.5, `${name} ${role} on ${surface}: ${contrast(p[role], p[surface]).toFixed(2)}`);
    }
    assert.ok(contrast(p.focus, p.sidebar) >= 3, `${name} focus`);
  }
});

test("a theme from another plugin gets Paseo's default sidebar, and broken colors give T3 Code's", () => {
  const colors = { ...PASEO.ghostty!.colors, foregroundMuted: "#abb2bf" };
  assert.equal(resolveT3Theme({ colors }).palette.sidebar, "#282c34");
  assert.equal(resolveT3Theme({ colors: { ...colors, surface1: "tomato" } }).palette, T3_THEMES[0]!.dark);
});

test("T3 Code's colors can still be chosen under any Paseo theme", () => {
  assert.equal(resolveT3Theme(withPalette({ colors: PASEO.paseo!.colors }, "t3-code")).palette, T3_THEMES[0]!.dark);
  assert.equal(resolveT3Theme(withPalette({ colors: PASEO.light!.colors }, "t3-code")).palette, T3_THEMES[0]!.light);
});

test("theme matching tolerates case and whitespace in host colors", () => {
  const theme = T3_THEMES.find((entry) => entry.id === "grove");
  assert.ok(theme);
  const normal = paseoThemeFor(theme, "dark");
  const noisy: Pick<PluginTheme, "colors"> = {
    colors: {
      ...normal.colors,
      surface0: ` ${normal.colors.surface0.toUpperCase()} `,
      accent: normal.colors.accent.toUpperCase(),
    },
  };
  const resolved = resolveT3Theme(noisy);
  assert.equal(resolved.matched, true);
  assert.equal(resolved.id, "grove");
});

test("a chosen palette resolves to itself on any Paseo theme, in Paseo's light or dark", () => {
  for (const appearance of ["light", "dark"] as const) {
    const base = paseoThemeFor(T3_THEMES[0]!, appearance);
    base.colors.accent = "#123456";
    for (const { id } of T3_THEMES) {
      const { id: resolved, appearance: shown, matched } = resolveT3Theme(withPalette(base, id));
      assert.deepEqual([resolved, shown, matched], [id, appearance, true]);
    }
    assert.equal(withPalette(base, "auto"), base);
  }
});

test("own themes can be chosen under any Paseo theme, and one-sided ones keep their side", () => {
  for (const { id } of OWN_THEMES) {
    for (const appearance of ["light", "dark"] as const) {
      const shown = resolveT3Theme(withPalette(paseoThemeFor(T3_THEMES[0]!, appearance), id));
      assert.deepEqual([shown.id, shown.own, shown.appearance], [id, true, id === "paper" ? "light" : id === "terminal" ? "dark" : appearance]);
    }
  }
});

test("all text of the own themes is readable on every surface it is drawn on", () => {
  for (const theme of OWN_THEMES) {
    for (const p of [theme.light, theme.dark]) {
      if (!p) continue;
      for (const role of TEXT_ROLES) {
        for (const surface of SURFACES) {
          assert.ok(contrast(p[role], p[surface]) >= 4.5, `${theme.name} ${role} on ${surface}: ${contrast(p[role], p[surface]).toFixed(2)}`);
        }
      }
    }
  }
});
