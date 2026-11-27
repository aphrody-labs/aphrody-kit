//! Single `wgpu 30` compositor pass plan uniting Bevy 3D, ArtCraft canvas,
//! COSMIC/Iced retained shell, and egui immediate-mode overlay with zero-copy headers.

use aphrody_corelib::hash::wyhash64;
use aphrody_craft_gpui::gpu::GpuBackendKind;
use serde::{Deserialize, Serialize};
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout};

/// Ordered pass kind in the unified `wgpu 30` render graph.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(u32)]
pub enum AuiPassKind {
    /// 3D scene pass (Bevy 0.20 `wgpu 30` world / viewport).
    Bevy3dScene = 0,
    /// Creative vector/raster/node canvas pass (ArtCraft / `craft-libs`).
    CraftCanvas = 1,
    /// Retained shell pass (COSMIC adaptive chrome + Iced TEA + `cosmic-text`).
    CosmicShell = 2,
    /// Immediate-mode inspector/debug overlay pass (`egui-wgpu 0.37`).
    EguiOverlay = 3,
}

/// Zero-copy `#[repr(C)]` uniform header shared between Rust GPU passes and C/WGSL buffers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, FromBytes, IntoBytes, KnownLayout, Immutable)]
#[repr(C)]
pub struct AuiPassHeader {
    pub pass_kind: u32,
    pub width_px: u32,
    pub height_px: u32,
    pub scale_milli: u32,
    pub frame_index: u64,
    pub dirty_hash: u64,
}

const _: () = assert!(size_of::<AuiPassHeader>() == 32);

/// Surface target descriptor (WebGPU-only, zero WebGL fallback).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuiSurfaceTarget {
    pub width_px: u32,
    pub height_px: u32,
    pub scale_milli: u32,
    pub backend: GpuBackendKind,
    pub hdr: bool,
}

/// One pass entry in `AuiCompositorPlan`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuiPass {
    pub kind: AuiPassKind,
    pub label: String,
    pub enabled: bool,
    pub clear: bool,
}

/// Deterministic single-device `wgpu 30` compositor plan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuiCompositorPlan {
    pub target: AuiSurfaceTarget,
    pub frame_index: u64,
    pub passes: Vec<AuiPass>,
}

impl AuiCompositorPlan {
    #[must_use]
    pub fn new(target: AuiSurfaceTarget, frame_index: u64) -> Self {
        Self {
            target,
            frame_index,
            passes: Vec::new(),
        }
    }

    pub fn push_pass(&mut self, kind: AuiPassKind, label: impl Into<String>, clear: bool) {
        self.passes.push(AuiPass {
            kind,
            label: label.into(),
            enabled: true,
            clear,
        });
        // Always maintain canonical painter's order: Bevy3d -> Craft -> CosmicShell -> Egui.
        self.passes.sort_by_key(|p| p.kind);
    }

    /// Build zero-copy `AuiPassHeader` structs for all enabled passes.
    #[must_use]
    pub fn build_headers(&self) -> Vec<AuiPassHeader> {
        self.passes
            .iter()
            .filter(|p| p.enabled)
            .map(|p| {
                let dirty_hash = wyhash64(p.label.as_bytes(), self.frame_index ^ (p.kind as u64));
                AuiPassHeader {
                    pass_kind: p.kind as u32,
                    width_px: self.target.width_px,
                    height_px: self.target.height_px,
                    scale_milli: self.target.scale_milli,
                    frame_index: self.frame_index,
                    dirty_hash,
                }
            })
            .collect()
    }
}
