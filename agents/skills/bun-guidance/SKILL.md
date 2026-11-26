---
name: bun-guidance
description: Mandatory pre-decision reference for building Aphrody's Bun-inspired pure-Rust (0 JSC) framework & runtime in `crates/` (grounded in fresh upstream `oven-sh/bun` code graph: 144 crates, 129 pure Rust / 15 JSC, 1,027 edges) AND for Bun 1.4.6+ native TS/JS features.
---

# Bun Guidance — Upstream Code Graph + Pure-Rust (0 JSC) Architecture in `crates/`

Grounded in a live code graph of fresh non-forked `oven-sh/bun` (`references/upstream-code-graph.md` in `bun-upstream`):
- **144 crates total**, **129 (89.6%) are 100% pure Rust (0 JSC)**, **only 15 touch JSC** (`bun_jsc` + 12 thin `*_jsc` adapters + `bun_runtime` + `bun_uws`).
- **2,694,331 lines of Rust**: **15,273 `#[inline]`**, **1,584 `#[cold]`**, only **4,426 `.clone()`** (`16.4 / 10k L`), only **95 `Box<dyn>`** (`0.35 / 10k L`).

## 1. Bun-Inspired Pure-Rust (Zero-JSC) Architecture in `crates/`

| Upstream `oven-sh/bun` pure-Rust pillar | Aphrody pure-Rust pillar in `crates/` (**0 JSC**) | Key Primitives Implemented |
|---|---|---|
| `bun_core` (110 deps), `bun_paths` (36), `bun_wyhash` (32), `bun_glob` (14), `bun_semver` (12), `bun_dotenv`, `bun_histogram` | `crates/core/` (`aphrody-core`) | `Arena<T>` + `SlotId(u32)`, stack `BoundedArray<T, N>`, `wyhash` + `wyhash_const`, `AphrodyPath` (`push_scoped` RAII truncation guard, CWE-22 `push_inside`, `climbs_out`), `HdrHistogram` (p50/p95/p99/p99.9), `DotEnvLoader`, `GlobPattern`, SemVer 2.0 `Version`/`VersionReq`, zero-alloc `bytes`, static `CoreError` (`#[cold]`), `ScopedLogger`, `CapabilityFlags` |
| `bun_sys` (42 deps), `bun_errno` (20), `bun_spawn` | `crates/sys/` (`aphrody-sys`) | `kiri-vmm` (WHPX `WinHvPlatform.dll` + OpenVMM / VZ / KVM), `aphrody-linux-wasm` (`unkernel` Sv39 JSPI + `qemu-wasm` TCG + `7.3.5-cachyos`), `aphrody-unixwin`, `aphrody-uutils` (67 applets), `aphrody-compat-bridge`, `bun_nt`, `bun_wsl`, `aphrody-qemu-bridge` |
| `bun_event_loop` (`MiniEventLoop`, `DeferredTaskQueue`, `ConcurrentTaskQueue`) | `crates/event_loop/` (`aphrody-event-loop`) | Dual `immediate_tasks`/`next_immediate_tasks` swap buffers, batched `next_tick` interleaved with `microtasks`, post-microtask `DeferredTaskQueue` (`Done`/`KeepPending`), cross-thread `ConcurrentQueue`, `enter()`/`exit()` re-entrancy counter, `DotEnvLoader`, deterministic fuel budget |
| `bun_router`, `bun_standalone_graph`, UI/Layout/Render | `crates/framework/` (`aphrody-framework`) | Zero-copy `Router` (Wyhash static map + borrowed `RouteParam<'a>` dynamic `:param`/`*rest`), content-addressed `StandaloneBundle` (Wyhash + CWE-22 + MIME sniffing), `taffy` layout, `anyrender`, `bun_dioxus`, `design-engine` (Kotlin Material 3 + 64B WGPU uniforms), `aphrody-standards`, `bun_zed_ext`, opt-in `wayland` (`aphrody-wayland-wgpu` + `naga`) |
| `bun_runtime` + `cli` + `bin_entry` | `crates/runtime/` (`aphrody-runtime`, bin `aphrody-rt`) | Zero-JSC `Runtime`, `bun_wasm_runtime` (Wasm 2026 P2), `aphrody-cc` (C11 → LLVM 23 IR / WAT / `bun:ffi`), `aphrody-just`, `aphrody-git`, static `enum Command` CLI (`doctor`, `info`, `sh`, `uutils`, `just`, `cc`, `wasm`, `vmm`, `linux-wasm`, `glob`, `semver`, `env`, `route`, `design`, `layout`, `git`, `bench`) |

### Mandatory Bun-Grade Rust LTO Laws (from `mordant.toml`, `hawk.toml`, `REVIEW.md`, `src/CLAUDE.md`)

1. **Zero `Box<dyn Trait>` on hot paths**: closed `enum` dispatch, `SlotId(u32)` handles into `Arena<T>`, or link-time static dispatch (`bun_dispatch` pattern) so Fat-LTO (`--profile dist`) inlines across crate boundaries.
2. **`generic-body-not-generic` (Mordant rule)**: keep generic wrappers tiny (`#[inline]`) and outline non-generic logic into concrete inner functions to prevent monomorphization bloat.
3. **Hot vs Cold split**: `#[inline]` on hot loops/accessors; `#[cold]` + `#[inline(never)]` on error constructors, formatters, and slow logs.
4. **Zero-alloc hot loops**: use `AphrodyPath::push_scoped` (RAII truncate on `Drop`), `BoundedArray<T, N>`, `&[u8]` slices, and borrowed `RouteParam<'a>` — `redundant_clone` and `unnecessary_to_owned` are denied workspace-wide.
5. **Validate-first, allocate-last (Security & Correctness)**: bounds-check untrusted headers/counts before allocating; reject NULs, drive letters, and `..` escapes (`AphrodyPath::climbs_out`); never panic on user input; never swallow errors.
6. **Zero JSC / WebKit / V8 / QuickJS in `crates/`**: verify with `cargo tree --manifest-path crates/Cargo.toml -p aphrody-runtime`.
7. **Real percentiles (`HdrHistogram`), not averages**: benchmark with `--profile dist` Fat-LTO and report p50 / p95 / p99 / p99.9 ns.

## 2. Bun-First TS/JS Decision Matrix (for `apps/` & `packages/`)

| Instead of legacy Node / npm package | Use Bun native built-in | Authoritative types |
|---|---|---|
| `fast-glob`, `globby`, manual walk | `new Bun.Glob(pat).scanSync(dir)` | `packages/bun-types/bun.d.ts` |
| `toml`, `yaml`, `json5`, `fast-xml-parser` | `Bun.TOML.parse`, `Bun.YAML.parse`, `Bun.JSON5.parse`, `Bun.XML.parse` | `packages/bun-types/bun.d.ts` |
| `marked`, `escape-html`, `tar`, `zstd`, `sharp` | `Bun.markdown`, `Bun.escapeHTML`, `Bun.Archive`, `Bun.zstdCompressSync`, `Bun.Image` | `packages/bun-types/bun.d.ts` |
| `pg`, `mysql2`, `better-sqlite3`, `ioredis`, `@aws-sdk/client-s3` | `Bun.SQL`, `bun:sqlite`, `Bun.redis`, `Bun.s3` | `packages/bun-types/{sql,sqlite,redis,s3}.d.ts` |
| `bcryptjs`, `argon2`, `semver`, `uuid`, `node-cron` | `Bun.password`, `Bun.semver`, `Bun.randomUUIDv7()`, `Bun.cron` | `packages/bun-types/bun.d.ts` |
| `webpack`, `esbuild`, `eslint`, `prettier`, `execa`, `express` | `Bun.build()`, `bun lint`, `bun fmt`, `Bun.$`, `Bun.serve()` | `packages/bun-types/{bundle,shell,serve}.d.ts` |
