# Aphrody Kit — Agent Contract

> `CLAUDE.md` and `GEMINI.md` are thin `@AGENTS.md` pointers (zero symlinks). Edit `AGENTS.md` directly.

- **Polyglot Stack**: Rust (Edition 2024, `wild` + `sccache` dev, LLVM `lto = "thin"` + `ld.lld` release-thin, CachyOS `x86-64-v3`), Bun (global store/cache, catalogs, AOT, `bun:ffi`), Python (`uv` + `ruff`), Go (`go vet`/`go test`), `just` + `cargo xtask`.
- **Zero-Copy & C ABI**: Use `zerocopy` (`#[repr(C)]`, `FromBytes`/`IntoBytes`/`Unaligned`) in `crates/corelib` and isolate `extern "C"` FFI boundaries inside `crates/abi` (`include/aphrody_abi.h`).
- **Craft GPUI**: `crates/craft-gpui` provides GPUI-native color, geometry, theme tokens, and shell primitives derived from `storytold/craft-libs`.
- **Verification**: Run `just ci` (`cargo xtask ci`) to prove Rust, Bun AOT FFI, Python `uv`/`ruff`, and Go tests end-to-end.
