<!-- Merged from skill `material-3` into `design`. Original frontmatter:
name: material-3
description: Material Design 3 rules (including M3 Expressive) normalized for fw. Use for any M3 decision on color, type, shape, elevation, state, motion, adaptive layout, accessibility or component, or to check that a UI follows M3. Values come from androidx Compose material3 via aphrody m3 sync, never copied or derived from custom brand seeds.
-->
# material-3

> Material Design 3 rules (including M3 Expressive) normalized for fw. Use for any M3 decision on color, type, shape, elevation, state, motion, adaptive layout, accessibility or component, or to check that a UI follows M3. Values come from androidx Compose material3 via aphrody m3 sync, never copied or derived from custom brand seeds.


# material-3

Standing rule (`docs/agents/queue/m3-is-the-brand.md`): **Material 3 itself is the brand.** All tokens come directly from upstream `androidx` Compose `material3` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/*.kt`) and `material-components/material-web` via `aphrody m3 sync` (`--check` in CI).

## Consume, never copy

- **Generated outputs (`aphrody m3 sync`)**: CSS custom properties (`--md-sys-color-*`, `--md-sys-typescale-*`, `--md-sys-shape-*`, `--md-sys-motion-*`), Rust constants for GPUI and WGPU, Figma variables for the M3 Design Kit (`vEr6T5SQaJfMpLxjMUfD55`), and Stitch `DESIGN.md`.
- **Android / Compose**: use `androidx.compose.material3.MaterialTheme` directly with baseline `lightColorScheme()` / `darkColorScheme()` and optional device dynamic colour (`android/nowinandroid` `NiaTheme` pattern); no custom wrapper theme.
- **Dynamic colour**: use `material-foundation/material-color-utilities` only for on-device dynamic colour as defined by M3, never to generate a custom brand seed.
- **No legacy `frameworks/design/`**: the removed `frameworks/design/` and custom `aphrody-m3` seed pipelines are superseded by `aphrody m3 sync`.

## Key rules

1. Color: semantic roles only; text and icons in the container's `on-*`; `*-container` never for text; surface hierarchy via `surface-container-*` (`surface-tint` obsolete); `outline` for interactive borders, `outline-variant` for dividers.
2. Themes: light and dark baseline schemes from `androidx`, each with standard, medium and high contrast support.
3. Type: the 15 styles of the scale (display/headline/title/body/label × L/M/S) plus the 15 emphasised variants, rem units, text resizable to 200 %, Google Sans Flex + Google Sans Code from `material.aphrody.com`.
4. Shape: 10-step radius scale none (0) → full; elevation: levels 0 to 5 only, shadow only when needed.
5. States: state layer in the content color, opacities hover 0.08, focus 0.10, pressed 0.10, dragged 0.16; disabled 0.38; focus ring 3dp, offset 2dp, `secondary`.
6. Motion: springs (expressive scheme by default, standard for utilitarian UI); spatial for geometry, effects for color/opacity; cubic-bezier conversion as web fallback; `prefers-reduced-motion` respected.
7. Layout: classes compact < 600, medium 600–839, expanded 840–1199, large 1200–1599, extra-large ≥ 1600dp; margins 16dp (compact) then 24dp; 8dp grid with 4dp sub-units.
8. Accessibility: target ≥ 48 × 48dp, contrast 4.5:1 text / 3:1 large text and non-text, accessible name for every icon control, logical focus order, focus returned to the opener, mirrored RTL.
9. Components (`docs/agents/queue/real-google-sources.md`): consume real upstream forks — `material-components/material-web` or `angular/components` on web, `androidx` Compose `material3` / `android/nowinandroid` on Android, `flutter/flutter` for Flutter; GPUI/WGPU ports must be generated from or screenshot-compared against upstream renders.

## Verify before asserting

- Token values: compare generated outputs against the pinned `androidx/androidx` commit (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/*.kt`) and `material-components/material-web` via `aphrody m3 sync --check`.
- Contrast: `material-foundation/material-color-utilities`.
- Detailed web component specs and CDN endpoints: `plugins/aphrody/skills/google-design/SKILL.md`.

General Google Design principles (inclusion, AI, motion, review; ids `gd.*`): [references/material-3/references/google-design-principles.md](references/material-3/references/google-design-principles.md).
