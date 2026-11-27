//! Real `pop-os/cosmic-text` 0.19 shaping & layout engine for AUI.

use cosmic_text::{Attrs, Buffer, Family, FontSystem, Metrics, Shaping, Wrap};
use serde::{Deserialize, Serialize};

/// Measured result of shaping a UTF-8 text block through `cosmic-text`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ShapedTextMetrics {
    pub width_px: f32,
    pub height_px: f32,
    pub line_count: usize,
    pub glyph_count: usize,
}

/// Shared `cosmic-text` font database & shaper (no system-font scan required in headless tests).
pub struct AuiTextEngine {
    font_system: FontSystem,
}

impl std::fmt::Debug for AuiTextEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AuiTextEngine").finish_non_exhaustive()
    }
}

impl Default for AuiTextEngine {
    fn default() -> Self {
        Self::new_headless()
    }
}

impl AuiTextEngine {
    /// Create a fast, deterministic headless `cosmic-text` engine (no OS font scan).
    #[must_use]
    pub fn new_headless() -> Self {
        let db = cosmic_text::fontdb::Database::new();
        Self {
            font_system: FontSystem::new_with_locale_and_db("en-US".to_owned(), db),
        }
    }

    /// Create a system-backed `cosmic-text` engine loading OS fonts.
    #[must_use]
    pub fn new_system() -> Self {
        Self {
            font_system: FontSystem::new(),
        }
    }

    /// Load an in-memory TTF/OTF/WOFF font face into the `cosmic-text` database.
    pub fn load_font_bytes(&mut self, bytes: Vec<u8>) {
        self.font_system.db_mut().load_font_data(bytes);
    }

    /// Shape and lay out `text` inside `max_width_px` using `cosmic-text::Buffer`.
    /// When no font faces are loaded (headless CI without OS fonts), falls back
    /// deterministically to metric-derived line counts instead of panicking.
    pub fn measure(
        &mut self,
        text: &str,
        font_size_px: f32,
        line_height_px: f32,
        max_width_px: Option<f32>,
    ) -> ShapedTextMetrics {
        let font_size = font_size_px.max(1.0);
        let line_height = line_height_px.max(1.0);
        if self.font_system.db().is_empty() {
            let lines: Vec<&str> = text.split('\n').collect();
            let line_count = lines.len().max(1);
            let max_chars = lines.iter().map(|l| l.chars().count()).max().unwrap_or(0);
            let glyph_count: usize = lines.iter().map(|l| l.chars().count()).sum();
            let raw_w = (max_chars as f32) * font_size * 0.55;
            let width_px = max_width_px.map_or(raw_w, |cap| raw_w.min(cap));
            return ShapedTextMetrics {
                width_px,
                height_px: (line_count as f32) * line_height,
                line_count,
                glyph_count,
            };
        }
        let metrics = Metrics::new(font_size, line_height);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        buffer.set_wrap(Wrap::WordOrGlyph);
        buffer.set_size(max_width_px, None);
        buffer.set_text(
            text,
            &Attrs::new().family(Family::SansSerif),
            Shaping::Advanced,
            None,
        );
        buffer.shape_until_scroll(&mut self.font_system, false);

        let mut max_w: f32 = 0.0;
        let mut line_count: usize = 0;
        let mut glyph_count: usize = 0;
        for run in buffer.layout_runs() {
            line_count += 1;
            if run.line_w > max_w {
                max_w = run.line_w;
            }
            glyph_count += run.glyphs.len();
        }
        let height_px = (line_count.max(1) as f32) * metrics.line_height;
        ShapedTextMetrics {
            width_px: max_w,
            height_px,
            line_count: line_count.max(1),
            glyph_count,
        }
    }
}
