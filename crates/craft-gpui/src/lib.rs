//! GPUI-native edition of `storytold/craft-libs` (`color`, `geom`, `theme`, `ui-shell`).
//!
//! Headless core types (`CraftColor`, `CraftRect`, `CraftTheme`, `CraftShellSpec`) compile
//! with zero display-server dependencies and `#![forbid(unsafe_code)]`; enabling `--features gpui`
//! unlocks direct `gpui::Rgba` conversion and GPUI `Render` shell views.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout, Unaligned};

/// Packed 32-bit sRGB color (`0xRRGGBBAA`, `#[repr(C)]`, zero-copy POD).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    Serialize,
    Deserialize,
    FromBytes,
    IntoBytes,
    Immutable,
    KnownLayout,
    Unaligned,
)]
#[repr(C)]
pub struct CraftColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

impl CraftColor {
    #[must_use]
    pub const fn rgb(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b, a: 255 }
    }

    #[must_use]
    pub const fn from_hex24(rgb: u32) -> Self {
        Self::rgb(
            ((rgb >> 16) & 0xff) as u8,
            ((rgb >> 8) & 0xff) as u8,
            (rgb & 0xff) as u8,
        )
    }

    #[must_use]
    pub const fn to_hex24(self) -> u32 {
        ((self.r as u32) << 16) | ((self.g as u32) << 8) | (self.b as u32)
    }

    /// Relative luminance per WCAG 2.2.
    #[must_use]
    pub fn relative_luminance(self) -> f64 {
        let lin = |c: u8| {
            let s = f64::from(c) / 255.0;
            if s <= 0.04045 {
                s / 12.92
            } else {
                ((s + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * lin(self.r) + 0.7152 * lin(self.g) + 0.0722 * lin(self.b)
    }

    /// WCAG 2.2 contrast ratio between `self` and `other` in `[1.0, 21.0]`.
    #[must_use]
    pub fn contrast_ratio(self, other: Self) -> f64 {
        let l1 = self.relative_luminance();
        let l2 = other.relative_luminance();
        let (hi, lo) = if l1 >= l2 { (l1, l2) } else { (l2, l1) };
        (hi + 0.05) / (lo + 0.05)
    }

    #[cfg(feature = "gpui")]
    #[must_use]
    pub fn to_gpui_rgba(self) -> gpui::Rgba {
        gpui::Rgba {
            r: f32::from(self.r) / 255.0,
            g: f32::from(self.g) / 255.0,
            b: f32::from(self.b) / 255.0,
            a: f32::from(self.a) / 255.0,
        }
    }
}

/// Compact 2D rectangle matching `craft-geom` layout (`#[repr(C)]`, zero-copy safe).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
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
    pub fn contains(self, px: f32, py: f32) -> bool {
        px >= self.x && py >= self.y && px <= self.x + self.width && py <= self.y + self.height
    }
}

/// Pluggable design-system presets mirrored across Aphrody GPUI apps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CraftPreset {
    AstryxDark,
    KumoDark,
    ViceCitySunset,
}

/// Semantic theme tokens consumed by GPUI panels, toolbars, and canvases.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct CraftTheme {
    pub preset: CraftPreset,
    pub canvas: CraftColor,
    pub surface: CraftColor,
    pub border: CraftColor,
    pub foreground: CraftColor,
    pub accent: CraftColor,
}

impl CraftTheme {
    #[must_use]
    pub const fn resolve(preset: CraftPreset) -> Self {
        match preset {
            CraftPreset::AstryxDark => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0B0C10),
                surface: CraftColor::from_hex24(0x141720),
                border: CraftColor::from_hex24(0x262B38),
                foreground: CraftColor::from_hex24(0xF5F7FA),
                accent: CraftColor::from_hex24(0x3B82F6),
            },
            CraftPreset::KumoDark => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0E0F12),
                surface: CraftColor::from_hex24(0x17191E),
                border: CraftColor::from_hex24(0x2B2F3A),
                foreground: CraftColor::from_hex24(0xF8FAFC),
                accent: CraftColor::from_hex24(0xF6821F),
            },
            CraftPreset::ViceCitySunset => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0D0B14),
                surface: CraftColor::from_hex24(0x181326),
                border: CraftColor::from_hex24(0x32264D),
                foreground: CraftColor::from_hex24(0xFAF8FC),
                accent: CraftColor::from_hex24(0xFF2E93),
            },
        }
    }

    #[must_use]
    pub fn passes_wcag_aa(self) -> bool {
        self.foreground.contrast_ratio(self.canvas) >= 4.5
            && self.foreground.contrast_ratio(self.surface) >= 4.5
    }
}

/// Shell layout descriptor for a Craft GPUI workspace window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CraftShellSpec {
    pub title: String,
    pub theme: CraftTheme,
    pub viewport: CraftRect,
    pub sidebar_width: f32,
}

impl CraftShellSpec {
    #[must_use]
    pub fn new(title: impl Into<String>, preset: CraftPreset) -> Self {
        Self {
            title: title.into(),
            theme: CraftTheme::resolve(preset),
            viewport: CraftRect::new(0.0, 0.0, 1440.0, 900.0),
            sidebar_width: 280.0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_presets_meet_wcag_aa_contrast() {
        for preset in [
            CraftPreset::AstryxDark,
            CraftPreset::KumoDark,
            CraftPreset::ViceCitySunset,
        ] {
            let theme = CraftTheme::resolve(preset);
            assert!(theme.passes_wcag_aa(), "preset {preset:?} failed WCAG AA");
        }
    }

    #[test]
    fn rect_hit_testing_and_zerocopy_roundtrip() {
        let r = CraftRect::new(10.0, 20.0, 100.0, 50.0);
        assert!(r.contains(50.0, 40.0));
        assert!(!r.contains(5.0, 40.0));
        let bytes = r.as_bytes();
        let decoded = CraftRect::read_from_bytes(bytes).expect("zerocopy decode");
        assert_eq!(decoded, r);
    }
}
