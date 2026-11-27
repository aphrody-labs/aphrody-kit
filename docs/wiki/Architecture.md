# Architecture & Engineering Invariants

## Core Design Principles
1. **Zero `unsafe` in domain crates**: `crates/corelib`, `crates/craft-gpui`, and `crates/xtask` enforce `#![forbid(unsafe_code)]`, `clippy::unwrap_used = "deny"`, and `clippy::panic_in_result_fn = "deny"`.
2. **Single-leaf audited C ABI**: All `extern "C"` exports live in `crates/abi`. Every raw-pointer dereference passes through `unsafe fn ffi_slice` with explicit null, zero-length, and `isize::MAX` checks and proof-grade `// SAFETY:` comments under `clippy::undocumented_unsafe_blocks = "deny"`.
3. **Compile-time `zerocopy` layout proofs**: `SlotId` (8 B / align 1), `FrameHeader` (24 B / align 1), `CraftPoint` (8 B / align 4), `CraftSize` (8 B / align 4), and `CraftRect` (16 B / align 4) carry `const _: () = assert!(...)` layout invariants.
4. **Zero vendored bloat & zero hardcoded infrastructure**: `cargo xtask hygiene` rejects private WireGuard IPs, machine-local home paths, and `../../../` cross-package imports.
5. **Single Source of Truth**: Root `package.json` (`workspaces.packages`) dynamically drives `xtask`, `scripts/run-tests.ts`, `scripts/bump.ts`, `scripts/export-consumers.ts`, and `scripts/generate-r2-registry.ts`.
