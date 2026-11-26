---
name: design
description: "Unified Design, Modern Web & Planning Orchestrator fusing Impeccable, UI/UX Pro Max, 3dviz Pro Max, Modern Web (Bun + HTML/CSS/JS/WebGPU/Wasm/W3C specs), No-Slop Humanizer, and Meta Astryx. Enforces design-before-code planning and NHITL recursive execution."
argument-hint: "[design-type] [context]"
license: MIT
metadata:
  author: aphrody
  version: "3.1.0"
---

# Aphrody Design & Planning Orchestrator

> **HARD GATE — NEVER WRITE UI, 3D, OR COPY CODE BLINDLY.**
> Before writing a single line of frontend, native UI, 3D scene, shader, or user-facing copy, you MUST:
> 1. **Plan first**: define the user goal, surface mode (`Operate` / `Persuade` / `Read` / `Experience`), layout hierarchy, states (empty/loading/error/focus), and target design system.
> 2. **Load the right skill(s)** from the routing table below based on the task phase.
> 3. **Never hardcode Material 3** (or raw hex colors): use the configurable engine in `crates/design` (`DesignSystemConfig`) and `packages/design` (`@aphrody/design`) — supporting `Astryx` (default), `Material3`, `AppleLiquidGlass`, `FluentMica`, `ViceCitySunset`, `Omarchy`, `Minimal`, or `Custom`.
> 4. **Run the No-Slop & Audit Gate** before finishing.

---

## When to Load Which Skill (LLM Routing Matrix)

| Phase / Trigger | Skill / Module to Load | Exact Path | What It Owns |
| --- | --- | --- | --- |
| **1. UX Architecture, Critique, Polish, Hardening** | **`impeccable`** | `.agents/skills/impeccable/SKILL.md` | Information hierarchy, layout critique, responsive & edge cases, focus/a11y hardening, simplifying loud UI or elevating bland UI, `DESIGN.md` capture |
| **2. Style, Palette, Typography, Icons, Charts, UX Rules** | **`ui-ux-pro-max`** + `@aphrody/design/ui-ux` | `.agents/skills/ui-ux-pro-max/SKILL.md` | Searching 89 styles, 194 palettes, 74 font pairings, 141 UX guidelines, 17 motion presets, 25 chart types, 105+ curated icons |
| **3. Any 3D Scene, Spatial Model, Shader, or WebGPU/Bevy/Three.js Viz** | **`3dviz-pro-max`** + `@aphrody/design/3dviz` | `.agents/skills/3dviz-pro-max/SKILL.md` | 223 3D recipes, 440 knowledge records, lighting/scale/material/camera rigs, physical interaction, visual capture verification |
| **4. Configurable Components & Agent-Ready Design System** | **Meta Astryx** + **Base UI** + **Cloudflare Kumo** + `@aphrody/design` + `crates/design` | `packages/astryx/` & `packages/base-ui/` & `packages/kumo/` & `packages/design/src/index.ts` & `crates/design/src/system.rs` | Pluggable `DesignSystemConfig` (`astryx`, `kumo`, `material3`, `apple_liquid_glass`, `fluent_mica`, `vice_city_sunset`, `omarchy:*`, `minimal`, `custom:*`), custom CSS prefixes (`--ax-`, `--kumo-`, `--brand-`, etc.), density, WGPU 64B uniforms |
| **5. Bun APIs, Modern Web (HTML/CSS/JS), WebGPU, Wasm, W3C/WHATWG** | **`modern-web`** | `.agents/skills/modern-web/SKILL.md` (`bun .agents/skills/modern-web/scripts/query.ts "<q>"`) | 45,034 cited entries: Bun runtime/CLI/bundler, Modern Web Guidance (`bunx modern-web-guidance@latest`), WebGPU/WGSL/wgpu, Wasm/WASI/wasm-bindgen, Fetch/Streams/DOM/CSS specs |
| **6. Copy, Docs, Naming, Anti-Slop Quality Gate (MANDATORY)** | **`no-slop-humanizer`** | `.agents/skills/no-slop-humanizer/SKILL.md` | Eliminating AI buzzwords, generic SaaS fluff, gratuitous gradients/cards, and robotic prose before output |

---

## Mandatory 4-Phase Workflow

### Phase 0 — Plan & Design Brief (Before Any Code)
State in 5–8 lines:
- **Purpose & audience**: what job the screen/scene does.
- **Product-truth & brand grounding**: before picking colors or writing copy for an existing app, inspect its real screenshots (`read_file` on `public/img/*`) and actual route/screen inventory so the brand palette and copy reflect the complete product — never default to a generic theme color or a subset of features.
- **Design system preset & prefix**: e.g. `Astryx` (`--ax-`), `ViceCitySunset` (`--vc-`), `Material3` (`--md-sys-`), `Omarchy`, or `Custom`.
- **Layout & states**: primary focal point, navigation model, empty/loading/error/keyboard states.
- **Skills to load**: pick from the routing matrix above (never skip `no-slop-humanizer`).

### Phase 1 — Research & Token Configuration
- Query `@aphrody/design` (`searchUiUx`, `getViz3dCatalogSummary`, `createDesignSystem`) or `crates/design` (`DesignSystemConfig::from_preset(...)`).
- Emit component library tokens directly through `DesignEngine` adapters (`apps/app/design/src/libraries.ts`, e.g. `GET /design/library/kumo`) — never write a parallel `tokens.ts` CSS bridge or hardcoded hexes.

### Phase 2 — Implement
- Import real upstream components and engines directly (`@cloudflare/kumo`, `@iconify/react`, `@phosphor-icons/react`, `motion`, `echarts`, `pixi.js`, GPUI, Bevy) — zero custom `kit.tsx` abstraction wrappers, zero hardcoded catalogs/fake widgets, and delete legacy UI files before adding replacements.
- **WebGPU WGSL Only (Zero WebGL) & Unified Aphrody Labs Media Stack**: Use `apps/app/design/src/media.ts` (`mountWebGpuWallpaper` via native `navigator.gpu` + WGSL, `resolveBrandIcon` via `@iconify/react` 200k+ SVG CDN, `APHRODY_CDN` = `https://cdn.aphrody.com` / `api.iconify.design` / `cdn.jsdelivr.net`). Never install WebGL shader packages (`@paper-design/shaders-react`, raw WebGL2 canvases) or hardcode 2-icon SVG switches.
- For 3D work, follow `3dviz-pro-max` lighting, scale, and camera-framing rules.

### Phase 3 — Audit & No-Slop Gate (Mandatory Before Reporting Done)
- Run `bunx impeccable detect <url>` (0 anti-patterns, WCAG 2.2 AA contrast >= 4.5:1, pointer targets >= 44dp, no nested card slop, keyboard focus).
- Test every interactive control live via `agent-browser` (desktop `1440x900` + mobile `390x844`, **both light and dark modes** with explicit `[data-theme="light"]`/`[data-theme="dark"]` token overrides) and visually inspect every captured screenshot via `read_file`. Keep `.ax-skip` visually hidden with `width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden;` until `:focus`.
- Run `crates/design` `audit_document` / `optimize_document` when generating IR/code.
- Apply `no-slop-humanizer` to all UI copy, labels, and documentation.

---

## Deep References (Local to `design` Skill)

| Reference | Use when |
| --- | --- |
| [references/core.md](references/core.md) | Core logo, corporate identity, icons, and social photo tasks |
| [references/brand.md](references/brand.md) | Brand voice, visual identity, messaging, asset management, and style compliance |
| [references/design-system.md](references/design-system.md) | Token layers (primitive -> semantic -> component), CSS custom properties, spacing and type scales, component specs |
| [references/ui-ux-pro-max.md](references/ui-ux-pro-max.md) | UI/UX Pro Max design reasoning, WCAG 2.2 AA contrast (4.5:1), layout hierarchy |
| [references/ui-styling.md](references/ui-styling.md) | Accessible web UI with Tailwind CSS v4, Base UI / shadcn / Astryx components, responsive layouts |
| [references/banner-design.md](references/banner-design.md) | Social, hero, and print banners with crisp art direction |
| [references/slides-skill.md](references/slides-skill.md) | HTML presentations with Chart.js, design tokens, and responsive slide layouts |
| [references/material-3.md](references/material-3.md) | Optional Material 3 Expressive preset (`configs/design/material3.json`) when M3 is explicitly selected |
| [references/google-design.md](references/google-design.md) | Optional Google Design / M3 baseline reference |
| [references/design-package.md](references/design-package.md) | Refreshing the Aphrody design package via `bun tools/design-workflow.ts` |

<!-- merge-skill-families:v1 -->
