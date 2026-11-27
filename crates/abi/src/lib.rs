//! Stable C ABI (`cdylib` / `staticlib`) over `aphrody-corelib` and `aphrody-craft-gpui`.
//!
//! All unsafe raw-pointer boundaries are isolated in this crate; upstream logic remains
//! `#![forbid(unsafe_code)]`.

use std::slice;

use aphrody_corelib::{verify_frame, wyhash64};
use aphrody_craft_gpui::CraftColor;
use libc::size_t;

/// ABI version (`major << 16 | minor`).
pub const ABI_VERSION: u32 = 1 << 16;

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
    }
}
