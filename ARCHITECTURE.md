# Aphrody Kit — Reference Architecture & Engineering Contract

`aphrody-kit` is the canonical polyglot foundation and code-quality reference for every repository and AI agent across **Aphrody Labs** (`aphrody`, `ay`, `gpui-store`, `gs`, `nie`, `shenron`).

## Architecture Overview

```mermaid
flowchart TD
    subgraph Rust["Pure-Rust Core (#![forbid(unsafe_code)])"]
        Corelib["aphrody-corelib\n(error, hash, arena, frame, stream, resilience, shard)"]
        Craft["aphrody-craft-gpui\n(color, geom, theme, tracked, command, gpu, web)"]
        Craft --> Corelib
    end

    subgraph FFI["Audited Single-Boundary C ABI"]
        Abi["aphrody-abi (cdylib / staticlib)\nsingle leaf ffi_slice() + // SAFETY: proofs"]
        Header["crates/abi/include/aphrody_abi.h (C23)"]
        Abi --> Corelib
        Abi --> Craft
        Abi -. "xtask abi-check" .- Header
    end

    subgraph Polyglot["Polyglot Consumers"]
        Bun["@aphrody/abi (bun:ffi) + @aphrody/craft-web + 9 @aphrody/* packages"]
        Py["packages/py-kit (ctypes, uv + ruff)"]
        Go["packages/go-kit (zero-copy wire parity)"]
    end

    subgraph Control["Workspace & Fleet Governance"]
        Xtask["crates/xtask (hygiene, abi-check, parallel CI, Thin LTO)"]
        Fleet["fleet.json + scripts/fleet-control.ts (7 repos, n1..n4 HRW)"]
    end

    Abi --> Bun
    Abi --> Py
    Corelib -. "APHR wire v1" .- Go
    Xtask --> Rust
    Xtask --> FFI
    Xtask --> Polyglot
    Fleet --> Polyglot
```

## Non-Negotiable Engineering Invariants

| Concern | Enforced Mechanism | Where |
| --- | --- | --- |
| **Zero `unsafe` in domain code** | `[workspace.lints.rust] unsafe_code = "forbid"` | `Cargo.toml`, `crates/{corelib,craft-gpui,xtask}` |
| **Proof-grade FFI TCB** | Single leaf `unsafe fn ffi_slice`, `unsafe_op_in_unsafe_fn = "deny"`, `clippy::undocumented_unsafe_blocks = "deny"` | `crates/abi/Cargo.toml`, `crates/abi/src/lib.rs` |
| **Zero-copy ABI layout proofs** | `zerocopy` derives + compile-time `const _: () = assert!(size_of::<T>() == N && align_of::<T>() == A)` | `crates/corelib/src/{arena,frame}.rs`, `crates/craft-gpui/src/geom.rs` |
| **Zero panic / zero `unwrap()`** | `clippy::unwrap_used = "deny"`, `clippy::panic_in_result_fn = "deny"`, fallible `try_insert`/`try_encode_frame`, NaN-safe `CraftViewport` | `Cargo.toml`, `crates/{corelib,craft-gpui,abi}` |
| **4-language ABI parity** | `cargo xtask abi-check` verifies 1-to-1 symbol parity across C23, Rust, Bun FFI, and Python `ctypes` | `crates/xtask/src/main.rs` |
| **Single Source of Truth (SSOT)** | `package.json` `workspaces.packages` drives `run-tests.ts`, `bump.ts`, `export-consumers.ts`, and `xtask` | `scripts/workspace.ts`, `crates/xtask/src/main.rs` |
| **Auto-healing builds** | 400 ms TCP probe of `SCCACHE_CONF` scheduler auto-bypasses offline `RUSTC_WRAPPER` | `crates/xtask/src/main.rs` |
| **Fail-closed prebuilt artifacts** | Mandatory `SHA256SUMS.txt` verification + atomic temp-file `renameSync` | `scripts/fetch-prebuilt.ts` |
| **Safe fleet upgrades** | `fleet-control.ts upgrade` refuses dirty repos, verifies every upgrade, and rolls back on failure | `fleet.json`, `scripts/fleet-control.ts` |

## Standard Commands

- `just ci` — Run hygiene, 4-language `abi-check`, Rust (`fmt`, `clippy -D warnings`, `test`), and parallel Bun + Python + Go verification.
- `just release` — Build memory-safe LLVM Thin LTO + `ld.lld` (`x86-64-v3`) artifacts under `dist/prebuilt/`.
- `just export-consumers` — Pack all 11 `@aphrody/*` tarballs, generate `SHA256SUMS.txt`, mirror to `/srv/cluster/shared/aphrody-kit`, and sync consumer governance files.
- `just fleet-status --cluster` — Audit all 7 Aphrody Labs repositories against `aphrody-kit` and cluster hub `n1`.
- `just fleet-upgrade --version X.Y.Z` — Upgrade clean consumer repositories atomically with verification and automatic rollback.
- `just fleet-route <key> [replicas]` — Deterministically route a job/build key onto cluster nodes (`n1`–`n4`) via weighted HRW consistent hashing.
