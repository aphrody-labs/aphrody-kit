# Aphrody Kit — Agent Contract

> `CLAUDE.md` and `GEMINI.md` are thin `@AGENTS.md` pointers (zero symlinks). Edit `AGENTS.md` directly. See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full reference blueprint.

- **Polyglot Stack**: Rust (Edition 2024, `wild` + `sccache` dev, LLVM `lto = "thin"` + `ld.lld` release-thin, CachyOS `x86-64-v3`), Bun (global store/cache, catalogs, AOT, `bun:ffi`, strict TypeScript 7), Python (`uv` + `ruff`), Go (`go vet`/`go test`), `just` + `cargo xtask`.
- **Zero-Copy & Audited C ABI**: Enforce `#![forbid(unsafe_code)]`, `clippy::unwrap_used = "deny"`, and compile-time `zerocopy` layout assertions in domain crates (`crates/corelib`, `crates/craft-gpui`). Isolate all `extern "C"` FFI boundaries inside `crates/abi` (`ffi_slice` + proof-grade `// SAFETY:` comments under `clippy::undocumented_unsafe_blocks = "deny"`).
- **Single Source of Truth**: Root `package.json` (`workspaces.packages`) drives `xtask`, `scripts/run-tests.ts`, `scripts/bump.ts`, and `scripts/export-consumers.ts`; `fleet.json` drives cross-repo audits and upgrades (`just fleet-status`, `just fleet-upgrade`, `just fleet-route`).
- **Verification**: Run `just ci` (`cargo xtask ci`: `hygiene`, 4-language `abi-check`, Rust `fmt`/`clippy`/`test`, and parallel Bun + Python + Go lanes).
