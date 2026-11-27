//! Zero-copy 2D geometry (`CraftPoint`, `CraftSize`, `CraftRect`) and infinite-canvas `CraftViewport`.

use serde::{Deserialize, Serialize};
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout};

/// Compact 2D point (`#[repr(C)]`, zero-copy safe).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Default,
    Serialize,
    Deserialize,
    FromBytes,
    IntoBytes,
    Immutable,
    KnownLayout,
)]
#[repr(C)]
pub struct CraftPoint {
    pub x: f32,
    pub y: f32,
}

impl CraftPoint {
    #[must_use]
    pub const fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }
}

/// Compact 2D size (`#[repr(C)]`, zero-copy safe).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Default,
    Serialize,
    Deserialize,
    FromBytes,
    IntoBytes,
    Immutable,
    KnownLayout,
)]
#[repr(C)]
pub struct CraftSize {
    pub width: f32,
    pub height: f32,
}

impl CraftSize {
    #[must_use]
    pub const fn new(width: f32, height: f32) -> Self {
        Self { width, height }
    }
}

/// Compact 2D rectangle matching `craft-geom` layout (`#[repr(C)]`, zero-copy safe).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Default,
    Serialize,
    Deserialize,
    FromBytes,
    IntoBytes,
    Immutable,
    KnownLayout,
)]
#[repr(C)]
pub struct CraftRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

// Compile-time zero-copy ABI layout proofs (zero hidden padding across C/WGSL/Wasm).
const _: () = assert!(size_of::<CraftPoint>() == 8 && align_of::<CraftPoint>() == 4);
const _: () = assert!(size_of::<CraftSize>() == 8 && align_of::<CraftSize>() == 4);
const _: () = assert!(size_of::<CraftRect>() == 16 && align_of::<CraftRect>() == 4);

impl CraftRect {
    #[must_use]
    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    #[must_use]
    pub fn max_x(self) -> f32 {
        self.x + self.width
    }

    #[must_use]
    pub fn max_y(self) -> f32 {
        self.y + self.height
    }

    #[must_use]
    pub fn contains(self, px: f32, py: f32) -> bool {
        px >= self.x && py >= self.y && px <= self.max_x() && py <= self.max_y()
    }

    #[must_use]
    pub fn intersects(self, other: Self) -> bool {
        self.x < other.max_x()
            && self.max_x() > other.x
            && self.y < other.max_y()
            && self.max_y() > other.y
    }

    #[must_use]
    pub fn inset(self, amount: f32) -> Self {
        Self {
            x: self.x + amount,
            y: self.y + amount,
            width: (self.width - 2.0 * amount).max(0.0),
            height: (self.height - 2.0 * amount).max(0.0),
        }
    }

    #[must_use]
    pub fn union(self, other: Self) -> Self {
        let min_x = self.x.min(other.x);
        let min_y = self.y.min(other.y);
        let max_x = self.max_x().max(other.max_x());
        let max_y = self.max_y().max(other.max_y());
        Self::new(
            min_x,
            min_y,
            (max_x - min_x).max(0.0),
            (max_y - min_y).max(0.0),
        )
    }
}

/// Pan/zoom camera and HiDPI scale mapping for infinite canvases (`craft-ui-canvas` / `gpui_web`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct CraftViewport {
    pub bounds: CraftRect,
    pub scale_factor: f32,
    pub pan: CraftPoint,
    pub zoom: f32,
}

impl CraftViewport {
    #[must_use]
    pub const fn new(width: f32, height: f32, scale_factor: f32) -> Self {
        Self {
            bounds: CraftRect::new(0.0, 0.0, width, height),
            scale_factor,
            pan: CraftPoint::new(0.0, 0.0),
            zoom: 1.0,
        }
    }

    /// Physical device pixel dimensions clamped to `max_texture_dimension` (WebGPU/WebGL2 safe, NaN/Inf-proof).
    #[must_use]
    pub fn physical_size(self, max_texture_dimension: u32) -> (u32, u32) {
        let cap = max_texture_dimension.max(1);
        let s = if self.scale_factor.is_finite() {
            self.scale_factor.clamp(0.25, 16.0)
        } else {
            1.0
        };
        let clamp_dim = |logical: f32| -> u32 {
            if !logical.is_finite() {
                return 1;
            }
            let px = (f64::from(logical) * f64::from(s))
                .round()
                .clamp(1.0, f64::from(cap));
            px as u32
        };
        (clamp_dim(self.bounds.width), clamp_dim(self.bounds.height))
    }

    /// Transform world canvas coordinates into logical viewport coordinates.
    #[must_use]
    pub fn world_to_screen(self, world: CraftPoint) -> CraftPoint {
        CraftPoint::new(
            (world.x - self.pan.x) * self.zoom + self.bounds.x,
            (world.y - self.pan.y) * self.zoom + self.bounds.y,
        )
    }

    /// Transform logical viewport coordinates into world canvas coordinates.
    #[must_use]
    pub fn screen_to_world(self, screen: CraftPoint) -> CraftPoint {
        let z = self.zoom.max(1e-4);
        CraftPoint::new(
            (screen.x - self.bounds.x) / z + self.pan.x,
            (screen.y - self.bounds.y) / z + self.pan.y,
        )
    }

    /// Zoom around a fixed screen focal point without cursor drift (ignores non-finite inputs).
    pub fn zoom_at(
        &mut self,
        screen_anchor: CraftPoint,
        factor: f32,
        min_zoom: f32,
        max_zoom: f32,
    ) {
        if !factor.is_finite()
            || factor <= 0.0
            || !min_zoom.is_finite()
            || !max_zoom.is_finite()
            || !screen_anchor.x.is_finite()
            || !screen_anchor.y.is_finite()
        {
            return;
        }
        let lo = min_zoom.max(1e-4);
        let hi = max_zoom.max(lo);
        let world_before = self.screen_to_world(screen_anchor);
        self.zoom = (self.zoom * factor).clamp(lo, hi);
        let world_after = self.screen_to_world(screen_anchor);
        self.pan.x += world_before.x - world_after.x;
        self.pan.y += world_before.y - world_after.y;
    }
}
