//! Stable C ABI (`cdylib` / `staticlib`) over `aphrody-corelib` and `aphrody-craft-gpui`.
//!
//! # Trusted Computing Base & Soundness Architecture
//! - All upstream logic crates (`aphrody-corelib`, `aphrody-craft-gpui`) enforce
//!   `#![forbid(unsafe_code)]`.
//! - Every raw-pointer dereference in this crate routes through the single audited
//!   leaf helper [`ffi_slice`], which checks null, zero-length, and `isize::MAX`
//!   bounds before invoking `std::slice::from_raw_parts`.
//! - Every `#[unsafe(no_mangle)]` export is total and panic-free on its documented
//!   input domain so Rust unwinding can never cross the C ABI boundary.

use std::slice;

use aphrody_corelib::{DEFAULT_MAX_FRAME_BYTES, rendezvous_pick_index, verify_frame, wyhash64};
use aphrody_craft_gpui::{CraftColor, FrameDiff, ImeMirrorState};
use libc::size_t;

/// ABI version (`major << 16 | minor`). Minor bump to `1.2` for additive HRW sharding and frame ceiling symbols.
pub const ABI_VERSION: u32 = (1 << 16) | 2;

/// Convert a C `(ptr, len)` byte buffer into a shared Rust slice, enforcing null and `isize::MAX` bounds.
///
/// Returns `Ok(&[])` when `len == 0` (without dereferencing `ptr`), and `Err(())` when
/// `len > 0` and either `ptr` is null or `len > isize::MAX as usize`.
///
/// # Safety
/// Whenever `len > 0` and `!ptr.is_null()` and `len <= isize::MAX as usize`:
/// 1. `ptr` must be valid for reads of `len` contiguous bytes within a single allocated object
///    for the entire lifetime `'a`.
/// 2. All `len` bytes must be initialized (`u8` values).
/// 3. The memory referenced by `[ptr, ptr + len)` must not be mutated during `'a`.
#[inline]
unsafe fn ffi_slice<'a>(ptr: *const u8, len: size_t) -> Result<&'a [u8], ()> {
    if len == 0 {
        return Ok(&[]);
    }
    if ptr.is_null() || len > isize::MAX as usize {
        return Err(());
    }
    // SAFETY:
    // - Non-null & alignment: `!ptr.is_null()` is checked above, and `align_of::<u8>() == 1`
    //   so any non-null `*const u8` is properly aligned.
    // - Length bound: `len <= isize::MAX as usize` is checked above and `size_of::<u8>() == 1`,
    //   so the total byte size `len * 1` does not exceed `isize::MAX`.
    // - Validity, initialization, and immutability: discharged by caller preconditions (1)–(3)
    //   of `ffi_slice` for lifetime `'a`.
    Ok(unsafe { slice::from_raw_parts(ptr, len) })
}

/// Return the packed C ABI version (`(major << 16) | minor`).
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_abi_version() -> u32 {
    ABI_VERSION
}

/// Deterministic 64-bit Wyhash over a C byte buffer.
///
/// If `ptr` is null or `len == 0` or `len > isize::MAX`, hashes the empty slice `&[]`.
///
/// # Safety
/// If `len > 0` and `!ptr.is_null()` and `len <= isize::MAX as usize`, `ptr` must point to
/// `len` readable, initialized, immutable bytes for the duration of this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_wyhash64(ptr: *const u8, len: size_t, seed: u64) -> u64 {
    // SAFETY: Caller contract of `aphrody_wyhash64` satisfies preconditions (1)–(3) of `ffi_slice`
    // for the duration of this call; the slice does not escape.
    let bytes = unsafe { ffi_slice(ptr, len) }.unwrap_or(&[]);
    wyhash64(bytes, seed)
}

/// Verify a zero-copy `FrameHeader || payload` buffer.
/// Returns `0` when valid, `-1` for invalid/empty buffer arguments, or `-2` when frame verification fails.
///
/// # Safety
/// If `len > 0` and `!ptr.is_null()` and `len <= isize::MAX as usize`, `ptr` must point to
/// `len` readable, initialized, immutable bytes for the duration of this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_frame_verify(ptr: *const u8, len: size_t) -> i32 {
    if len == 0 {
        return -1;
    }
    // SAFETY: Caller contract of `aphrody_frame_verify` satisfies preconditions (1)–(3) of
    // `ffi_slice` for the duration of this call; the slice does not escape.
    let Ok(bytes) = (unsafe { ffi_slice(ptr, len) }) else {
        return -1;
    };
    match verify_frame(bytes) {
        Ok(_) => 0,
        Err(_) => -2,
    }
}

/// Return the default bounded streaming frame payload ceiling in bytes (`16 MiB`).
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_frame_max_size() -> u32 {
    DEFAULT_MAX_FRAME_BYTES
}

/// Deterministic Highest Random Weight (HRW / Rendezvous) shard index in `0..node_count`.
///
/// Returns `0` when `node_count <= 1`. If `key_ptr` is null or invalid, routes the empty key `&[]`.
///
/// # Safety
/// If `key_len > 0` and `!key_ptr.is_null()` and `key_len <= isize::MAX as usize`, `key_ptr` must
/// point to `key_len` readable, initialized, immutable bytes for the duration of this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_rendezvous_pick(
    key_ptr: *const u8,
    key_len: size_t,
    node_count: u32,
    seed: u64,
) -> u32 {
    if node_count <= 1 {
        return 0;
    }
    // SAFETY: Caller contract of `aphrody_rendezvous_pick` satisfies preconditions (1)–(3) of
    // `ffi_slice` for the duration of this call; the slice does not escape.
    let key = unsafe { ffi_slice(key_ptr, key_len) }.unwrap_or(&[]);
    rendezvous_pick_index(key, node_count, seed)
}

/// Compute WCAG 2.2 contrast ratio multiplied by 100 (e.g. `2100` for black on white).
#[unsafe(no_mangle)]
pub extern "C" fn aphrody_craft_theme_contrast_x100(fg_rgb: u32, bg_rgb: u32) -> u32 {
    let fg = CraftColor::from_hex24(fg_rgb);
    let bg = CraftColor::from_hex24(bg_rgb);
    (fg.contrast_ratio(bg).clamp(1.0, 21.0) * 100.0).round() as u32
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
/// Returns `-1` if pointers are null (when `byte_len > 0`), `byte_len` is not a multiple of 4,
/// or `byte_len > isize::MAX`.
///
/// # Safety
/// If `byte_len > 0` and neither pointer is null and `byte_len <= isize::MAX as usize`, both
/// `a_ptr` and `b_ptr` must each point to `byte_len` readable, initialized, immutable bytes for
/// the duration of this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn aphrody_craft_frame_diff_pixels(
    a_ptr: *const u8,
    b_ptr: *const u8,
    byte_len: size_t,
    tolerance: u8,
) -> i64 {
    if !byte_len.is_multiple_of(4) {
        return -1;
    }
    // SAFETY: Caller contract of `aphrody_craft_frame_diff_pixels` satisfies preconditions (1)–(3)
    // of `ffi_slice` for both `a_ptr` and `b_ptr` for the duration of this call; neither slice escapes.
    let (Ok(a), Ok(b)) = (unsafe { ffi_slice(a_ptr, byte_len) }, unsafe {
        ffi_slice(b_ptr, byte_len)
    }) else {
        return -1;
    };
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
        // SAFETY: `frame` is a live Vec<u8> valid for reads of `frame.len()` bytes.
        let rc = unsafe { aphrody_frame_verify(frame.as_ptr(), frame.len()) };
        assert_eq!(rc, 0);
        let last = frame.len() - 1;
        frame[last] ^= 0x01;
        // SAFETY: `frame` is a live Vec<u8> valid for reads of `frame.len()` bytes.
        let tampered_rc = unsafe { aphrody_frame_verify(frame.as_ptr(), frame.len()) };
        assert_eq!(tampered_rc, -2);
        // SAFETY: null pointer with len=0 is explicitly handled without dereference.
        let null_rc = unsafe { aphrody_frame_verify(std::ptr::null(), 0) };
        assert_eq!(null_rc, -1);
        // SAFETY: static byte literal has length 15 and is readable/immutable.
        let hash = unsafe { aphrody_wyhash64(b"aphrody-wire-v1".as_ptr(), 15, 7) };
        assert_eq!(hash, 0x30d0_7f43_dfe5_6bd2);
        // SAFETY: null pointer with len=0 is explicitly handled without dereference.
        let empty_hash = unsafe { aphrody_wyhash64(std::ptr::null(), 0, 7) };
        assert_eq!(empty_hash, wyhash64(&[], 7));
        assert_eq!(aphrody_frame_max_size(), DEFAULT_MAX_FRAME_BYTES);
        // SAFETY: static byte literal has length 11 and is readable/immutable.
        let shard = unsafe { aphrody_rendezvous_pick(b"aphrody-kit".as_ptr(), 11, 4, 7) };
        assert!(shard < 4);
        // SAFETY: static byte literal has length 11 and is readable/immutable.
        let shard_again = unsafe { aphrody_rendezvous_pick(b"aphrody-kit".as_ptr(), 11, 4, 7) };
        assert_eq!(shard, shard_again);
        assert_eq!(aphrody_craft_theme_contrast_x100(0xFFFFFF, 0x000000), 2100);

        let mid = aphrody_craft_oklch_lerp_rgb(0xFF2E93, 0x3B82F6, 500);
        assert_ne!(mid, 0xFF2E93);
        assert_ne!(mid, 0x3B82F6);

        let a = [10u8, 20, 30, 255, 10, 20, 30, 255];
        let b = [10u8, 20, 30, 255, 200, 20, 30, 255];
        // SAFETY: `a` and `b` are live stack arrays of length 8.
        let diff_px =
            unsafe { aphrody_craft_frame_diff_pixels(a.as_ptr(), b.as_ptr(), a.len(), 0) };
        assert_eq!(diff_px, 1);
        assert_eq!(aphrody_craft_ime_window_len(4096, 2048), 1024);
    }
}
