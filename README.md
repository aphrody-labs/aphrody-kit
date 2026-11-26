# Aphrody Kit

Optimized polyglot foundation monorepo uniting reusable Rust crates, C ABI/FFI bindings, GPUI Craft primitives, Linux/GNU/Ghidra Bun packages, and automated release pipelines.

## Architecture

### Rust Crates (`crates/`)
- [`crates/corelib`](crates/corelib) (`aphrody-corelib`): `#![forbid(unsafe_code)]`, `zerocopy` wire frames (`FrameHeader`), generational `Arena`/`SlotId`, deterministic `wyhash64`, structured `CoreError`.
- [`crates/craft-gpui`](crates/craft-gpui) (`aphrody-craft-gpui`): GPUI-native edition of `storytold/craft-libs` (`CraftColor`, WCAG 2.2 contrast, `CraftRect`, pluggable `CraftTheme` presets, optional `--features gpui`).
- [`crates/abi`](crates/abi) (`aphrody-abi`): Stable C ABI (`cdylib` + `staticlib` + [`include/aphrody_abi.h`](crates/abi/include/aphrody_abi.h)) using `libc`.
- [`crates/xtask`](crates/xtask): Rust build, verification, `release-thin` (LLVM Thin LTO + `ld.lld` + CachyOS `x86-64-v3`), and publish dry-run orchestrator.

### Polyglot Packages (`packages/`)
- [`packages/abi`](packages/abi) (`@aphrody/abi`): `bun:ffi` bindings for `aphrody-abi`, tested with `bun test` and `bun test --aot`.
- [`packages/ffi`](packages/ffi) (`@aphrody/ffi`): Bun bindings to system C libraries (`gmp`, `zstd`, `libmagic`, `libxml2`, `libarchive`, `re2`, `libcurl`, inline C hashes).
- [`packages/ghidra`](packages/ghidra) (`@aphrody/ghidra`): Ghidra API for Bun (`pyghidra` parity) and Bun plugin.
- [`packages/gnu`](packages/gnu) (`@aphrody/gnu`): GNU upstream tracker, feed generator, and MCP tools.
- [`packages/linux-types`](packages/linux-types) (`@aphrody/linux-types`): Kernel-generated Linux UAPI struct codecs, ioctl/syscall tables, and polyglot ABI IR.
- [`packages/astryx`](packages/astryx), [`packages/base-ui`](packages/base-ui), [`packages/kumo`](packages/kumo): Bun-adapted design systems.
- [`packages/py-kit`](packages/py-kit): Python `ctypes` bindings checked with `uv` + `ruff` (Google Python Style Guide).
- [`packages/go-kit`](packages/go-kit): Zero-dependency Go wire framing (`go vet` / `go test`, Google Go Style Guide).

### Shared Assets
- [`agents/`](agents): Unified agent marketplace ([`marketplace.json`](agents/marketplace.json), `skills/`, `plugins/`, `subagents/`).
- [`research/`](research): Centralized research notes across `aphrody`, `shenron`, and `nie`.
- [`templates/`](templates) & [`examples/`](examples): Shared project templates and standalone examples.

## Commands

```sh
just ci               # Full polyglot verification (Rust, all Bun suites + AOT, Python uv/ruff, Go)
just release          # LLVM Thin LTO + ld.lld + CachyOS x86-64-v3 release-thin build
just publish-dry-run  # Verify crates.io + npm/GitHub Packages packaging
```
