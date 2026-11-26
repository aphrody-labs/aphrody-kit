<!-- Merged from skill `google-design` into `design`. Original frontmatter:
name: google-design
description: Authoritative Google Design / Material 3 baseline specification anchored to androidx Compose material3, material-web, android/nowinandroid, M3 Figma Design Kit (vEr6T5SQaJfMpLxjMUfD55), and Google Sans Flex across fw, GPUI, gpui-kit, Compose, and Wasm/WebGPU surfaces.
-->
# google-design

> Authoritative Google Design / Material 3 baseline specification anchored to androidx Compose material3, material-web, android/nowinandroid, M3 Figma Design Kit (vEr6T5SQaJfMpLxjMUfD55), and Google Sans Flex across fw, GPUI, gpui-kit, Compose, and Wasm/WebGPU surfaces.


# Google Design Source of Truth (`https://design.google/` & `androidx` Material 3)

Standing orders (`docs/agents/queue/m3-is-the-brand.md` and `docs/agents/queue/real-google-sources.md`): **Material 3 itself is the brand** (no custom brand colour seed, no custom Aphrody theme layer, no hand-made starter packs or showcases).

## Single Upstream Sources (Auto-Synced)

- **Tokens (`aphrody m3 sync`, `--check` in CI)**: `androidx` Compose `material3` (`compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/*.kt`: `ColorLight`, `ColorDark`, `Palette`, `TypeScale`, `Shape`, `ExpressiveMotion`, `StandardMotion`, `Elevation`, `State`) and `material-components/material-web` CSS custom property names (`--md-sys-*`).
- **Dynamic colour**: `material-foundation/material-color-utilities` only where M3 itself defines dynamic colour (device wallpaper / user seed), never as a static custom brand.
- **Typography & icons**: [*Google Sans Flex*](https://design.google/library/google-sans-flex-font) (`googlefonts/googlesans-flex`), `googlefonts/googlesans-code`, and `google/material-design-icons`, served subsetted from `material.aphrody.com`.
- **Reference implementations & Figma**: Material 3 Figma Design Kit (`vEr6T5SQaJfMpLxjMUfD55`), `android/nowinandroid` (`core/designsystem` `NiaTheme`), `android/compose-samples`, `material-components/material-web`, `angular/components`, `flutter/flutter`.
- **Code as design material** ([*Code is a Design Material*](https://design.google/library/code-is-a-design-material)): GPUI / `gpui-kit` and WGPU ports are verified by generating from upstream tokens and comparing rendered screenshots against `material-web` or Compose `MaterialTheme` renders (see [`references/google-design/references/gpui-and-egui-components.md`](references/google-design/references/gpui-and-egui-components.md)).

## Spatial vs Effects Physics Springs (`androidx` `material3` tokens)

- **Expressive spatial (`ExpressiveMotionTokens.kt`)**: `fast` damping `0.6` / stiffness `800`, `default` `0.8` / `380`, `slow` `0.8` / `200`.
- **Standard spatial (`StandardMotionTokens.kt`)**: `fast` damping `0.9` / stiffness `1400`, `default` `0.9` / `700`, `slow` `0.9` / `300`.
- **Effects (both schemes, damping `1.0`, no overshoot)**: `fast` stiffness `3800`, `default` `1600`, `slow` `800`.

## Rules

- Never consume legacy `assets/os/google_design_tokens.toml`, `crates/aphrody-m3` custom seeds, `aphrody_ui::starter_pack`, or `OpenGpuiStarterPack` (all queued for purge).
- For full web M3 rules (colour roles, type scale, shapes, breakpoints, accessibility, `material.aphrody.com` CDN usage), read `plugins/aphrody/skills/google-design/SKILL.md`.
- For closed-source Google products (Googlebook, AI Studio, Gemini apps, Drive, Search, YouTube), measure public behaviour and loading only — never copy text, media, or UI chrome from screenshots.
