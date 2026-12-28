#!/usr/bin/env python3
"""Generate shared/t3-palettes.ts from T3 Code's themePalettes.ts.

Usage: python3 scripts/generate-t3-palettes.py <themePalettes.ts> <upstream commit>

T3 Code keeps its palettes in oklch(); Paseo plugin themes are hex-only, so every
role is converted to sRGB hex. The output also carries the exact public status
colors T3 Code paints in index.css (emerald, blue, indigo, fuchsia) and the
mapping Paseo's theme contribution uses for each palette.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "shared" / "t3-palettes.ts"

BUILT_INS = {
    "T3_CHAT_THEME": ("t3-chat", "T3 Chat"),
    "GROVE_THEME": ("grove", "T3 Grove"),
    "OCEAN_THEME": ("ocean", "T3 Ocean"),
    "EMBER_THEME": ("ember", "T3 Ember"),
    "IRIS_THEME": ("iris", "T3 Iris"),
}

# Roles the sidebar reads. Names match T3 Code's ThemeColorRole so the source
# remains easy to compare.
ROLES = [
    "canvas",
    "surface",
    "surfaceRaised",
    "surfaceOverlay",
    "text",
    "textMuted",
    "border",
    "input",
    "accent",
    "accentForeground",
    "secondary",
    "muted",
    "mutedForeground",
    "placeholder",
    "secondaryLabel",
    "iconMuted",
    "focus",
    "error",
    "errorForeground",
    "errorSurface",
    "warning",
    "warningForeground",
    "warningSurface",
    "update",
    "updateForeground",
    "updateSurface",
    "accentSurface",
    "accentSurfaceForeground",
    "messageSurface",
    "messageForeground",
    "messageAction",
    "messageActionForeground",
    "messageActionHover",
    "searchMatchBackground",
    "searchMatchForeground",
    "codeBackground",
    "codeForeground",
    "sidebar",
    "sidebarForeground",
    "sidebarMutedForeground",
    "sidebarControlSurface",
    "sidebarRowHover",
    "sidebarRowActive",
    "sidebarRowSelected",
    "sidebarBorder",
]

# Tailwind v4 public colors T3 Code paints directly in index.css. These are not
# part of ThemeDefinition, so they are identical in every T3 theme.
TAILWIND = {
    # oklch(L C H) values from tailwindcss/theme.css
    "emerald400": (0.765, 0.177, 163.223),
    "emerald500": (0.696, 0.170, 162.480),
    "emerald700": (0.508, 0.150, 162.600),
    "blue400": (0.707, 0.165, 254.624),
    "blue500": (0.623, 0.214, 259.815),
    "blue700": (0.488, 0.243, 264.376),
    "indigo300": (0.785, 0.115, 274.713),
    "indigo600": (0.511, 0.262, 276.966),
    "fuchsia300": (0.833, 0.145, 321.434),
    "fuchsia600": (0.591, 0.249, 322.209),
}

STATUS = {
    "light": {
        "success": "emerald500",
        "successForeground": "emerald700",
        "info": "blue500",
        "infoForeground": "blue700",
        "indigo": "indigo600",
        "guestForeground": "fuchsia600",
    },
    "dark": {
        "success": "emerald500",
        "successForeground": "emerald400",
        "info": "blue500",
        "infoForeground": "blue400",
        "indigo": "indigo300",
        "guestForeground": "fuchsia300",
    },
}


def linear_to_srgb(channel: float) -> int:
    channel = min(max(channel, 0.0), 1.0)
    if channel <= 0.0031308:
        encoded = 12.92 * channel
    else:
        encoded = 1.055 * channel ** (1 / 2.4) - 0.055
    return round(encoded * 255)


def oklch_to_hex(lightness: float, chroma: float, hue: float) -> str:
    a = chroma * math.cos(math.radians(hue))
    b = chroma * math.sin(math.radians(hue))
    long_ = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
    medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
    short = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3
    red = 4.0767416621 * long_ - 3.3077115913 * medium + 0.2309699292 * short
    green = -1.2684380046 * long_ + 2.6097574011 * medium - 0.3413193965 * short
    blue = -0.0041960863 * long_ - 0.7034186147 * medium + 1.7076150703 * short
    return "#" + "".join(f"{linear_to_srgb(channel):02x}" for channel in (red, green, blue))


def to_hex(css: str) -> str:
    css = css.strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", css):
        return css.lower()
    match = re.fullmatch(r"oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)|oklch\(([01]) 0 0\)", css)
    if not match:
        raise ValueError(f"Unsupported color: {css}")
    if match[4] is not None:
        return oklch_to_hex(float(match[4]), 0.0, 0.0)
    return oklch_to_hex(float(match[1]), float(match[2]), float(match[3]))


def block(source: str, opening: str) -> str:
    match = re.search(opening, source)
    if not match:
        raise ValueError(f"Not found in T3 source: {opening}")
    depth = 1
    for index in range(match.end(), len(source)):
        depth += {"{": 1, "}": -1}.get(source[index], 0)
        if depth == 0:
            return source[match.end() : index]
    raise ValueError(f"Unclosed block: {opening}")


def colors_in(block_text: str) -> dict[str, str]:
    return dict(re.findall(r'(\w+): "((?:#|oklch\()[^"]*)"', block_text))


def following_roles(palette: dict[str, str]) -> dict[str, str]:
    """The `followingRoles` helper in T3 Code's themePalettes.ts."""
    return {
        "chrome": palette["canvas"],
        "toolbar": palette["canvas"],
        "surface": palette["canvas"],
        "terminalBackground": palette["canvas"],
        "toolbarForeground": palette["text"],
        "toolbarControlForeground": palette["text"],
        "secondaryForeground": palette["text"],
        "accentSurfaceForeground": palette["text"],
        "messageForeground": palette["text"],
        "codeForeground": palette["text"],
        "sidebarForeground": palette["text"],
        "terminalForeground": palette["text"],
        "secondary": palette["toolbarControl"],
        "accentSurface": palette["toolbarControlHover"],
        "secondaryLabel": palette["textMuted"],
        "iconMuted": palette["textMuted"],
        "focus": palette["accent"],
        "update": palette["accent"],
        "terminalCursor": palette["accent"],
        "messageActionForeground": palette["accentForeground"],
    }


def fill(palette: dict[str, str]) -> dict[str, str]:
    return {**following_roles(palette), **palette}


def built_in(source: str, constant: str) -> tuple[str, str, dict[str, dict[str, str]]]:
    theme_id, label = BUILT_INS[constant]
    body = block(source, rf"export const {constant}: ThemeDefinition = \{{")
    if 'appearance: "light"' not in body:
        raise ValueError(f"{constant} is no longer light-first")
    tinted_light = colors_in(block(source, r"const TINTED_LIGHT = \{"))
    tinted_dark = colors_in(block(source, r"const TINTED_DARK = \{"))
    light_block = block(body, r"colors: fillPalette\(\{")
    dark_block = block(block(body, r"variants: \{"), r"dark: fillPalette\(\{")
    light = fill({**tinted_light, **colors_in(light_block)})
    dark = fill({**tinted_dark, **colors_in(dark_block)})
    return theme_id, label, {"light": light, "dark": dark}


def parse_themes(source: str) -> list[tuple[str, str, dict[str, dict[str, str]]]]:
    themes: list[tuple[str, str, dict[str, dict[str, str]]]] = [
        (
            "t3-code",
            "T3 Code",
            {
                "light": colors_in(
                    block(source, r"T3_CODE_LIGHT_THEME_COLORS: ThemeColors = \{")
                ),
                "dark": colors_in(
                    block(source, r"T3_CODE_DARK_THEME_COLORS: ThemeColors = \{")
                ),
            },
        )
    ]
    listed = re.search(r"BUILT_IN_THEMES[^=]*= \[([^\]]*)\]", source)
    constants = re.findall(r"\w+_THEME\b", listed[1]) if listed else []
    if constants != list(BUILT_INS):
        raise ValueError(f"T3 built-in themes changed: {constants}")
    themes.extend(built_in(source, constant) for constant in constants)
    return themes


def render_palette(appearance: str, raw: dict[str, str]) -> list[str]:
    lines: list[str] = []
    for role in ROLES:
        if role not in raw:
            raise ValueError(f"{appearance}: T3 palette has no {role}")
        lines.append(f'        {role}: "{to_hex(raw[role])}",')
    for name, tailwind in STATUS[appearance].items():
        lines.append(f'        {name}: "{oklch_to_hex(*TAILWIND[tailwind])}",')
    return lines


def render(themes: list[tuple[str, str, dict[str, dict[str, str]]]], commit: str) -> str:
    lines = [
        "// Generated by scripts/generate-t3-palettes.py. Do not edit.",
        "// Source: pingdotgg/t3code packages/shared/src/themePalettes.ts and index.css (MIT).",
        f"// Upstream commit: {commit}",
        "// T3 Code is copyright T3 Tools Inc. See LICENSE.upstream-t3code.",
        "",
        "export type T3Appearance = \"light\" | \"dark\";",
        "",
        "export type T3Palette = {",
        *[f"  readonly {role}: string;" for role in ROLES],
        "  readonly success: string;",
        "  readonly successForeground: string;",
        "  readonly info: string;",
        "  readonly infoForeground: string;",
        "  readonly indigo: string;",
        "  readonly guestForeground: string;",
        "};",
        "",
        "export type T3Theme = {",
        "  readonly id: \"t3-code\" | \"t3-chat\" | \"grove\" | \"ocean\" | \"ember\" | \"iris\";",
        "  readonly name: string;",
        "  readonly light: T3Palette;",
        "  readonly dark: T3Palette;",
        "};",
        "",
        "export const T3_THEMES: readonly T3Theme[] = [",
    ]
    for theme_id, label, palettes in themes:
        lines += [
            "  {",
            f"    id: {json.dumps(theme_id)},",
            f"    name: {json.dumps(label)},",
            "    light: {",
            *render_palette("light", palettes["light"]),
            "    },",
            "    dark: {",
            *render_palette("dark", palettes["dark"]),
            "    },",
            "  },",
        ]
    lines += ["] as const;", ""]
    return "\n".join(lines)


def main(argv: list[str]) -> None:
    if len(argv) != 2:
        raise SystemExit(__doc__)
    source_path, commit = argv
    themes = parse_themes(Path(source_path).read_text(encoding="utf-8"))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(render(themes, commit), encoding="utf-8", newline="\n")
    print(f"Wrote {len(themes)} themes to {OUTPUT}")


if __name__ == "__main__":
    main(sys.argv[1:])
