//! Stable C ABI (`cdylib` / `staticlib`) over `aphrody-corelib` and `aphrody-craft-gpui`.
//!
//! All unsafe raw-pointer boundaries are isolated in this crate; upstream logic remains
//! `#![forbid(unsafe_code)]`.

use std::slice;

use aphrody_corelib::{verify_frame, wyhash64};
use aphrody_craft_gpui::{CraftColor, FrameDiff, ImeMirrorState};
use libc::size_t;

/// ABI version (`major << 16 | minor`). Minor bump to `1.1` for additive Craft OKLCH/diff/IME symbols.
pub const ABI_VERSION: u32 = (1 << 16) | 1;

#[unsafe(no_mangle)]
pub extern "C" fn aphrody_abi_version() -> u32 {
    ABI_VERSION
}

/// Deterministic 64-bit Wyhash over a C byte buffer.
///
/// # Safety
/// If `len > 0`, `ptr` must be valid for reads of `len` bytes and `len <= isize::MAX as usize`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_wyhash64(ptr: *const u8, len: size_t, seed: u64) -> u64 {
    if ptr.is_null() || len == 0 || len > isize::MAX as usize {
        return wyhash64(&[], seed);
    }
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    wyhash64(bytes, seed)
}

/// Verify a zero-copy `FrameHeader || payload` buffer.
/// Returns `0` when valid, or a negative status code on failure.
///
/// # Safety
/// If `len > 0`, `ptr` must be valid for reads of `len` bytes and `len <= isize::MAX as usize`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_frame_verify(ptr: *const u8, len: size_t) -> i32 {
    if ptr.is_null() || len == 0 || len > isize::MAX as usize {
        return -1;
    }
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    match verify_frame(bytes) {
        Ok(_) => 0,
        Err(_) => -2,
    }
}

/// Compute WCAG 2.2 contrast ratio multiplied by 100 (e.g. `2100` for black on white).
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_craft_theme_contrast_x100(fg_rgb: u32, bg_rgb: u32) -> u32 {
    let fg = CraftColor::from_hex24(fg_rgb);
    let bg = CraftColor::from_hex24(bg_rgb);
    (fg.contrast_ratio(bg) * 100.0).round() as u32
}

/// Perceptually uniform OKLCH interpolation between two 24-bit sRGB hex colors (`t_x1000` in `[0, 1000]`).
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_craft_oklch_lerp_rgb(c1_rgb: u32, c2_rgb: u32, t_x1000: u32) -> u32 {
    let c1 = CraftColor::from_hex24(c1_rgb);
    let c2 = CraftColor::from_hex24(c2_rgb);
    let t = f64::from(t_x1000.min(1000)) / 1000.0;
    c1.lerp_oklch(c2, t).to_hex24()
}

/// Count mismatched RGBA8 pixels between two equal-sized buffers with per-channel `tolerance`.
/// Returns `-1` if pointers are null, `byte_len` is not a multiple of 4, or exceeds `isize::MAX`.
///
/// # Safety
/// If `byte_len > 0`, both `a_ptr` and `b_ptr` must be valid for reads of `byte_len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_craft_frame_diff_pixels(
    a_ptr: *const u8,
    b_ptr: *const u8,
    byte_len: size_t,
    tolerance: u8,
) -> i64 {
    if byte_len == 0 {
        return 0;
    }
    if a_ptr.is_null()
        || b_ptr.is_null()
        || byte_len > isize::MAX as usize
        || !byte_len.is_multiple_of(4)
    {
        return -1;
    }
    let a = unsafe { slice::from_raw_parts(a_ptr, byte_len) };
    let b = unsafe { slice::from_raw_parts(b_ptr, byte_len) };
    match FrameDiff::compare_rgba(a, b, tolerance) {
        Some(diff) => i64::try_from(diff.mismatched_pixels).unwrap_or(i64::MAX),
        None => -1,
    }
}

/// Compute the UTF-16 window length mirrored around `caret_utf16` for `gpui_web`'s `ImeMirror`.
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_craft_ime_window_len(total_utf16: size_t, caret_utf16: size_t) -> size_t {
    let (start, end) = ImeMirrorState::compute_window_bounds(total_utf16, caret_utf16);
    end.saturating_sub(start)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aphrody_corelib::encode_frame;

    #[test]
    fn c_abi_functions_roundtrip() {
        assert_eq!(aphrody_abi_version(), ABI_VERSION);
        let mut frame = encode_frame(b"hello-c-abi", 3);
        let rc = unsafe { aphrody_frame_verify(frame.as_ptr(), frame.len()) };
        assert_eq!(rc, 0);
        let last = frame.len() - 1;
        frame[last] ^= 0x01;
        assert_eq!(
            unsafe { aphrody_frame_verify(frame.as_ptr(), frame.len()) },
            -2
        );
        assert_eq!(unsafe { aphrody_frame_verify(std::ptr::null(), 0) }, -1);
        let hash = unsafe { aphrody_wyhash64(b"aphrody-wire-v1".as_ptr(), 15, 7) };
        assert_eq!(hash, 0x30d0_7f43_dfe5_6bd2);
        assert_eq!(
            unsafe { aphrody_wyhash64(std::ptr::null(), 0, 7) },
            wyhash64(&[], 7)
        );
        assert_eq!(aphrody_craft_theme_contrast_x100(0xFFFFFF, 0x000000), 2100);

        let mid = aphrody_craft_oklch_lerp_rgb(0xFF2E93, 0x3B82F6, 500);
        assert_ne!(mid, 0xFF2E93);
        assert_ne!(mid, 0x3B82F6);

        let a = [10u8, 20, 30, 255, 10, 20, 30, 255];
        let b = [10u8, 20, 30, 255, 200, 20, 30, 255];
        assert_eq!(
            unsafe { aphrody_craft_frame_diff_pixels(a.as_ptr(), b.as_ptr(), a.len(), 0) },
            1
        );
        assert_eq!(aphrody_craft_ime_window_len(4096, 2048), 1024);
    }
}
