# Changelog

All notable changes to `aphrody-kit` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this repository adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Multi-channel parallel release pipeline (`.github/workflows/reusable-release.yml`: `crates.io`, `npmjs.org`, GitHub Packages, PyPI, Cloudflare R2, GitHub Releases — independently gated so no channel blocks another).
- Static R2 npm packument generator (`scripts/generate-r2-registry.ts`), R2 uploader (`scripts/upload-r2.ts`), and `releases.aphrody.com` primary source with GitHub fallback in `scripts/fetch-prebuilt.ts`.
- Auto-synced documentation (`docs/wiki/*.md`, `scripts/build-docs.ts` generating GitHub Pages + `rustdoc` + `llms.txt`, and `.github/workflows/docs.yml`).
- Backwards-compatibility C ABI v1 check against the latest `v*` tag in `cargo xtask abi-check` and anti-hardcode checks (private IPs, user home paths, `../../../` imports) in `cargo xtask hygiene`.

### Changed
- Guarded `scripts/bump.ts` (`--allow-breaking` required for `0.x` minor bumps, non-empty `CHANGELOG.md` `[Unreleased]` required, automatic promotion) and pure-by-default `scripts/export-consumers.ts` (`--sync-consumers` opt-in).
- Sanitized hardcoded paths/IPs across `research/`, `fleet.json`, `crates/craft-gpui` tests, and `packages/linux-types/gen/gen.ts`, and relocated `scripts/fleet-control.test.ts`.

### Removed
- Unbuilt vendored upstream trees (`packages/astryx`, `packages/base-ui`, `packages/kumo`, `examples/gs-cua` — 17,030 files removed, zero active references).

## [0.5.0] - 2026-11-27

### Added
- `aphrody-corelib`: restructured into 7 `#![forbid(unsafe_code)]` modules (`error`, `hash`, `arena`, `frame`, `stream`, `resilience`, `shard`), adding bounded anti-DoS `FrameStreamDecoder`, monotonic nanosecond `TokenBucket` & `CircuitBreaker`, weighted HRW `RendezvousRouter` / `rendezvous_pick_index`, fallible `try_insert`/`try_encode_frame`, and compile-time `zerocopy` layout proofs (`SlotId`, `FrameHeader`).
- `aphrody-abi` (C ABI v1.2, `(1 << 16) | 2`): added `aphrody_frame_max_size` and `aphrody_rendezvous_pick` across `aphrody_abi.h`, Rust `cdylib`, `@aphrody/abi` (Bun FFI), and `packages/py-kit` (`ctypes`).
- `@aphrody/graphql` (`packages/graphql`): adopted into workspace as the 12th publishable `@aphrody/*` package (September 2026 GraphQL + DataLoader + Bun/Worker server + JIT/AOT tests).
- `crates/xtask`: added `cargo xtask abi-check` (4-language C23/Rust/Bun/Python symbol parity gate), `cargo xtask hygiene` (manifest version alignment + `@AGENTS.md` pointer checks), 400 ms auto-healing `sccache` dist-scheduler probe, and parallel Bun/Python/Go CI execution (`std::thread::scope`).
- Fleet control plane (`fleet.json`, `scripts/fleet-control.ts`, `packages/core/test/fleet-control.test.ts`, `just fleet-{status,upgrade,route}`) and reference `ARCHITECTURE.md`.

### Changed
- `crates/abi`: consolidated all raw-pointer slice creation behind a single audited leaf helper `ffi_slice` with proof-grade `// SAFETY:` comments, `unsafe_op_in_unsafe_fn = "deny"`, and `clippy::undocumented_unsafe_blocks = "deny"`.
- Workspace lints (`Cargo.toml`, `crates/abi/Cargo.toml`): enforced `clippy::unwrap_used = "deny"`, `clippy::panic_in_result_fn = "deny"`, `clippy::todo = "deny"`, `clippy::dbg_macro = "deny"`, and `missing_debug_implementations = "warn"`.
- `crates/craft-gpui`: added compile-time `zerocopy` layout assertions on `CraftPoint`/`CraftSize`/`CraftRect`, NaN/Inf-proof `CraftViewport::{physical_size,zoom_at}`, and `Debug` impl on `CommandRegistry<S>`.
- Workspace SSOT: `scripts/workspace.ts`, `scripts/run-tests.ts`, `scripts/bump.ts`, `scripts/export-consumers.ts`, and `xtask` now derive workspace packages dynamically from root `package.json`; `tsconfig.base.json` extends `packages/bun-types/strict.tsconfig.json` (`erasableSyntaxOnly` + `noUncheckedIndexedAccess` clean across 188 files).
- `scripts/fetch-prebuilt.ts`: hardened to fail-closed SHA-256 verification and atomic temp-file + `renameSync` writes.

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

[Unreleased]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/aphrody-labs/aphrody-kit/compare/4e9b93da...v0.2.0
[0.1.0]: https://github.com/aphrody-labs/aphrody-kit/commit/4e9b93da
