//! Pluggable semantic design-system themes and workspace shell descriptors.

use serde::{Deserialize, Serialize};

use crate::color::CraftColor;
use crate::geom::CraftRect;

/// Pluggable design-system presets mirrored across Aphrody GPUI & Craft apps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CraftPreset {
    AstryxDark,
    KumoDark,
    ViceCitySunset,
    StudioLight,
}

/// Semantic theme tokens consumed by panels, toolbars, and canvases.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct CraftTheme {
    pub preset: CraftPreset,
    pub canvas: CraftColor,
    pub surface: CraftColor,
    pub elevated: CraftColor,
    pub border: CraftColor,
    pub foreground: CraftColor,
    pub muted: CraftColor,
    pub accent: CraftColor,
    pub danger: CraftColor,
    pub warning: CraftColor,
    pub success: CraftColor,
}

impl CraftTheme {
    #[must_use]
    pub const fn resolve(preset: CraftPreset) -> Self {
        match preset {
            CraftPreset::AstryxDark => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0B0C10),
                surface: CraftColor::from_hex24(0x141720),
                elevated: CraftColor::from_hex24(0x1C2130),
                border: CraftColor::from_hex24(0x262B38),
                foreground: CraftColor::from_hex24(0xF5F7FA),
                muted: CraftColor::from_hex24(0xA0A8B8),
                accent: CraftColor::from_hex24(0x3B82F6),
                danger: CraftColor::from_hex24(0xEF4444),
                warning: CraftColor::from_hex24(0xF59E0B),
                success: CraftColor::from_hex24(0x22C55E),
            },
            CraftPreset::KumoDark => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0E0F12),
                surface: CraftColor::from_hex24(0x17191E),
                elevated: CraftColor::from_hex24(0x20232B),
                border: CraftColor::from_hex24(0x2B2F3A),
                foreground: CraftColor::from_hex24(0xF8FAFC),
                muted: CraftColor::from_hex24(0x9CA3AF),
                accent: CraftColor::from_hex24(0xF6821F),
                danger: CraftColor::from_hex24(0xF87171),
                warning: CraftColor::from_hex24(0xFBBF24),
                success: CraftColor::from_hex24(0x34D399),
            },
            CraftPreset::ViceCitySunset => Self {
                preset,
                canvas: CraftColor::from_hex24(0x0D0B14),
                surface: CraftColor::from_hex24(0x181326),
                elevated: CraftColor::from_hex24(0x231B38),
                border: CraftColor::from_hex24(0x32264D),
                foreground: CraftColor::from_hex24(0xFAF8FC),
                muted: CraftColor::from_hex24(0xB8A9D1),
                accent: CraftColor::from_hex24(0xFF2E93),
                danger: CraftColor::from_hex24(0xFF4D6D),
                warning: CraftColor::from_hex24(0xFFB703),
                success: CraftColor::from_hex24(0x06D6A0),
            },
            CraftPreset::StudioLight => Self {
                preset,
                canvas: CraftColor::from_hex24(0xF8FAFC),
                surface: CraftColor::from_hex24(0xFFFFFF),
                elevated: CraftColor::from_hex24(0xF1F5F9),
                border: CraftColor::from_hex24(0xCBD5E1),
                foreground: CraftColor::from_hex24(0x0F172A),
                muted: CraftColor::from_hex24(0x475569),
                accent: CraftColor::from_hex24(0x2563EB),
                danger: CraftColor::from_hex24(0xDC2626),
                warning: CraftColor::from_hex24(0xD97706),
                success: CraftColor::from_hex24(0x16A34A),
            },
        }
    }

    #[must_use]
    pub fn passes_wcag_aa(self) -> bool {
        self.foreground.contrast_ratio(self.canvas) >= 4.5
            && self.foreground.contrast_ratio(self.surface) >= 4.5
            && self.muted.contrast_ratio(self.canvas) >= 4.5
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
