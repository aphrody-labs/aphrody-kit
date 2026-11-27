# Packages & Crates Catalog

## Rust Crates (crates.io)
| Crate | Safety | Role |
| --- | --- | --- |
| `aphrody-corelib` | `#![forbid(unsafe_code)]` | `error`, `hash`, `arena`, `frame`, `stream`, `resilience`, `shard` |
| `aphrody-craft-gpui` | `#![forbid(unsafe_code)]` | Headless creative/web UI engine (`color`, `geom`, `theme`, `tracked`, `command`, `gpu`, `web`) |
| `aphrody-abi` | Audited leaf `ffi_slice` | `cdylib` / `staticlib` C ABI v1.2 |

## Bun / TypeScript 7 Packages (`@aphrody/*`)
1. `@aphrody/abi` — `bun:ffi` wrapper over `libaphrody_abi`
2. `@aphrody/apm` — Agent Package Manager (`apm.yml`, compile, audit, pack)
3. `@aphrody/bun-types` — Canonical Bun 1.4.6+ & strict TS 7 declarations + `@aphrody/bun-types/tsconfig`
4. `@aphrody/core` — SQLite WAL store, config, logging, CLI & MCP helpers
5. `@aphrody/craft-web` — Browser/Wasm bridge for `gpui_web` (WebGPU→WebGL2, IME mirror, Emoji/CJK fallback, MCP JSON-RPC)
6. `@aphrody/ffi` — System C FFI bindings (`gmp`, `zstd`, `libmagic`, `libxml2`, `libarchive`, `re2`, `libcurl`)
7. `@aphrody/ghidra` — Ghidra scripting bridge & plugin
8. `@aphrody/gnu` — GNU upstream tracker & feeds
9. `@aphrody/graphql` — GraphQL (Sept 2026 Edition), DataLoader, client & Worker server
10. `@aphrody/ingest` — `gitingest` + `graphify` AST knowledge graph & MCP tools
11. `@aphrody/linux-types` — Kernel-generated Linux UAPI struct codecs & ABI IR
12. `@aphrody/plugin` — Plugin manifests, marketplace catalog & skill sync

## Python & Go
- `packages/py-kit` (`aphrody-kit` on PyPI): Python `ctypes` bindings (`uv` + `ruff`)
- `packages/go-kit`: Zero-dependency Go `APHR` v1 wire framing
