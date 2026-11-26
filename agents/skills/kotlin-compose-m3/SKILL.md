---
name: kotlin-compose-m3
description: "Compose Material 3 1.5.0 stable (Expressive), Jetpack Compose 1.13 (BOM 2026.11.01), pure WGPU/WGSL M3 renderer, Android CLI, official Android skills, Kotlin LSP"
---
> , and Tree-sitter Kotlin for fw and aphrody-labs.


# Kotlin, Compose Material 3 1.5.0 & Pure WGPU Toolkit

## 1. Verified Stack (Nov 2026)

- **Compose BOM**: `androidx.compose:compose-bom:2026.11.01` (requires Kotlin `2.2+`, `compileSdk 37.1`)
- **Material 3**: `androidx.compose.material3:material3:1.5.0`, `material3-ripple:1.5.0`, `material3-window-size-class:1.5.0`, `material3-adaptive-navigation-suite:1.5.0`, `androidx.compose.material3.adaptive:adaptive:1.3.0`
- **Target**: Android library on androidx material3 (the only target of 1.5.0). No stable Compose Multiplatform port is based on 1.5.0 (CMP `1.12.2` ships material3 `1.12.0-alpha03` = androidx `1.5.0-alpha22`; `1.13.0-rc01` = androidx `1.5.0-rc01`).
- **Theme (standing rule: `docs/agents/queue/m3-is-the-brand.md`)**: Material 3 itself is the brand. Use `androidx.compose.material3.MaterialTheme` directly with baseline `lightColorScheme()` / `darkColorScheme()` and optional device dynamic colour (as in `android/nowinandroid` `core/designsystem` `NiaTheme`). Do not add custom brand seeds or wrapper theme layers (legacy `com.aphrody:aphrody-theme` / `AphrodyExpressiveTheme` are deprecated and queued for purge).
- **Aphrody Labs Libraries** (`kotlin/`, Gradle):
  - `com.aphrody.fw:aphrody-core:<product.toml version>`
  - `com.aphrody.fw:aphrody-material3:<product.toml version>`
  - `com.aphrody.fw:aphrody-rust-ffi:<product.toml version>`
- **Gate**: `bun tools/kotlin-check.ts` (Gradle and cargo run on the build host).
- **Pure WGPU / WGSL M3 1.5.0**: `aphrody/assets/shaders/m3_expressive.wgsl` + `crates/aphrody-wayland-wgpu/src/m3_expressive.rs` (35 `MaterialShapes` SDFs, morphing, wavy linear/circular progress, inset focus rings, progressive blur, Liquid/Frosted Glass `kind=7`).

## 2. Installed CLI, LSP, Skills & AST Tools

- **Android CLI**: `android --version` (`1.1.16919734`), `android preview`, `android build`, `android docs`, `android skills update --all`
- **Kotlin LSP**: `%LOCALAPPDATA%\kotlin-lsp\bin\intellij-server.exe --stdio` (`v271.2085.0`)
- **Tree-sitter Kotlin**: `tree-sitter-kotlin-ng 1.1.0` embedded in `native/aphrody-abi` (`aphrody_parse_summary("kotlin", ...)`, `aphrody_ast_symbols("kt", ...)`)

## 3. Compose Material 3 1.5.0 Best Practices

1. Never add `androidx.compose.material` (Material 2 is deprecated).
2. Use stateful `Slider(state = remember { SliderState(...) }, onValueChange = { ... })` and `RangeSliderState(startValue, endValue)`.
3. Set brand typography globally via `Typography(fontFamily = brandFont)`.
4. Use `Text(color = ColorProducer { ... })` for animated text colors without recomposition.
5. Prefer `MaterialTheme.motionScheme` over deprecated `LocalMotionScheme` and `material3-ripple:1.5.0` inset focus rings for keyboard accessibility.
6. Wrap UI directly in `MaterialTheme` (baseline `lightColorScheme()` / `darkColorScheme()`, plus device dynamic colour when enabled, following `android/nowinandroid` `NiaTheme`); read `MaterialTheme.colorScheme` / `shapes` / `motionScheme`, never literal colours or custom brand seeds. Verify contrast (`>= 4.5:1` WCAG AA) via the `androidx` baseline roles or `material-color-utilities`.
7. Never build hand-made M3 showcase apps; test and reference upstream `android/nowinandroid`, `android/compose-samples`, and `androidx` Compose `material3` directly (`docs/agents/queue/real-google-sources.md`). For parametric exploration of complex components (time pickers, scroll fields, toolbars, tabs), constrain inner radii/padding (`AphrodyParametricStudio.kt` / `M3ParametricConfig`) using synced M3 baseline tokens only.
