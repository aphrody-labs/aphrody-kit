//! Optional zero-copy adapters to upstream `egui 0.37`, `iced_core 0.14`,
//! `bevy_ecs 0.20`, and `wgpu 30` — enabled cleanly via Cargo features without vendoring.

#[cfg(feature = "egui")]
pub mod egui_adapter {
    use aphrody_craft_gpui::color::CraftColor;

    use crate::compositor::AuiSurfaceTarget;

    /// Convert an ArtCraft/AUI `CraftColor` to `egui::Color32`.
    #[must_use]
    pub fn to_color32(c: CraftColor) -> egui::Color32 {
        egui::Color32::from_rgba_unmultiplied(c.r, c.g, c.b, c.a)
    }

    /// Build a real `egui_wgpu::ScreenDescriptor` sharing the unified `wgpu 30` surface target.
    #[must_use]
    pub fn to_screen_descriptor(target: AuiSurfaceTarget) -> egui_wgpu::ScreenDescriptor {
        egui_wgpu::ScreenDescriptor {
            size_in_pixels: [target.width_px, target.height_px],
            pixels_per_point: (target.scale_milli as f32) / 1000.0,
        }
    }
}

#[cfg(feature = "iced")]
pub mod iced_adapter {
    use aphrody_craft_gpui::color::CraftColor;

    /// Convert an ArtCraft/AUI `CraftColor` to `iced_core::Color`.
    #[must_use]
    pub fn to_iced_color(c: CraftColor) -> iced_core::Color {
        iced_core::Color::from_rgba8(c.r, c.g, c.b, f32::from(c.a) / 255.0)
    }
}

#[cfg(feature = "bevy")]
pub mod bevy_adapter {
    use bevy_ecs::world::World;

    use crate::compositor::{AuiCompositorPlan, AuiPassKind};

    /// Register an active Bevy 0.20 ECS `World` pass into the unified `wgpu 30` compositor plan.
    pub fn attach_world_pass(world: &World, plan: &mut AuiCompositorPlan, label: &str) {
        let count = world.entities().len();
        plan.push_pass(AuiPassKind::Bevy3dScene, format!("{label}({count})"), true);
    }
}

#[cfg(test)]
mod tests {
    use aphrody_craft_gpui::command::{SemanticNode, SemanticRole, SemanticTree};
    use aphrody_craft_gpui::geom::CraftRect;
    use aphrody_craft_gpui::gpu::GpuBackendKind;
    use zerocopy::IntoBytes;

    use crate::compositor::{AuiCompositorPlan, AuiPassHeader, AuiPassKind, AuiSurfaceTarget};
    use crate::cosmic::{AdaptiveBreakpoint, CosmicChrome, CosmicDensity, NavigationLayout};
    use crate::tea::{AuiCommand, AuiProgram, AuiRuntime};
    use crate::text::AuiTextEngine;

    struct CounterApp;
    impl AuiProgram for CounterApp {
        type State = i32;
        type Message = i32;

        fn init() -> (Self::State, AuiCommand<Self::Message>) {
            (0, AuiCommand::Emit(1))
        }

        fn update(state: &mut Self::State, msg: Self::Message) -> AuiCommand<Self::Message> {
            *state += msg;
            AuiCommand::None
        }

        fn view(state: &Self::State) -> SemanticTree {
            let mut tree = SemanticTree::new();
            tree.insert(SemanticNode {
                id: 1,
                role: SemanticRole::Label,
                label: format!("Count: {state}"),
                bounds: CraftRect::new(0.0, 0.0, 200.0, 32.0),
                command_id: None,
                focused: false,
                disabled: false,
                children: Vec::new(),
            });
            tree
        }
    }

    #[test]
    fn tea_runtime_executes_init_and_updates_semantic_tree() {
        let mut rt = AuiRuntime::<CounterApp>::start();
        assert_eq!(*rt.state(), 1);
        rt.dispatch(41);
        assert_eq!(*rt.state(), 42);
        assert!(rt.view().find_by_label("Count: 42").is_some());
    }

    #[test]
    fn cosmic_chrome_adapts_across_breakpoints() {
        let mobile = CosmicChrome::for_viewport(390, CosmicDensity::Standard, true);
        assert_eq!(mobile.breakpoint, AdaptiveBreakpoint::Compact);
        assert_eq!(mobile.nav_layout, NavigationLayout::BottomBar);
        assert!(!mobile.show_context_drawer);

        let desktop = CosmicChrome::for_viewport(1440, CosmicDensity::Compact, true);
        assert_eq!(desktop.breakpoint, AdaptiveBreakpoint::Desktop);
        assert_eq!(desktop.nav_layout, NavigationLayout::SplitWorkspace);
        assert!(desktop.show_context_drawer);
        assert_eq!(desktop.header_height_px, 40);
    }

    #[test]
    fn compositor_orders_passes_and_emits_zerocopy_headers() {
        let target = AuiSurfaceTarget {
            width_px: 1920,
            height_px: 1080,
            scale_milli: 2000,
            backend: GpuBackendKind::Vulkan,
            hdr: true,
        };
        let mut plan = AuiCompositorPlan::new(target, 7);
        plan.push_pass(AuiPassKind::EguiOverlay, "inspector", false);
        plan.push_pass(AuiPassKind::Bevy3dScene, "world", true);
        plan.push_pass(AuiPassKind::CosmicShell, "shell", false);
        plan.push_pass(AuiPassKind::CraftCanvas, "canvas", false);

        let kinds: Vec<AuiPassKind> = plan.passes.iter().map(|p| p.kind).collect();
        assert_eq!(
            kinds,
            vec![
                AuiPassKind::Bevy3dScene,
                AuiPassKind::CraftCanvas,
                AuiPassKind::CosmicShell,
                AuiPassKind::EguiOverlay,
            ]
        );

        let headers = plan.build_headers();
        assert_eq!(headers.len(), 4);
        assert_eq!(headers[0].as_bytes().len(), size_of::<AuiPassHeader>());
    }

    #[test]
    fn cosmic_text_engine_measures_multiline_layout() {
        let mut engine = AuiTextEngine::new_headless();
        let m = engine.measure("Aphrody AUI\nunified text", 16.0, 22.0, Some(320.0));
        assert!(m.line_count >= 1);
        assert!(m.height_px >= 22.0);
    }
}
