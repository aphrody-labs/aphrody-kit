# C ABI Reference (`aphrody-abi` v1.2)

- **Header**: `crates/abi/include/aphrody_abi.h`
- **Version packing**: `(major << 16) | minor` → `v1.2 = 0x00010002`
- **Stability guarantee**: All `v1.x` releases are strictly additive. `cargo xtask abi-check` verifies 1-to-1 parity across C23, Rust, Bun FFI (`@aphrody/abi`), Python (`aphrody_kit`), and the latest `v*` Git tag.

## Exported Symbols

| Symbol | Signature | Purpose |
| --- | --- | --- |
| `aphrody_abi_version` | `uint32_t (void)` | Packed ABI version (`(major << 16) \| minor`) |
| `aphrody_wyhash64` | `uint64_t (const uint8_t *ptr, size_t len, uint64_t seed)` | Deterministic 64-bit mixing hash |
| `aphrody_frame_verify` | `int32_t (const uint8_t *ptr, size_t len)` | Zero-copy `APHR` v1 wire frame verifier (`0` ok, `-1` bad args, `-2` corrupt) |
| `aphrody_frame_max_size` | `uint32_t (void)` | Bounded streaming payload ceiling (`16 MiB`) |
| `aphrody_rendezvous_pick` | `uint32_t (const uint8_t *key_ptr, size_t key_len, uint32_t node_count, uint64_t seed)` | Deterministic HRW consistent shard index |
| `aphrody_craft_theme_contrast_x100` | `uint32_t (uint32_t fg_rgb, uint32_t bg_rgb)` | WCAG 2.2 contrast ratio × 100 |
| `aphrody_craft_oklch_lerp_rgb` | `uint32_t (uint32_t c1_rgb, uint32_t c2_rgb, uint32_t t_x1000)` | Perceptually uniform OKLCH interpolation |
| `aphrody_craft_frame_diff_pixels` | `int64_t (const uint8_t *a_ptr, const uint8_t *b_ptr, size_t byte_len, uint8_t tolerance)` | RGBA8 mismatched pixel counter |
| `aphrody_craft_ime_window_len` | `size_t (size_t total_utf16, size_t caret_utf16)` | `gpui_web` 512-char coalesced IME window length |
