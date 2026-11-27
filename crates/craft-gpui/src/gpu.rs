//! Provider-neutral GPU job envelope (`wgpu` / headless CI null provider),
//! WebGPU-only `WebBackendPreference` (zero WebGL), and headless RGBA8
//! framebuffers with exact/PSNR `FrameDiff` visual snapshot verification.

use aphrody_corelib::wyhash64;
use serde::{Deserialize, Serialize};

use crate::color::CraftColor;
use crate::geom::CraftRect;

/// Target GPU execution backend (`wgpu 30` native + WebGPU Wasm + headless CI null provider).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GpuBackendKind {
    WebGpu,
    Vulkan,
    Metal,
    Dx12,
    Null,
}

/// Browser rendering preference (WebGPU WGSL only; zero WebGL fallback).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WebBackendPreference {
    #[default]
    WebGpuOnly,
}

impl WebBackendPreference {
    /// Resolve the active browser backend given runtime WebGPU capability.
    #[must_use]
    pub const fn resolve(self, has_webgpu: bool) -> Option<GpuBackendKind> {
        match self {
            Self::WebGpuOnly => {
                if has_webgpu {
                    Some(GpuBackendKind::WebGpu)
                } else {
                    None
                }
            }
        }
    }
}

/// Provider-neutral GPU compute/render submission envelope.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GpuJob {
    pub label: String,
    pub width: u32,
    pub height: u32,
    pub clear_color: CraftColor,
    pub workgroups: [u32; 3],
}

/// Deterministic receipt returned by any [`GpuProvider`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GpuFrameReceipt {
    pub backend: GpuBackendKind,
    pub width: u32,
    pub height: u32,
    pub pixel_hash: u64,
}

/// Vendor-neutral GPU execution trait (allows `NullGpuProvider` in CI and `wgpu 30` at runtime).
pub trait GpuProvider {
    fn backend(&self) -> GpuBackendKind;
    fn submit(&mut self, job: &GpuJob) -> GpuFrameReceipt;
}

/// Deterministic headless software/null GPU provider for CI without GPU hardware.
#[derive(Debug, Default)]
pub struct NullGpuProvider {
    pub submitted_jobs: u64,
}

impl GpuProvider for NullGpuProvider {
    fn backend(&self) -> GpuBackendKind {
        GpuBackendKind::Null
    }

    fn submit(&mut self, job: &GpuJob) -> GpuFrameReceipt {
        self.submitted_jobs += 1;
        let frame = RgbaFrame::solid(job.width, job.height, job.clear_color);
        GpuFrameReceipt {
            backend: GpuBackendKind::Null,
            width: job.width,
            height: job.height,
            pixel_hash: frame.checksum(),
        }
    }
}

/// Packed RGBA8 framebuffer for deterministic headless rendering and visual snapshot diffing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RgbaFrame {
    width: u32,
    height: u32,
    pixels: Vec<u8>,
}

impl RgbaFrame {
    #[must_use]
    pub fn solid(width: u32, height: u32, color: CraftColor) -> Self {
        let count = (width as usize).saturating_mul(height as usize);
        let mut pixels = Vec::with_capacity(count.saturating_mul(4));
        for _ in 0..count {
            pixels.extend_from_slice(&[color.r, color.g, color.b, color.a]);
        }
        Self {
            width,
            height,
            pixels,
        }
    }

    #[must_use]
    pub fn from_rgba(width: u32, height: u32, pixels: Vec<u8>) -> Option<Self> {
        let expected = (width as usize)
            .checked_mul(height as usize)?
            .checked_mul(4)?;
        if pixels.len() != expected {
            return None;
        }
        Some(Self {
            width,
            height,
            pixels,
        })
    }

    #[must_use]
    pub const fn width(&self) -> u32 {
        self.width
    }

    #[must_use]
    pub const fn height(&self) -> u32 {
        self.height
    }

    #[must_use]
    pub fn as_bytes(&self) -> &[u8] {
        &self.pixels
    }

    #[must_use]
    pub fn checksum(&self) -> u64 {
        let seed = (u64::from(self.width) << 32) | u64::from(self.height);
        wyhash64(&self.pixels, seed)
    }

    /// Fill an axis-aligned rectangle clipped to frame bounds.
    pub fn fill_rect(&mut self, rect: CraftRect, color: CraftColor) {
        let x0 = (rect.x.floor().max(0.0) as u32).min(self.width);
        let y0 = (rect.y.floor().max(0.0) as u32).min(self.height);
        let x1 = (rect.max_x().ceil().max(0.0) as u32).min(self.width);
        let y1 = (rect.max_y().ceil().max(0.0) as u32).min(self.height);
        let stride = self.width as usize * 4;
        for y in y0..y1 {
            let row_start = y as usize * stride;
            for x in x0..x1 {
                let idx = row_start + x as usize * 4;
                self.pixels[idx] = color.r;
                self.pixels[idx + 1] = color.g;
                self.pixels[idx + 2] = color.b;
                self.pixels[idx + 3] = color.a;
            }
        }
    }
}

/// Visual snapshot diff report (`dify` / `egui_kittest`-style pixel verification).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct FrameDiff {
    pub total_pixels: u64,
    pub mismatched_pixels: u64,
    pub max_channel_delta: u8,
    pub mismatch_ratio: f64,
    pub psnr_db: f64,
}

impl FrameDiff {
    /// Compare two equal-sized RGBA8 byte slices with per-channel tolerance `tolerance`.
    #[must_use]
    pub fn compare_rgba(a: &[u8], b: &[u8], tolerance: u8) -> Option<Self> {
        if a.len() != b.len() || !a.len().is_multiple_of(4) {
            return None;
        }
        let total_pixels = (a.len() / 4) as u64;
        if total_pixels == 0 {
            return Some(Self {
                total_pixels: 0,
                mismatched_pixels: 0,
                max_channel_delta: 0,
                mismatch_ratio: 0.0,
                psnr_db: f64::INFINITY,
            });
        }
        let mut mismatched_pixels = 0u64;
        let mut max_channel_delta = 0u8;
        let mut sse = 0f64;

        for (pa, pb) in a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0.iter()) {
            let mut pixel_diff = false;
            for c in 0..4 {
                let d = pa[c].abs_diff(pb[c]);
                if d > max_channel_delta {
                    max_channel_delta = d;
                }
                if d > tolerance {
                    pixel_diff = true;
                }
                let df = f64::from(d);
                sse += df * df;
            }
            if pixel_diff {
                mismatched_pixels += 1;
            }
        }

        let mse = sse / (a.len() as f64);
        let psnr_db = if mse == 0.0 {
            f64::INFINITY
        } else {
            10.0 * ((255.0_f64 * 255.0_f64) / mse).log10()
        };

        Some(Self {
            total_pixels,
            mismatched_pixels,
            max_channel_delta,
            mismatch_ratio: (mismatched_pixels as f64) / (total_pixels as f64),
            psnr_db,
        })
    }

    #[must_use]
    pub fn compare_frames(a: &RgbaFrame, b: &RgbaFrame, tolerance: u8) -> Option<Self> {
        if a.width() != b.width() || a.height() != b.height() {
            return None;
        }
        Self::compare_rgba(a.as_bytes(), b.as_bytes(), tolerance)
    }

    #[must_use]
    pub fn is_within(&self, max_mismatch_ratio: f64) -> bool {
        self.mismatch_ratio <= max_mismatch_ratio
    }
}
