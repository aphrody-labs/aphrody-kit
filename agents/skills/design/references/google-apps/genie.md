# Google Design, Genie 4, Googlebook & OS Shell Benchmarks (Live Harvest 2026-11-22)

Live-harvested media, SVGs, CSS custom properties, motion curves, and editorial text merged into the Aphrody Brain (`/srv/xbuild/corpus/google-design-benchmarks.db`, `/srv/xbuild/aphrody-learn/learn.db`) and Cloudflare R2 CDN (`https://aphrody.com/r2-assets/v1/benchmarks/google/`). Replaces prior signed-out `genie.md` observations (purged).

## 1. Harvested Sources & Live Telemetry

| Benchmark | Source URLs | Videos (`ffprobe`) | SVGs (XML) | CSS Vars | Key Palette & Motion |
|---|---|---|---|---|---|
| **Genie 4** (`genie-4`) | `deepmind.google/models/genie/`, `/prompt-guide/` | **15** VP9 (`98.92 MiB`, up to `3840x2160` & `2560x1440`, `1.7–5.2 Mbps`) | **86** (`48dp` mark, dark/light lockups, controls) | **721** (`site.ba3d2065.css`) | `#121317` / `#18191d` / `#212226` / `#f8f9fc` / `#b2bbc5`; `blur(4..20px)`; `cubic-bezier(0.26, 1, 0.48, 1)` |
| **Googlebook + OS Shell** (`googlebook` + `goal.mp4`) | `googlebook.google/intl/fr_fr/` + `goal.mp4` | **15** AV1 + H.264 (`60.10 MiB`, incl. `goal.mp4` AV1 `1760x1100` `30fps` `554 kbps` `19s`) | **3** (Gemini badge `944x72`, Google logo `80x32`, inline vector) | **468** (Google Glue + custom) | `#000000` OLED void (~95% monochrome), `#ffffff` display (`72/56/44/24/16`), `#121316` chrome, `blur(8/16/120px)`, `cubic-bezier(0.16, 1, 0.3, 1)` |
| **YouTube New Red Color** (`design-youtube-red`) | `design.google/library/youtube-new-red-color` | **7** H.264 (`13.24 MiB`, up to `3840x2160`) | **5** (lockup + `24x24` UI controls) | **13** (`Roboto Flex` + `Roboto`) | `#000000` hero -> `#FF8099` scrolled surface (`0.4s`), cooler softer red -> 45-degree magenta reserved for signature accents, WCAG `>= 4.5:1` |

- **Manifest CDN**: `https://aphrody.com/r2-assets/v1/benchmarks/google/manifest.json`
- **OS Shell North Star Video (`goal.mp4`)**: `https://aphrody.com/r2-assets/v1/benchmarks/google/googlebook/videos/00_goal_os_shell_reference.mp4` (`sha256: 8cc97336be713a8e`, `1,316,551 B`, `AV1 Main 1760x1100 30fps`)

## 2. Target OS Shell Blueprint (`goal.mp4` Frame-by-Frame Analysis)

1. **Top Status Bar**: Minimal translucent chrome over wallpaper (`10:00 Mer., 20 mai` left; tiny Gemini sparkle + bell + Wi-Fi + battery right; zero text badges, zero heavy borders).
2. **Floating Rounded Windows**: `16–24px` corners, `#141416` dark titlebar with circular app icon on left and minimal `— □ ×` controls on right; clean edge-to-edge canvas content inside.
3. **Bottom Frosted Dock**: Translucent slate-blue glass dock (`backdrop-filter`) holding crisp circular app icons, a subtle vertical divider for running apps, and a tiny horizontal active pill indicator below the focused app.
4. **Live Gemini Voice / Screen-Share Overlay** (bottom-right above dock):
   - Floating `#000000` rounded transcript card (`20px` radius, subtle blue inner aura rim) with real-time token-level streaming opacity (`Vous :` / `Gemini :` bold white, incoming word soft gray).
   - Pill control bar below (tonal `#C2D6FF` screen-share split button, circular mic, keyboard, close `×`) illuminated along its lower rim by a soft 4-color halftone dot aura fading cleanly into `#000000`.

## 3. Direct Error Audit vs Pre-existing Aphrody Surfaces

- **Error 1 (Slop DOM & Pill Soup)**: Prior hand-coded HTML/JS/CSS world mocks (`world.html`, `m3-shell.css`, `m3-shell.js`, `search.html` — now deleted) stacked opaque pills, fake buttons, and procedural stripes instead of real 3D WebGPU geometry or real studio video.
- **Error 2 (Neon Oversaturation vs Color Science)**: Blasting saturated RGB magenta/cyan strips across the viewport violates `design.google/library/youtube-new-red-color` and `googlebook.google` (~95% monochrome neutral surfaces `#000000`/`#121317`/`#18191d`, reserving chromatic accents strictly for grazing Fresnel rims and signature interaction moments, with `>= 4.5:1` contrast).
- **Error 3 (Debug HUD Clutter)**: Rendering permanent monospace telemetry banners over the 3D canvas contradicts `deepmind.google/models/genie/` and `googlebook.google`; diagnostics belong strictly behind `?probe=1` or error states, hidden by default.
- **Error 4 (Pure Rust + Real Assets)**: World rendering in `crates/aphrody-world/web` must stay `#![forbid(unsafe_code)]` Pure Rust + `wgpu 30` compiling to real `.wasm` over real cooked `.glb` meshes (`Engine/Content/Models/*.glb`) with `world_3d.wgsl` obsidian studio lighting and contact AO.
