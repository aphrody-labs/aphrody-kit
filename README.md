# Aphrody Kit

Optimized polyglot foundation monorepo uniting reusable Rust crates, C ABI/FFI bindings, GPUI Craft primitives, Linux/GNU/Ghidra/APM/Ingest Bun packages, and automated release pipelines.

## Architecture

### Rust Crates (`crates/`)
- [`crates/corelib`](crates/corelib) (`aphrody-corelib`): `#![forbid(unsafe_code)]`, `zerocopy` wire frames (`FrameHeader`), generational `Arena`/`SlotId`, deterministic `wyhash64`, structured `CoreError`.
- [`crates/craft-gpui`](crates/craft-gpui) (`aphrody-craft-gpui`): Headless-first creative engine & GPUI/WebGPU/`egui`-interoperable contract (`CraftColor`/OKLCH/WCAG 2.2, `CraftRect`/`CraftViewport`, `Tracked`/`MemoKey`/`MemoCache`, sandboxed `CommandRegistry`/`AutomationSandbox`, AccessKit-style `SemanticTree`, provider-neutral `GpuProvider`/`NullGpuProvider`/`FrameDiff`, and `gpui_web`-aligned `CanvasFontFallback`/`ImeMirrorState`/`WebCapabilities`).
- [`crates/abi`](crates/abi) (`aphrody-abi`): Stable C ABI (`cdylib` + `staticlib` + [`include/aphrody_abi.h`](crates/abi/include/aphrody_abi.h)) using `libc`.
- [`crates/xtask`](crates/xtask): Rust build, verification, `release-thin` (LLVM Thin LTO + `ld.lld` + CachyOS `x86-64-v3`), and publish dry-run orchestrator.

### Polyglot Packages (`packages/`)
- [`packages/abi`](packages/abi) (`@aphrody/abi`): `bun:ffi` bindings for `aphrody-abi`, tested with `bun test` and `bun test --aot`.
- [`packages/apm`](packages/apm) (`@aphrody/apm`): Agent Package Manager in Bun (`apm.yml`, `apm.lock.yaml`, install/deploy/audit/pack).
- [`packages/bun-types`](packages/bun-types) (`@aphrody/bun-types`): Shared, upstream-synced (`oven-sh/bun`) Bun 1.4.6+ & TypeScript 7 type definitions with live runtime parity (`ReadableStream.{text,json,bytes,blob}`, `Bun.diff`, `Bun.TOML.stringify`), Aphrody built-in modules (`aphrody.d.ts`), and `@aphrody/bun-types/tsconfig`.
- [`packages/core`](packages/core) (`@aphrody/core`): Shared Bun `bun:sqlite` WAL store, `config.toml` loader, logger, and CLI dispatcher.
- [`packages/craft-web`](packages/craft-web) (`@aphrody/craft-web`): Browser/Wasm runtime bridge (`WebGPU->WebGL2` probe, 512-char coalesced `CoalescedImeMirror`, `OffscreenCanvas` Emoji/CJK fallback, `CraftWebHostBridge` JSON-RPC + semantic snapshot).
- [`packages/ffi`](packages/ffi) (`@aphrody/ffi`): Bun bindings to system C libraries (`gmp`, `zstd`, `libmagic`, `libxml2`, `libarchive`, `re2`, `libcurl`, inline C hashes).
- [`packages/ghidra`](packages/ghidra) (`@aphrody/ghidra`): Ghidra API for Bun (`pyghidra` parity) and Bun plugin.
- [`packages/gnu`](packages/gnu) (`@aphrody/gnu`): GNU upstream tracker, feed generator, and MCP tools.
- [`packages/ingest`](packages/ingest) (`@aphrody/ingest`): `gitingest` + `graphify` repository digest and AST knowledge graph CLI/MCP tools.
- [`packages/linux-types`](packages/linux-types) (`@aphrody/linux-types`): Kernel-generated Linux UAPI struct codecs, ioctl/syscall tables, and polyglot ABI IR.
- [`packages/plugin`](packages/plugin) (`@aphrody/plugin`): Reusable plugin manifest, marketplace catalog, upstream skill source sync, and statusline renderer.
- [`packages/astryx`](packages/astryx), [`packages/base-ui`](packages/base-ui), [`packages/kumo`](packages/kumo): Bun-adapted design systems.
- [`packages/py-kit`](packages/py-kit): Python `ctypes` bindings (`wyhash64`, `encode_frame`, `verify_frame`, `craft_contrast_x100`) checked with `uv` + `ruff`.
- [`packages/go-kit`](packages/go-kit): Zero-dependency Go wire framing (`go vet` / `go test`, bit-exact parity with Rust/Bun/Python).

### Shared Assets
- [`.agents/`](.agents): Two compressed, auto-synced git submodules — [`.agents/skills`](https://github.com/aphrody-labs/aphrody-skills) (143 linted skills) and [`.agents/plugins`](https://github.com/aphrody-labs/aphrody-plugins) (unified Antigravity plugin `aphrody-kit`: 36 kit skills, 5 Impeccable subagents, consolidated rules, and lifecycle hooks). Sync globally with `just sync-agents`.
- [`research/`](research): Centralized research notes across `aphrody`, `shenron`, and `nie`.
- [`templates/`](templates) & [`examples/`](examples): Shared project templates and standalone examples.

## Commands

```sh
just ci               # Full polyglot verification (Rust, all 9 Bun suites + AOT, Python uv/ruff, Go)
just release          # LLVM Thin LTO + ld.lld + CachyOS x86-64-v3 release-thin build + dist/prebuilt
just publish-dry-run  # Verify crates.io + all 9 @aphrody/* npm/GitHub Packages packaging
just bump minor       # Atomically bump Cargo.toml, package.json, all packages/*, and pyproject.toml
just export-consumers # Export prebuilt ABI, packed tarballs, and shared files to caches & consumers
just sync-agents      # Sync .agents/skills + .agents/plugins submodules across Aphrody Labs repos
```
