import test from "node:test";
import assert from "node:assert/strict";
import type { PluginTheme } from "@getpaseo/plugin";
import { T3_THEMES } from "../shared/t3-palettes.ts";
import { isLightColor, resolveT3Theme, withPalette } from "../shared/t3-theme.ts";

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

test("other Paseo themes fall back to T3 Code without breaking colors", () => {
  const paseoDark = {
    colors: {
      surface0: "#1c1c22",
      surface1: "#24242c",
      surface2: "#2c2c36",
      border: "#3a3a45",
      foreground: "#f2f2f5",
      foregroundMuted: "#a0a0ad",
      accent: "#7c6cff",
      accentForeground: "#ffffff",
      statusSuccess: "#34d399",
      statusWarning: "#fbbf24",
      statusDanger: "#f87171",
    },
  } satisfies Pick<PluginTheme, "colors">;
  const resolved = resolveT3Theme(paseoDark);
  assert.equal(resolved.matched, false);
  assert.equal(resolved.id, "t3-code");
  assert.equal(resolved.appearance, "dark");
  assert.equal(resolved.palette.sidebar, "#000000");
  assert.equal(resolved.palette.sidebarRowHover, "#131313");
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
