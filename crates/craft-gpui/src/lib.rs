//! Headless-first creative engine & GPUI/WebGPU/`egui`-interoperable UI contract.
//!
//! Unites proven patterns from `storytold/craft-libs`, `zed-industries/zed/crates/gpui_web`,
//! `emilk/egui` v0.37 (`AccessKit` + `egui_kittest`), and `gpui-fast` with `#![forbid(unsafe_code)]`:
//! - [`color`]: zero-copy `CraftColor`, perceptual OKLab/OKLCH interpolation, WCAG 2.2 contrast
//! - [`geom`]: zero-copy `CraftPoint`/`CraftSize`/`CraftRect`, infinite-canvas `CraftViewport`
//! - [`theme`]: pluggable `CraftPreset`/`CraftTheme`/`CraftShellSpec`
//! - [`tracked`]: `Tracked<T>` revision counter, deterministic 128-bit `MemoKey`, bounded `MemoCache`
//! - [`command`]: command-first `CommandRegistry`, `AutomationSandbox`, AccessKit-style `SemanticTree`
//! - [`gpu`]: provider-neutral `GpuProvider` / `NullGpuProvider`, `WebBackendPreference`, `RgbaFrame` & `FrameDiff`
//! - [`web`]: `gpui_web`-aligned `CanvasFontFallback`, 512-char coalesced `ImeMirrorState`, `WebCapabilities`

#![forbid(unsafe_code)]

pub mod color;
pub mod command;
pub mod geom;
pub mod gpu;
pub mod theme;
pub mod tracked;
pub mod web;

pub use color::{CraftColor, Oklab, Oklch};
pub use command::{
    AutomationSandbox, CommandDescriptor, CommandError, CommandInvocation, CommandOutput,
    CommandRegistry, SemanticNode, SemanticRole, SemanticTree,
};
pub use geom::{CraftPoint, CraftRect, CraftSize, CraftViewport};
pub use gpu::{
    FrameDiff, GpuBackendKind, GpuFrameReceipt, GpuJob, GpuProvider, NullGpuProvider, RgbaFrame,
    WebBackendPreference,
};
pub use theme::{CraftPreset, CraftShellSpec, CraftTheme};
pub use tracked::{MemoCache, MemoKey, Revision, Tracked};
pub use web::{
    CANVAS_FONT_BIT, CanvasFontFallback, IME_CONTEXT_CHARS, IME_EDGE_MARGIN, ImeMirrorSnapshot,
    ImeMirrorState, MainThreadPriority, WebCapabilities, WebThreadingMode,
    decode_canvas_font_index, encode_canvas_font_id, is_canvas_fallback_eligible,
    is_canvas_font_id,
};

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use zerocopy::{FromBytes, IntoBytes};

    use super::*;

    #[test]
    fn all_presets_meet_wcag_aa_contrast() {
        for preset in [
            CraftPreset::AstryxDark,
            CraftPreset::KumoDark,
            CraftPreset::ViceCitySunset,
            CraftPreset::StudioLight,
        ] {
            let theme = CraftTheme::resolve(preset);
            assert!(theme.passes_wcag_aa(), "preset {preset:?} failed WCAG AA");
        }
    }

    #[test]
    fn oklch_roundtrip_and_perceptual_lerp() {
        let accent = CraftColor::from_hex24(0xFF2E93);
        let roundtrip = CraftColor::from_oklch(accent.to_oklch());
        assert!(accent.r.abs_diff(roundtrip.r) <= 1);
        assert!(accent.g.abs_diff(roundtrip.g) <= 1);
        assert!(accent.b.abs_diff(roundtrip.b) <= 1);

        let blue = CraftColor::from_hex24(0x3B82F6);
        let mid = accent.lerp_oklch(blue, 0.5);
        assert_ne!(mid, accent);
        assert_ne!(mid, blue);
        assert_eq!(accent.lerp_oklch(blue, 0.0), roundtrip);
    }

    #[test]
    fn rect_viewport_zoom_anchor_and_zerocopy() {
        let r = CraftRect::new(10.0, 20.0, 100.0, 50.0);
        assert!(r.contains(50.0, 40.0));
        assert!(!r.contains(5.0, 40.0));
        assert!(r.intersects(CraftRect::new(90.0, 60.0, 30.0, 30.0)));
        assert_eq!(r.inset(5.0), CraftRect::new(15.0, 25.0, 90.0, 40.0));
        let bytes = r.as_bytes();
        let decoded = CraftRect::read_from_bytes(bytes).expect("zerocopy decode");
        assert_eq!(decoded, r);

        let mut vp = CraftViewport::new(1440.0, 900.0, 2.0);
        assert_eq!(vp.physical_size(4096), (2880, 1800));
        assert_eq!(vp.physical_size(2048), (2048, 1800));
        let anchor = CraftPoint::new(320.0, 240.0);
        let before = vp.screen_to_world(anchor);
        vp.zoom_at(anchor, 2.0, 0.1, 16.0);
        let after = vp.screen_to_world(anchor);
        assert!((before.x - after.x).abs() < 1e-3);
        assert!((before.y - after.y).abs() < 1e-3);
    }

    #[test]
    fn tracked_revision_and_memo_cache_hit_rate() {
        let mut model = Tracked::new(42u32);
        let r1 = model.revision();
        assert!(!model.set_if_changed(42));
        assert_eq!(model.revision(), r1);
        assert!(model.set_if_changed(99));
        let r2 = model.revision();
        assert!(r2 > r1);

        let mut cache = MemoCache::with_capacity(2);
        let k1 = MemoKey::compute("inspector", &[r1], b"width=280");
        let k2 = MemoKey::compute("inspector", &[r2], b"width=280");
        assert_ne!(k1, k2);

        assert_eq!(*cache.get_or_insert_with(k1, || "v1"), "v1");
        assert_eq!(*cache.get_or_insert_with(k1, || "stale"), "v1");
        assert_eq!(cache.hits(), 1);
        assert_eq!(cache.misses(), 1);
    }

    #[test]
    fn command_registry_sandbox_and_semantic_tree() {
        let base = std::env::temp_dir();
        let read_root = base.join("aphrody-craft-sandbox-read");
        let write_root = base.join("aphrody-craft-sandbox-write");
        let sandbox = AutomationSandbox::new(&read_root, &write_root).expect("valid roots");
        assert!(sandbox.resolve_read("doc.json").is_ok());
        assert!(matches!(
            sandbox.resolve_read("../../etc/passwd"),
            Err(CommandError::SandboxViolation { scope: "read", .. })
        ));
        assert!(matches!(
            sandbox.resolve_write("/tmp/escape.txt"),
            Err(CommandError::SandboxViolation { scope: "write", .. })
        ));
        assert!(AutomationSandbox::new("relative/read", "/abs/write").is_err());

        let mut state = Tracked::new(String::from("untitled"));
        let mut registry = CommandRegistry::new();
        registry.register(
            CommandDescriptor {
                id: "doc.rename".into(),
                title: "Rename Document".into(),
                shortcut: Some("F2".into()),
                mutates_state: true,
            },
            |s: &mut Tracked<String>, args| {
                let name = args.get("name").cloned().unwrap_or_else(|| "demo".into());
                let changed = s.set_if_changed(name.clone());
                Ok(CommandOutput {
                    id: "doc.rename".into(),
                    message: format!("renamed to {name}"),
                    revision_bumped: changed,
                })
            },
        );
        let mut args = BTreeMap::new();
        args.insert("name".into(), "scene-01".into());
        let out = registry
            .dispatch(
                &mut state,
                &CommandInvocation {
                    id: "doc.rename".into(),
                    args,
                },
            )
            .expect("dispatch");
        assert!(out.revision_bumped);
        assert_eq!(state.get(), "scene-01");

        let mut tree = SemanticTree::new();
        tree.insert(SemanticNode {
            id: 1,
            role: SemanticRole::Window,
            label: "Studio".into(),
            bounds: CraftRect::new(0.0, 0.0, 1280.0, 720.0),
            command_id: None,
            focused: false,
            disabled: false,
            children: vec![2],
        });
        tree.insert(SemanticNode {
            id: 2,
            role: SemanticRole::Button,
            label: "Export PNG".into(),
            bounds: CraftRect::new(16.0, 16.0, 120.0, 36.0),
            command_id: Some("export.png".into()),
            focused: true,
            disabled: false,
            children: vec![],
        });
        assert_eq!(tree.find_by_label("Export PNG").map(|n| n.id), Some(2));
        assert_eq!(tree.hit_test(40.0, 30.0).map(|n| n.id), Some(2));
        assert_eq!(tree.hit_test(500.0, 500.0).map(|n| n.id), Some(1));
    }

    #[test]
    fn gpu_null_provider_webgpu_only_and_frame_diff() {
        assert_eq!(WebBackendPreference::WebGpuOnly.resolve(false), None);
        assert_eq!(
            WebBackendPreference::WebGpuOnly.resolve(true),
            Some(GpuBackendKind::WebGpu)
        );

        let mut gpu = NullGpuProvider::default();
        let receipt = gpu.submit(&GpuJob {
            label: "clear".into(),
            width: 16,
            height: 16,
            clear_color: CraftColor::from_hex24(0x0B0C10),
            workgroups: [1, 1, 1],
        });
        assert_eq!(receipt.backend, GpuBackendKind::Null);
        assert_eq!(gpu.submitted_jobs, 1);

        let a = RgbaFrame::solid(8, 8, CraftColor::rgb(10, 20, 30));
        let mut b = a.clone();
        b.fill_rect(
            CraftRect::new(0.0, 0.0, 2.0, 2.0),
            CraftColor::rgb(250, 20, 30),
        );
        let diff = FrameDiff::compare_frames(&a, &b, 0).expect("valid diff");
        assert_eq!(diff.total_pixels, 64);
        assert_eq!(diff.mismatched_pixels, 4);
        assert_eq!(diff.max_channel_delta, 240);
        assert!(diff.psnr_db.is_finite());
    }

    #[test]
    fn web_canvas_fallback_ime_mirror_and_threading() {
        let fid = encode_canvas_font_id(7);
        assert!(is_canvas_font_id(fid));
        assert_eq!(decode_canvas_font_index(fid), Some(7));
        assert!(is_canvas_fallback_eligible('🚀', CanvasFontFallback::Emoji));
        assert!(!is_canvas_fallback_eligible(
            '漢',
            CanvasFontFallback::Emoji
        ));
        assert!(is_canvas_fallback_eligible(
            '漢',
            CanvasFontFallback::EmojiAndCjk
        ));
        assert!(!is_canvas_fallback_eligible(
            'A',
            CanvasFontFallback::EmojiAndCjk
        ));

        let long_doc = "a".repeat(2048);
        let mut ime = ImeMirrorState::new();
        ime.schedule_sync(&long_doc, 1000, 1000);
        ime.schedule_sync(&long_doc, 1005, 1005);
        // Coalesced into 1 DOM flush per event-loop turn.
        let snap = ime.flush_sync().expect("first flush");
        assert_eq!(ime.sync_count(), 1);
        assert_eq!(snap.text.len(), IME_CONTEXT_CHARS * 2);
        assert!(ime.flush_sync().is_none());

        let caps = WebCapabilities {
            shared_array_buffer: true,
            atomics: true,
            shared_wasm_memory: true,
            atomics_wait_async: true,
            webgpu: true,
            offscreen_canvas: true,
        };
        assert_eq!(
            caps.resolve_threading(),
            WebThreadingMode::MultiThreadedWaitAsync
        );
        assert_eq!(
            WebCapabilities::default().resolve_threading(),
            WebThreadingMode::SingleThreadedFallback
        );
    }
}
