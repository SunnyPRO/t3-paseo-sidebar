# Third-party notices

T3 Paseo Sidebar is an independent, unofficial Paseo plugin. It is not affiliated with or endorsed by
T3 Tools Inc., Paseo, or the authors of the projects below.

- **T3 Code** (https://github.com/pingdotgg/t3code), MIT License, copyright T3 Tools Inc.
  - `shared/t3-palettes.ts` is generated from `packages/shared/src/themePalettes.ts` and the
    public status colors in `apps/web/src/index.css` at upstream commit
    `3b87bfebe25f9d3f5ae9ea896f9503f25833e4a6`. The palette values and role names are T3 Code's.
  - Row anatomy, section headers, status labels, hover actions and motion follow the T3 Code
    sidebar components in `apps/web/src/components/sidebar/` and `apps/web/src/index.css`.
  - License text: `LICENSE.upstream-t3code`.
- **Paseo** (https://github.com/getpaseo/paseo), Apache License 2.0, copyright Mohamed Boudra.
  - The Paseo logo (`client/paseo-logo.ts`), provider icons and host UI primitives come from
    Paseo. License text: `LICENSE.paseo`.
- **bb-plugin-t3sidebar** by Michael Yong, MIT License.
  - Initial design reference for the original T3-Sidebar project. License text:
    `LICENSE.upstream`.
- **T3-Sidebar** by safouane2de-del (https://github.com/safouane2de-del/paseo-T3-Sidebar).
  - Starting point and original attribution for this plugin's sidebar integration.
- **ε⊤ Themes** by matchy233 (https://github.com/matchy233/paseo-t3-themes), MIT License.
  - Optional companion theme plugin. T3 Paseo Sidebar detects its palettes at runtime; no code from it
    is bundled. Its palette mapping was used to recognise the active T3 theme through Paseo's
    eleven-token plugin theme API.
- **Nunito** (https://github.com/googlefonts/nunito), SIL Open Font License 1.1, copyright The Nunito
  Project Authors.
  - `client/rounded-font.ts` holds its Latin, Latin Extended and Cyrillic parts for the optional rounded
    font. License text: `LICENSE.nunito`.
