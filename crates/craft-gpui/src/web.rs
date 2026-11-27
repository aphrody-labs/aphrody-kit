//! Browser/Wasm primitives modeled on `zed-industries/zed/crates/gpui_web`:
//! - High-bit disjoint `OffscreenCanvas` font fallback (`CANVAS_FONT_BIT`, Emoji / CJK)
//! - 512 UTF-16 sliding-window coalesced `<textarea>` `ImeMirrorState`
//! - `SharedArrayBuffer` / `Atomics.waitAsync` threading degradation & mailbox priorities

use serde::{Deserialize, Serialize};

/// High bit reserving a disjoint `FontId` namespace for browser `OffscreenCanvas` fallback glyphs.
pub const CANVAS_FONT_BIT: usize = 1 << (usize::BITS - 1);

/// UTF-16 code units mirrored on each side of the caret in the hidden browser `<textarea>`.
pub const IME_CONTEXT_CHARS: usize = 512;

/// Distance from the mirrored window edge before rebuilding the `<textarea>` mirror.
pub const IME_EDGE_MARGIN: usize = 128;

/// Controls browser-font fallback when bundled fonts lack a glyph or its emoji presentation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CanvasFontFallback {
    Disabled,
    #[default]
    Emoji,
    EmojiAndCjk,
}

#[inline]
#[must_use]
pub const fn is_canvas_font_id(font_id: usize) -> bool {
    (font_id & CANVAS_FONT_BIT) != 0
}

#[inline]
#[must_use]
pub const fn encode_canvas_font_id(index: usize) -> usize {
    index | CANVAS_FONT_BIT
}

#[inline]
#[must_use]
pub const fn decode_canvas_font_index(font_id: usize) -> Option<usize> {
    if is_canvas_font_id(font_id) {
        Some(font_id & !CANVAS_FONT_BIT)
    } else {
        None
    }
}

/// Fast Unicode block classifier for `OffscreenCanvas` Emoji / CJK glyph fallback eligibility.
#[must_use]
pub fn is_canvas_fallback_eligible(ch: char, mode: CanvasFontFallback) -> bool {
    let cp = ch as u32;
    let is_emoji = matches!(
        cp,
        0x2300..=0x23FF
            | 0x2600..=0x27BF
            | 0x1F000..=0x1FAFF
            | 0xFE0F
            | 0x200D
    );
    let is_cjk = matches!(
        cp,
        0x3000..=0x30FF
            | 0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xAC00..=0xD7AF
            | 0xF900..=0xFAFF
            | 0x20000..=0x2A6DF
    );
    match mode {
        CanvasFontFallback::Disabled => false,
        CanvasFontFallback::Emoji => is_emoji,
        CanvasFontFallback::EmojiAndCjk => is_emoji || is_cjk,
    }
}

/// Snapshot applied to the private hidden `<textarea>` at most once per browser event-loop turn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImeMirrorSnapshot {
    pub window_start_utf16: usize,
    pub window_end_utf16: usize,
    pub text: String,
    pub selection_start: usize,
    pub selection_end: usize,
}

/// Pure-Rust coalesced state machine for `gpui_web`'s hidden `<textarea>` IME mirror.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct ImeMirrorState {
    window_start_utf16: usize,
    window_end_utf16: usize,
    mirrored_text: String,
    selection_start: usize,
    selection_end: usize,
    pending_sync: bool,
    sync_count: u64,
}

impl ImeMirrorState {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub const fn sync_count(&self) -> u64 {
        self.sync_count
    }

    #[must_use]
    pub const fn has_pending_sync(&self) -> bool {
        self.pending_sync
    }

    /// Compute UTF-16 slice bounds centered on `caret_utf16` with `IME_CONTEXT_CHARS` per side.
    #[must_use]
    pub fn compute_window_bounds(total_utf16: usize, caret_utf16: usize) -> (usize, usize) {
        let clamped_caret = caret_utf16.min(total_utf16);
        let start = clamped_caret.saturating_sub(IME_CONTEXT_CHARS);
        let end = clamped_caret
            .saturating_add(IME_CONTEXT_CHARS)
            .min(total_utf16);
        (start, end)
    }

    /// Schedule a coalesced sync from document text and UTF-16 selection offsets.
    /// Avoids rewriting the DOM window if the selection stays safely away from window edges
    /// and the mirrored slice is unchanged.
    pub fn schedule_sync(&mut self, full_text: &str, sel_start_utf16: usize, sel_end_utf16: usize) {
        let utf16_units: Vec<u16> = full_text.encode_utf16().collect();
        let total = utf16_units.len();
        let sel_a = sel_start_utf16.min(total);
        let sel_b = sel_end_utf16.min(total);
        let caret = sel_b;

        let needs_recenter = self.mirrored_text.is_empty()
            || (self.window_start_utf16 > 0
                && sel_a < self.window_start_utf16.saturating_add(IME_EDGE_MARGIN))
            || (self.window_end_utf16 < total
                && sel_b.saturating_add(IME_EDGE_MARGIN) > self.window_end_utf16)
            || self.window_end_utf16 > total;

        let (start, end) = if needs_recenter {
            Self::compute_window_bounds(total, caret)
        } else {
            (self.window_start_utf16, self.window_end_utf16)
        };

        let next_text = String::from_utf16_lossy(&utf16_units[start..end]);
        let rel_start = sel_a.saturating_sub(start);
        let rel_end = sel_b.saturating_sub(start);

        if next_text != self.mirrored_text
            || start != self.window_start_utf16
            || end != self.window_end_utf16
            || rel_start != self.selection_start
            || rel_end != self.selection_end
        {
            self.window_start_utf16 = start;
            self.window_end_utf16 = end;
            self.mirrored_text = next_text;
            self.selection_start = rel_start;
            self.selection_end = rel_end;
            self.pending_sync = true;
        }
    }

    /// Flush at most once per event-loop turn to the DOM `<textarea>`.
    pub fn flush_sync(&mut self) -> Option<ImeMirrorSnapshot> {
        if !self.pending_sync {
            return None;
        }
        self.pending_sync = false;
        self.sync_count += 1;
        Some(ImeMirrorSnapshot {
            window_start_utf16: self.window_start_utf16,
            window_end_utf16: self.window_end_utf16,
            text: self.mirrored_text.clone(),
            selection_start: self.selection_start,
            selection_end: self.selection_end,
        })
    }
}

/// Detected browser threading capabilities (`COOP`/`COEP` + `SharedArrayBuffer` + `Atomics.waitAsync`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct WebCapabilities {
    pub shared_array_buffer: bool,
    pub atomics: bool,
    pub shared_wasm_memory: bool,
    pub atomics_wait_async: bool,
    pub webgpu: bool,
    pub webgl2: bool,
    pub offscreen_canvas: bool,
}

/// Active browser scheduler mode resolved from [`WebCapabilities`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WebThreadingMode {
    MultiThreadedWaitAsync,
    MultiThreadedPolling,
    SingleThreadedFallback,
}

impl WebCapabilities {
    #[must_use]
    pub const fn resolve_threading(self) -> WebThreadingMode {
        if self.shared_array_buffer && self.atomics && self.shared_wasm_memory {
            if self.atomics_wait_async {
                WebThreadingMode::MultiThreadedWaitAsync
            } else {
                WebThreadingMode::MultiThreadedPolling
            }
        } else {
            WebThreadingMode::SingleThreadedFallback
        }
    }
}

/// Priority lanes mirroring `gpui_web`'s `MainThreadMailbox`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MainThreadPriority {
    Realtime = 0,
    High = 1,
    Medium = 2,
    Low = 3,
    Idle = 4,
}
