# Aphrody Kit

Shared Fleet BOM, reusable CI workflows, pure-Rust C ABI (`zerocopy 0.8`), and `@aphrody/*` Bun/TypeScript 7 packages for **Aphrody Labs**. Zero vendored upstreams.

## Contents

### Fleet Control & Reusable CI
- [`fleet.bom.toml`](./fleet.bom.toml) + [`scripts/fleet-bom.ts`](./scripts/fleet-bom.ts): single source of truth for toolchains (`bun`, `rust`), shared Cargo crates (`zerocopy`, `naga`, `wgpu`, …), Bun catalog packages, and 40-char SHA-pinned GitHub Actions across all 7 repos.
- [`.github/workflows/reusable-{bun,rust,hygiene,release}-ci.yml`](./.github/workflows): shared CI/release workflows.

### Rust Crates (`crates/`)
- [`crates/corelib`](crates/corelib) (`aphrody-corelib`): `#![forbid(unsafe_code)]` `zerocopy 0.8` wire framing, generational `Arena`/`SlotId`, `wyhash64`, `TokenBucket`/`CircuitBreaker`, and `RendezvousRouter`.
- [`crates/craft-gpui`](crates/craft-gpui) (`aphrody-craft-gpui`): `#![forbid(unsafe_code)]` headless math/color/theme/command primitives, WebGPU-only backend preference (zero WebGL), and RGBA8 `FrameDiff` snapshot comparison.
- [`crates/abi`](crates/abi) (`aphrody-abi`): C ABI (`cdylib` + `staticlib` + [`include/aphrody_abi.h`](crates/abi/include/aphrody_abi.h)).
- [`crates/xtask`](crates/xtask): `hygiene` (manifest alignment + zero hardcoded IPs/paths/`../../../`), `abi-check`, and Thin-LTO release builder.

### `@aphrody/*` Bun/TS Packages (`packages/`)
- `@aphrody/abi`, `@aphrody/apm`, `@aphrody/bun-types`, `@aphrody/core`, `@aphrody/craft-web` (WebGPU-only), `@aphrody/ffi`, `@aphrody/ghidra`, `@aphrody/gnu`, `@aphrody/graphql`, `@aphrody/ingest`, `@aphrody/linux-types`, `@aphrody/plugin`.
- Polyglot bindings: `packages/py-kit` (Python `ctypes`), `packages/go-kit` (Go wire framing).

## Commands

```sh
bun scripts/fleet-bom.ts check   # Fail on any drift across all 7 repos
cargo xtask hygiene              # Verify manifests and zero hardcoded literals
cargo test --workspace           # Pure-Rust unit tests
bun run test:ts && bun run check:ts
```
