# Aphrody Material 3 Expressive & Real Assets (`crates/studio/ui`, `crates/design`, `apps/app/design`)

> Loaded alongside `impeccable` for every Aphrody web, desktop (GPUI, Blitz, WGPU), Wayland, or Android Compose surface.

## 1. Visual Baseline & Surface Design Matrix

- **Single source of truth**: `configs/design/material3.json`, `configs/design/desktop-systems.json`, and `configs/themes/*/theme.toml` (28 Omarchy palettes), compiled by `crates/design` (`design-engine`) and `apps/app/design` (`@aphrody/design`).
- **Surface presets**:
  - Office (`word`, `grid`, `deck`, `pdf`) -> Fluent UI (`fluentDark`/`fluentLight`)
  - Media & Creative -> Material 3 Expressive + Adobe Pro ergonomics
  - SaaS, Cloud & Docs -> Cloudflare Kumo + Kumo-Astro (`packages/kumo`)
  - Showcase (`aphrody.com`) -> Vice City Sunset / GTA VI (`DESIGN.md`)
  - Dev, IDE & Terminal -> Zed (`crates/gpui`) + 28 Omarchy themes + Hyprland
  - Browser & AG-UI apps -> Material 3 Expressive + Google Design anti-slop
- **Palette roles**: Reference semantic `--md-sys-color-*`, `--vc-*`, `--kumo-*`, or `--ax-*` CSS variables only; zero raw hex literals in view styles (`crates/studio/ui/src/tokens.rs`).
- **Purged legacy seeds**: `#e2dbad`, `#135b82`, `#676013`, `#d3c972`, `#fef9eb`, `#15140c` are blocked by `PURGED_LEGACY_SEEDS` in `crates/studio/ui/src/tokens.rs`.
- **First-party variable fonts**: Display `Google Sans Flex` (`font-optical-sizing: auto`), Body `Roboto Flex`, Code/tabular `Google Sans Code`.
- **Icons**: Inline 24x24 Material Symbols SVG (`aria-hidden="true"`, `fill="currentColor"`) via `crates/studio/design/crates/m3` and `crates/studio/ui/src/primitives.rs`. Zero emoji or placeholder unicode glyphs.

## 2. Real Apps & Real Assets (Zero DOM Mocks)

Never ship diagnostic stub pages, all-caps eyebrows, nested cards, ghost cards (border + shadow), or HTML `<div>` mocks of Wayland or Android windows:

- **Pure-Rust SSR & Web Shell**: `crates/studio/ui/` (`src/dioxus_app.rs`, `src/tokens.rs`)
- **Edge & Indexed Media CDN**: `apps/workers/edge/`, `apps/workers/media-cdn/` (`media.aphrody.com`), `apps/workers/material-cdn/`
- **Design Engine & WCAG 2.2 AA Auditor**: `crates/design/src/{material3,audit,codegen,themes}.rs` + `apps/app/design/`
- **Dual-Mode Wayland, Compositor & 3D World**: `crates/studio/wayland/`, `crates/studio/compositor/`, `crates/studio/desktop/`, `crates/studio/world/`
- **Auto SaaS**: `apps/app/auto/` (`https://auto.aphrody.com/`)
- **Craft Media Codecs & Brand SVG**: `crates/craft/` (`APHRODITE_BRAND_SVG`, lossless PNG/WebP, SVG, GLB, WebM/AV1)

## 3. Native CLI & Real Visual Verification Gates

```powershell
cargo clippy -p design-engine --all-targets --no-deps -- -D warnings
cargo test -p design-engine
cargo test --manifest-path crates/studio/ui/Cargo.toml --no-default-features
bun test apps/app/design/test
bun run app:slop
bun apps/app/visual_verify.ts http://127.0.0.1:3000 .cache/visual-shots
```
