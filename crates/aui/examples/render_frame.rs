//! Real headless `wgpu 30` + `egui-wgpu 0.37` + `bevy_ecs 0.20` + `cosmic-text 0.19`
//! + `aphrody-craft-gpui` PNG proof example.

use std::fs::File;
use std::io::BufWriter;

use aphrody_aui::adapters::{bevy_adapter, egui_adapter};
use aphrody_aui::compositor::{AuiCompositorPlan, AuiPassKind, AuiSurfaceTarget};
use aphrody_aui::cosmic::{CosmicChrome, CosmicDensity};
use aphrody_aui::craft::{CraftPreset, CraftTheme, GpuBackendKind};
use aphrody_aui::renderer::render_egui_offscreen;
use aphrody_aui::text::AuiTextEngine;
use bevy_ecs::world::World;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let out_path = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "/tmp/aphrody-aui-frame.png".to_owned());

    let theme = CraftTheme::resolve(CraftPreset::AstryxDark);
    let target = AuiSurfaceTarget {
        width_px: 1280,
        height_px: 720,
        scale_milli: 1000,
        backend: GpuBackendKind::Vulkan,
        hdr: false,
    };
    let chrome = CosmicChrome::for_viewport(target.width_px, CosmicDensity::Standard, true);

    let mut world = World::new();
    world.spawn_empty();
    world.spawn_empty();
    world.spawn_empty();

    let mut plan = AuiCompositorPlan::new(target, 1);
    bevy_adapter::attach_world_pass(&world, &mut plan, "scene");
    plan.push_pass(AuiPassKind::CraftCanvas, "artcraft-canvas", false);
    plan.push_pass(AuiPassKind::CosmicShell, "cosmic-shell", false);
    plan.push_pass(AuiPassKind::EguiOverlay, "egui-inspector", false);
    let headers = plan.build_headers();

    let mut text = AuiTextEngine::new_headless();
    let metrics = text.measure(
        "Aphrody AUI — Unified wgpu 30 Spine",
        20.0,
        28.0,
        Some(600.0),
    );

    let frame = render_egui_offscreen(target, [0.05, 0.07, 0.09, 1.0], |ui| {
        egui::Panel::top("cosmic_header").show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.colored_label(egui_adapter::to_color32(theme.accent), "APHRODY AUI");
                ui.label(format!(
                    "breakpoint={:?} nav={:?} header={}px",
                    chrome.breakpoint, chrome.nav_layout, chrome.header_height_px
                ));
            });
        });
        egui::Panel::left("cosmic_nav")
            .exact_size(f32::from(chrome.nav_width_px))
            .show(ui, |ui| {
                ui.heading("Passes (wgpu 30)");
                for (pass, hdr) in plan.passes.iter().zip(headers.iter()) {
                    ui.label(format!(
                        "{:?}: {} (hash={:#010x})",
                        pass.kind, pass.label, hdr.dirty_hash as u32
                    ));
                }
            });
        egui::CentralPanel::default().show(ui, |ui| {
            ui.heading("Unified ArtCraft + egui 0.37 + Iced 0.14 + COSMIC + Bevy 0.20");
            ui.label(format!(
                "Bevy entities: {} | cosmic-text layout: {:.0}x{:.0}px ({} lines)",
                world.entities().len(),
                metrics.width_px,
                metrics.height_px,
                metrics.line_count
            ));
            ui.label(format!(
                "CraftTheme AstryxDark WCAG AA: {}",
                theme.passes_wcag_aa()
            ));
        });
    })?;

    let file = File::create(&out_path)?;
    let mut encoder = png::Encoder::new(BufWriter::new(file), frame.width(), frame.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(frame.as_bytes())?;

    let non_bg = frame
        .as_bytes()
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|px| px[0] > 20 || px[1] > 25 || px[2] > 30)
        .count();
    println!(
        "Rendered {} ({}x{}, {} bytes, non_bg_pixels={}, checksum={:#018x})",
        out_path,
        frame.width(),
        frame.height(),
        frame.as_bytes().len(),
        non_bg,
        frame.checksum()
    );
    Ok(())
}
