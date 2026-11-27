# Changelog

All notable changes to `aphrody-kit` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this repository adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.0] - 2026-11-27

### Added
- `aphrody-craft-gpui`: expanded modular headless creative and web engine (`color`, `command`, `geom`, `gpu`, `theme`, `tracked`, `web`) with OKLCH/WCAG 2.2 color roles, `CommandRegistry`/`AutomationSandbox`, `CraftRect`/`CraftViewport`, `Tracked`/`MemoKey`/`MemoCache`, provider-neutral `GpuProvider`/`NullGpuProvider`/`FrameDiff`, and `CanvasFontFallback`/`ImeMirrorState`/`WebCapabilities`.
- `@aphrody/craft-web` (`packages/craft-web`): browser/Wasm runtime bridge (`WebGPU -> WebGL2` probe, 512-char `CoalescedImeMirror`, `OffscreenCanvas` Emoji/CJK fallback, `CraftWebHostBridge` JSON-RPC + semantic snapshots) with Bun and AOT tests.
- `aphrody-abi` (C ABI v1.1): new exported symbols in `crates/abi/include/aphrody_abi.h` and `crates/abi/src/lib.rs`, wired into `@aphrody/abi` (`bun:ffi`) and `packages/py-kit` (`ctypes`).

### Changed
- Bumped workspace version to `0.4.0` across `Cargo.toml`, `package.json`, `pyproject.toml`, all `packages/*`, `xtask`, `scripts/bump.ts`, `scripts/export-consumers.ts`, and `.github/workflows/publish.yml`.
- Updated `zerocopy` to `0.8.66`.

## [0.3.0] - 2026-11-27

### Added
- `@aphrody/bun-types` (`packages/bun-types`): shared Bun 1.4.6+ and TypeScript 7 type definitions synced from `oven-sh/bun@d82a8a7b96af` with live runtime parity (`ReadableStream.{text,json,bytes,blob}`, `Bun.diff`, `Bun.TOML.stringify`), Aphrody built-in modules (`aphrody.d.ts`), `@aphrody/bun-types/tsconfig`, and `scripts/sync-bun-types.ts`.

### Removed
- Local override `packages/apm/src/bun-diff.d.ts`, superseded by the workspace `@aphrody/bun-types` catalog entry.

## [0.2.0] - 2026-11-27

### Added
- Reusable packages imported from `agentkit`: `@aphrody/apm`, `@aphrody/core`, `@aphrody/ingest`, and `@aphrody/plugin`, along with 26 skills (`9522943b`).

### Changed
- Stabilized polyglot CI and AOT test pipelines (Rust, Bun + `--aot`, Python `uv`/`ruff`, Go), removed dead scripts, and migrated `.agents/` to auto-synced submodules (`.agents/skills` and `.agents/plugins`).

## [0.1.0] - 2026-11-26

### Added
- Initial polyglot foundation (`4e9b93da`): `crates/{corelib,abi,craft-gpui,xtask}`, `packages/{abi,ffi,ghidra,gnu,linux-types,py-kit,go-kit}`, `research/`, `templates/`, and `examples/`.
- Restored Bun-adapted design systems (`packages/{astryx,base-ui,kumo}`).
- Wired `bun check:ts` and AOT test suites into `xtask` and CI, migrated the `heretic` plugin, and normalized file modes and LF line endings.

[Unreleased]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/aphrody-labs/aphrody-kit/compare/4e9b93da...v0.2.0
[0.1.0]: https://github.com/aphrody-labs/aphrody-kit/commit/4e9b93da
