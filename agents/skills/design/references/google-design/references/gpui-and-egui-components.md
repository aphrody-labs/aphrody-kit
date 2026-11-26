# Material 3 GPUI & WGPU Component Parity Contract

Standing orders (`docs/agents/queue/m3-is-the-brand.md`, `docs/agents/queue/real-google-sources.md`): every GPUI (`gpui-kit` / `gpui-component` / `gpui_ui`) and WGPU (`crates/aphrody-wayland-wgpu`) M3 component consumes upstream `androidx` Compose `material3` baseline tokens synced via `aphrody m3 sync` and is verified against real upstream renders (`material-components/material-web` or Compose `MaterialTheme`).

## Contract Rules

1. **No custom brand seed or hardcoded literals**: read semantic M3 roles through `cx.theme()` (GPUI), generated Rust token constants (`aphrody m3 sync`), and `--md-sys-color-*` CSS custom properties on the web. Never hardcode hex values or consume legacy `assets/os/google_design_tokens.toml` / `aphrody_ui::starter_pack`.
2. **Real upstream parity, never hand-made showcases**: a GPUI or WGPU port of an M3 component counts only when generated from synced tokens and compared screenshot-to-screenshot against `material-web` or Compose `MaterialTheme` renders in light and dark mode.
3. **Accessibility**: maintain WCAG 2.2 AA contrast (`>= 4.5:1` body text, `>= 3.0:1` large text and non-text interactive boundaries), `48x48dp` minimum targets, visible focus rings, and keyboard paths across light and dark schemes.
4. **Fork discipline**: `gpui-base` and `gpui-component` track `longbridge/gpui-kit` with a documented patch set (`docs/agents/queue/parity-gap-gpui-kit-sync-and-components.md`).
