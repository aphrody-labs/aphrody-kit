<!-- Former body of skill `gpui`. Original frontmatter:
name: gpui
description: >-
  Core GPUI UI framework engineering skill for aphrody covering Entity state,
  Render views, Element custom painting, Taffy Flexbox/Grid layout, FocusHandle,
  Actions, Async spawning, and multi-backend rendering (gpui_wgpu, gpui_windows,
  gpui_macos, gpui_linux, gpui_web, gpui_ios). Use before designing or editing
  native UI, elements, windows, events, or GPUI crate internals.
-->
# gpui (core)

> Code-verified engineering reference for GPUI, GPUI Kit, GPUI Fast, and WGPU v30 in `aphrody` (`src/` flat workspace).

## 1. Flat `src/` Workspace Crate Map

`product.toml` sets `crates = "src"`. Every GPUI, GPUI Kit, GPUI Fast, NSH, Dioxus, and WGPU crate lives directly under `src/` with zero external npm/V8/JSC dependencies:

| Layer | Crate Path | Package Name | Responsibility |
| :--- | :--- | :--- | :--- |
| Core UI | `src/gpui` | `gpui` (`0.2.2`, ed. 2024) | `App`, `Entity<T>`, `WeakEntity<T>`, `Context<T>`, `Window`, `Render`, `RenderOnce`, `IntoElement`, `Element`, Taffy layout (`src/gpui/src/taffy.rs`), `Scene`, `BoundsTree`, `FocusHandle`, `Action`, `KeyBinding`, `AccessKit`, `Spring`, `Task` |
| Core Support | `src/gpui_macros`, `src/gpui_collections`, `src/gpui_shared_string`, `src/gpui_util`, `src/gpui_tokio`, `src/gpui_perf` | `gpui_*` | Proc macros (`#[derive(IntoElement, Render, AppContext, VisualContext)]`, `#[gpui::test]`, `#[gpui::bench]`, `#[register_action]`), `FxHashMap`, `SharedString`, `ArcCow`, Tokio executor bridge, perf harnesses |
| WGPU Renderer | `src/gpui_wgpu` | `gpui_wgpu` | Cross-platform WGPU v30 + Naga v30 UI renderer (`WgpuContext`, `WgpuRenderer`, `WgpuHeadlessRenderer`, `WgpuAtlas`, `CosmicTextSystem`, reverse-Z `Depth32Float`, dual-source subpixel text, optional `webgl-fallback`) |
| Platform Dispatch | `src/gpui_platform` | `gpui_platform` | Target selector binding `gpui_windows`, `gpui_macos`, `gpui_ios`, `gpui_linux`, `gpui_wgpu`, and `gpui_web` |
| OS & Web Backends | `src/gpui_windows`, `src/gpui_macos`, `src/gpui_apple`, `src/gpui_ios`, `src/gpui_linux`, `src/gpui_web` | `gpui_*` | Native windowing, clipboard, display, input, IME, Wayland/X11, Win32/DX12, Metal, and `wasm32` WebGPU/WebGL2 + `wasm-bindgen` (`0.2.130`) |
| GPUI Kit Facade | `src/gpui-kit` | `gpui-kit` (`0.10.0`) | Single application dependency re-exporting `gpui::*`, `gpui_base as base`, `gpui_component as component`, `gpui_kit_assets as assets`, `gpui_platform as platform`, `gpui_web as web` |
| Kit Behavior & UI | `src/gpui-base`, `src/gpui-component`, `src/gpui-component-macros`, `src/gpui-kit-assets` | `gpui-*` | Unstyled primitives (`Root`, `FocusTrapElement`, `Measure`, `animation`), 65+ styled components (including `material3` and `theme`), `#[icon_named]`, default SVG icon assets |
| NSH Host | `src/nsh-platform-gpui`, `src/nsh-gpui-host` | `nsh-*` | Renders `nsh-core` shadow trees inside GPUI windows on Windows, macOS, and Linux |
| Bun C-ABI Bridge | `src/wgpu_gpui_ffi` | `bun_wgpu_gpui` | Standalone `cdylib` + `rlib` bridge exposing `wgpu`, `naga`, `taffy`, `gpui_bridge`, `gpui_fast`, `framework_fusion`, `design_bridge`, and `fullstack_runtime` to `packages/bun-wgpu-gpui` |

All GPU crates pin the single in-tree `src/wgpu/wgpu` (v30.0.0) and `src/wgpu/naga` (v30.0.0), and layout crates pin `src/taffy` (0.15.1).

## 2. Reactive State, Ownership & Contexts

- **`App`**: Root application store owning all entities, globals, keymaps, and windows.
- **`Entity<T>` / `WeakEntity<T>`**: Handle-based reactive models stored inside `App`. Read via `entity.read(cx)` and mutate via `entity.update(cx, |this, cx| { ...; cx.notify(); })`.
- **Borrow & Leak Discipline**:
  - Never capture strong `Entity<T>` inside long-lived closures (`cx.listener`, `cx.spawn`, `cx.observe`, `cx.subscribe`). Downgrade to `WeakEntity<T>` and check `.upgrade()` or use `cx.spawn(async move |this, cx| ...)`.
  - Never mutate unrelated entities, write globals, or call `cx.notify()` during `render()`, `prepaint()`, or `paint()`.
- **Globals**: Singleton app-wide state implementing `Global`, accessed via `cx.global::<G>()`, `cx.try_global::<G>()`, `cx.set_global(g)`, and `cx.update_global::<G, _>(...)`.
- **Events & Subscriptions**: Implement `EventEmitter<MyEvent>` on `T`, emit with `cx.emit(ev)`, and subscribe with `cx.subscribe(&entity, |this, emitter, ev, cx| ...)` storing the returned `Subscription` (or calling `.detach()` only when lifetime matches the app).

## 3. Rendering, Elements & Taffy Layout

### Three Rendering Tiers
1. **Views (`impl Render`)**: Stateful `Entity<V>` producing `impl IntoElement` from `fn render(&mut self, window: &mut Window, cx: &mut Context<Self>)`.
2. **Stateless Components (`#[derive(IntoElement)]` + `impl RenderOnce`)**: Owned builder structs consumed once per frame (`fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement`). Prefer `RenderOnce` for pure presentation.
3. **Custom Elements (`impl Element`)**: Low-level 3-phase pipeline for virtualized canvases, custom hitboxes, or direct GPU quads:
   - `request_layout(&mut self, id, inspector_id, window, cx) -> (LayoutId, RequestLayoutState)` — registers Taffy `Style` or custom measure function (`src/gpui/src/taffy.rs`).
   - `prepaint(&mut self, id, inspector_id, bounds, request_layout, window, cx) -> PrepaintState` — inserts `Hitbox` (`HitboxBehavior::Normal | BlockMouse | BlockMouseExceptScroll`) and updates `BoundsTree`.
   - `paint(&mut self, id, inspector_id, bounds, request_layout, prepaint, window, cx)` — appends quads, shadows, paths, underlines, and glyph runs to `Scene`.

### Styling & Identity
- Chain `Styled` builders on `div()` (`flex()`, `flex_col()`, `grid()`, `gap_2()`, `p_4()`, `rounded_md()`, `bg(...)`, `border_1()`).
- Give every interactive, scrollable, or repeated element a domain-derived `ElementId` (e.g. `ElementId::Name("build-row".into())` or `("row", row_id)`), never a loop index.

## 4. Focus, Actions & Async Execution

- **Focus**: Create a `FocusHandle` via `cx.focus_handle()`, implement `Focusable`, attach `.track_focus(&self.focus_handle)` to the root interactive element, and move focus via `window.focus(&handle)` or `tab_stop`.
- **Actions**: Define unit actions with `gpui_kit::actions!(namespace, [Submit, Cancel]);` (or `#[derive(Action)]` for payload actions), bind keys via `cx.bind_keys([KeyBinding::new("cmd-enter", Submit, Some("Editor"))])`, and handle them with `.on_action(cx.listener(Self::on_submit))`.
- **Async**:
  - Foreground UI tasks: `cx.spawn(async move |this, cx| ...)` — runs on the main UI thread; hold the returned `Task<()>` on the view to cancel automatically on drop.
  - Background CPU/IO work: `cx.background_spawn(async move { ... })` — runs on the background executor (`scheduler`), then updates UI state back on the foreground via `this.update(cx, ...)`.
  - Cross-thread wakeup queues on Windows, Linux, and Wasm use `gpui::PriorityQueueSender` / `PriorityQueueReceiver`.

## 5. `src/gpui_wgpu` GPU Shader Pipeline

`src/gpui_wgpu` compiles a shared WGSL core (`shaders.wgsl`) concatenated with backend-specific suffixes to avoid duplicating shader text in `.rodata` (saving ~116 KiB in Wasm):

- **Storage-buffer path (default native & WebGPU)**: `shaders.wgsl` + `shaders_storage.wgsl` (`MAX_INSTANCE_BUFFER_SIZE = 256 MiB`).
- **Dual-source subpixel text**: prepends `enable dual_source_blending;\n` + `shaders.wgsl` + `shaders_storage.wgsl` + `shaders_subpixel.wgsl`.
- **WebGL2 fallback (`feature = "webgl-fallback"`)**: `shaders.wgsl` + `shaders_webgl.wgsl` (disable default features on `gpui_wgpu` / `gpui_web` for pure WebGPU Wasm builds).
- **Uniforms & Depth**:
  - `GlobalParams` (`viewport_size`, `path_paint_base`, `path_curve_base`, `depth_scale`, `quad_count`, `premultiplied_alpha`), `SurfaceParams` (`bounds`, `content_mask`), and `GammaParams` (`gamma_ratios`, `grayscale_enhanced_contrast`, `subpixel_enhanced_contrast`, `is_bgr`).
  - Reverse-Z `wgpu::TextureFormat::Depth32Float` for front-to-back occlusion across quads, shadows, paths, underlines, sprites, and surfaces.
- **Device Recovery**: `WgpuContext` installs a single `DeviceErrorState` (`set_device_lost_callback` + `on_uncaptured_error`) shared across all renderers on that `Arc<wgpu::Device>`.
- **Headless Capture**: `WgpuHeadlessRenderer` (enabled on non-Wasm with `test-support` or `bench-support`) renders `Scene` directly to offscreen RGBA8/PNG.

## 6. GPUI Kit (`src/gpui-kit`)

Applications depend on `gpui-kit` alone (`use gpui_kit::*;`) and access layers as:
- `gpui_kit::base` (`src/gpui-base`): unstyled behavior (`Root`, `FocusTrapElement`, `Measure`, `animation`, `Placement`, `Side`).
- `gpui_kit::component` (`src/gpui-component`): styled widgets including `accordion`, `alert`, `avatar`, `badge`, `breadcrumb`, `button`, `carousel`, `chart`, `checkbox`, `color_picker`, `combobox`, `command`, `dialog`, `diff`, `dock`, `form`, `grid_layout`, `hover_card`, `input`, `kbd`, `label`, `link`, `list`, `material3`, `menu`, `notification`, `pagination`, `plot`, `popover`, `progress`, `radio`, `rating`, `resizable`, `scroll`, `searchable_list`, `select`, `separator`, `setting`, `sheet`, `shimmer`, `sidebar`, `skeleton`, `slider`, `spinner`, `status_bar`, `stepper`, `switch`, `tab`, `table`, `tag`, `text`, `theme`, `toolbar`, `tooltip`, `tree`, `virtual_list`.
- `gpui_kit::assets` (`src/gpui-kit-assets`): default icons.
- `gpui_kit::platform` / `gpui_kit::web`: native and browser platform hosts.

## 7. GPUI Fast & Retained Frame Reuse

GPUI Fast preserves pixel-for-pixel equivalence with immediate-mode drawing while avoiding redundant Taffy rebuilds and paint passes:
- **Retained subtrees & view splicing**: tracks `Entity<V: Render>` by `GlobalElementId` and dependency sets (entities, globals, scroll handles, pointer/modifier state), picking `Reused`, `Spliced`, `Built at retained layout`, `Prebuilt`, or `Built`.
- **64-bit FNV-1a layout key (`src/wgpu_gpui_ffi/src/gpui_fast.rs`)**: `compute_layout_key(width, height, entity_epoch, root)` hashes viewport dimensions, entity epoch, and full element/style tree so unchanged frames bypass `TaffyTree` recomputation and report `GpuiFastMetrics` (`frames_total`, `frames_reused`, `frames_rebuilt`, `reuse_ratio()`).
- **Text Carry/Replay & Tile Scroll Layers**: reuses shaped glyph runs when text/style match and rasterizes opaque scrolling containers into GPU tile textures.

See [references/gpui-fast.md](gpui-fast.md) for the complete retained-mode contract.

## 8. Bun C-ABI & Fullstack Runtime Bridge

`src/wgpu_gpui_ffi` (`bun_wgpu_gpui`) bridges `wgpu`, `naga`, `taffy`, `gpui_bridge`, `gpui_fast`, `design_engine` (`configs/design/material3.json`), `bun_dioxus`, and `fullstack_runtime` into Bun (`packages/bun-wgpu-gpui`):
- `src/wgpu_gpui_ffi/src/gpui_bridge.rs`: `GpuiElementSpec`, `GpuiStyleSpec`, `EntitySnapshot`, `HitboxRecord`, `ActionEvent`, `TileDamageMask`, and hardware SDF quad PNG rendering.
- `src/wgpu_gpui_ffi/src/fullstack_runtime.rs`: `#![forbid(unsafe_code)]`, `wasm32-unknown-unknown`-compatible session runtime bridging Dioxus generational signals/routes, GPUI surface descriptors, NSH shell/window commands, 64-byte `M3PackedSurface` uniforms, and 32-byte `#[repr(C)]` `FullstackFrameHeader` binary framing.
- `packages/bun-wgpu-gpui/src/fullstack.ts`: zero-dependency Bun/TypeScript client matching the exact Rust binary ABI.

## 9. Testing & Benchmarking

- **Deterministic UI tests**: `#[gpui::test]` or `#[gpui_kit::test]` with `TestAppContext` (scheduler seeds, `ITERATIONS`, `SEED`). See [references/gpui-test.md](gpui-test.md).
- **Criterion benchmarks**: `#[gpui::bench]` and `src/gpui_platform` benches (`atlas_upload`, `focus_cleanup`, `inspector_render`, `randomized_element_tree`, `primitives`). See [references/gpui-bench.md](gpui-bench.md).
- **Fast bridge verification (Windows)**:
  ```powershell
  $env:RUSTC_WRAPPER = ""
  $env:CARGO_TARGET_DIR = "$env:USERPROFILE\.cache\cargo-target-fullstack"
  cargo test --manifest-path src/wgpu_gpui_ffi/Cargo.toml
  cargo clippy --manifest-path src/wgpu_gpui_ffi/Cargo.toml --all-targets -- -D warnings
  cargo check --manifest-path src/wgpu_gpui_ffi/Cargo.toml --target wasm32-unknown-unknown
  ```

## Deep References

- GPUI Kit guides: [references/gpui-kit.md](gpui-kit.md), [references/gpui-kit-design-guides.md](gpui-kit-design-guides.md)
- GPUI Fast retained mode: [references/gpui-fast.md](gpui-fast.md)
- GPUI testing & benchmarks: [references/gpui-test.md](gpui-test.md), [references/gpui-bench.md](gpui-bench.md)
- Fullstack framework spec: `docs/design/gpui-dioxus-nsh-bun-architecture.md`
- Detailed GPUI API guides: `references/gpui-kit/references/gpui/` (`entity.md`, `element.md`, `context.md`, `action.md`, `event.md`, `focus-handle.md`, `global.md`, `async.md`, `layout-style.md`, `test.md`)
