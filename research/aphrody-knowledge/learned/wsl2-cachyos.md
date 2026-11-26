# WSL2 CachyOS Workstation & Workspace Reference

Updated: 2026-11-26.

## Active Workspaces (Native ext4 in WSL2 CachyOS)

All primary repositories live on native ext4 under `/home/ay/src/` (10x faster I/O than `/mnt/c`):

| Repo | Path (WSL2) | Role |
| --- | --- | --- |
| `aphrody` | `/home/ay/src/aphrody` | Unified Pure-Rust framework/runtime, Bun control plane, Cloudflare Workers (`.cloudflare/{cdn,edge,kb}`) |
| `ay` | `/home/ay/src/ay` | Core shared crates (`aphrody-core`, `design-engine`, `bun_wyhash`, `bun_hpack`, `rope`, `sum_tree`, `ztracing`) |
| `nie` | `/home/ay/src/nie` | Game/asset/RE engine, plugins, MCP, WASM/Craft browser apps |
| `shenron` | `/home/ay/src/shenron` | Unified Rust + Bun monorepo (CLI, API, MCP, Koharu ML engine, Dragon Ball FR site/bot, 3-container OCI + CF R2 deploy) |

## CachyOS Toolchain Configuration (`/home/ay/.cargo/config.toml`)

- Compiler wrapper: `sccache`
- Shared build dir: `{cargo-cache-home}/build/{workspace-path-hash}`
- Linker: `clang` + `--ld-path=wild`, `-Ctarget-cpu=native`, `-Zthreads=8`
- Dev profile: `codegen-backend = "cranelift"`, `debug = "line-tables-only"`, `split-debuginfo = "unpacked"` (`opt-level = 2` LLVM for dependencies)
- Shipping profiles across all 4 workspaces:
  - `dist` / `production`: `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = "symbols"`
  - `compact`: `opt-level = "z"`, `lto = "fat"`, `codegen-units = 1`, `strip = "symbols"`, `panic = "abort"`, `debug = false`, `incremental = false` (note: keep `panic = "unwind"` for `shenron-ffi` cdylib)

## Cloudflare Shared Infrastructure (Account `ca22c1a51a145f919b54afa18d936516`)

- Active zones: `aphrody.com`, `aphrody.app`, `dragonballfr.com`, `rosegriffon.fr`
- Workers subdomain: `aphrody-labs.workers.dev`
- Shared Knowledge Base MCP & REST Worker: `aphrody-kb` (`https://kb.aphrody.com/mcp`, R2 bucket `aphrody-kb`)
- Edge Worker: `aphrody-edge` (`aphrody.app`, Vectorize `aphrody-memory`, AI Search `aphrody-docs-rag`, KV `aphrody-edge-cache`)
- D1 databases: `auto` (`0bf82fc0-dd45-4381-a426-a572efe3ace2`), `ostendis` (`de92dd5e-5802-42a7-b65d-8691bf88b0b6`)

## Git Hygiene

- All 4 repos are registered in `git maintenance` (`strategy = incremental`), `core.eol = lf`, `index.version = 4`, `feature.manyFiles = true`.
- Periodic compaction: `git reflog expire --expire=now --all && git repack -a -d -f --depth=250 --window=250 --window-memory=1g && git prune --expire=now && git commit-graph write --reachable --changed-paths && git multi-pack-index write --bitmap`.
