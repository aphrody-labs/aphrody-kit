//! `aphrody-aui` — Unified pure-Rust UI architecture (AUI).
//!
//! Composes upstream Rust UI & creative engines directly from `crates.io`
//! (zero vendoring, zero copies, zero `wgpu` version split):
//!
//! - **ArtCraft / `craft-libs` contract** (`aphrody-craft-gpui`): OKLCH color,
//!   `Tracked<T>` / `MemoKey` dirty tracking, AccessKit semantic tree, sandboxed
//!   MCP/command bus, and WebGPU-only rendering.
//! - **Pop!_OS `cosmic-text` 0.19 + `libcosmic` adaptive shell** (`text`, `cosmic`):
//!   real BiDi/complex-script shaping and COSMIC responsive breakpoints
//!   (`Compact`, `Medium`, `Expanded`, `Desktop`), headerbar, nav-rail, context drawer.
//! - **Iced 0.14 TEA runtime** (`tea`, optional `iced` feature via `iced_core` —
//!   zero `wgpu 27` conflict): pure `init / update / view / subscription` state machine.
//! - **egui 0.37 immediate-mode overlay** (optional `egui` feature via `egui` + `egui-wgpu`
//!   sharing `wgpu 30`): inspector, node-graph, and live debug panels on the same render pass.
//! - **Bevy 0.20 ECS & 3D viewport** (optional `bevy` feature via `bevy_ecs` sharing `wgpu 30`):
//!   scene world synchronized with the AUI compositor frame plan.
//! - **Single `wgpu 30` compositor spine** (`compositor`): deterministic pass order
//!   (`Bevy3dScene -> CraftCanvas -> CosmicShell -> EguiOverlay`) with zero-copy
//!   `zerocopy 0.8` GPU pass headers.

pub mod adapters;
pub mod compositor;
pub mod cosmic;
#[cfg(feature = "egui")]
pub mod renderer;
pub mod tea;
pub mod text;

pub use aphrody_craft_gpui as craft;
pub use compositor::{AuiCompositorPlan, AuiPass, AuiPassHeader, AuiPassKind, AuiSurfaceTarget};
pub use cosmic::{
    AdaptiveBreakpoint, CosmicChrome, CosmicDensity, CosmicSurfaceRole, NavigationLayout,
};
pub use tea::{AuiCommand, AuiProgram, AuiRuntime, AuiSubscription};
pub use text::{AuiTextEngine, ShapedTextMetrics};
