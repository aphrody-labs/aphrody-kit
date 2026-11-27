# Thin task dispatcher delegating build/codegen/verification to `cargo xtask`, `bun`, `uv`, `go`.
set shell := ["sh", "-eu", "-c"]

default:
    @just --list

# Full polyglot verification (hygiene + 4-language/backcompat ABI parity + Rust + parallel Bun/Python/Go)
ci:
    cargo xtask ci

# Verify 1-to-1 C ABI symbol parity across C23 header, Rust, Bun FFI, Python ctypes, and last v* tag
abi-check:
    cargo xtask abi-check

# Verify workspace version alignment, @AGENTS.md pointers, and zero hardcoded IPs/paths/deep imports
hygiene:
    cargo xtask hygiene

# Rust checks (sccache + wild dev linker)
check-rust:
    cargo fmt --all --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace

# Build memory-safe LLVM Thin LTO + lld release artifacts (CachyOS x86-64-v3)
release:
    cargo xtask build-release

# Build C ABI cdylib + run all Bun package checks, lint & tests (including AOT + scripts)
check-bun:
    cargo build -p aphrody-abi
    bun run check:ts
    bun run lint:ts
    bun run test:ts

# Python checks via uv + ruff (Google Python styleguide)
check-py:
    ruff check packages/py-kit
    ruff format --check packages/py-kit
    uv run --no-project python3 -m unittest discover -s packages/py-kit/tests -v

# Go checks (Google Go styleguide)
check-go:
    cd packages/go-kit && go vet ./... && go test -v ./...

# Dry-run crates.io + npm/GitHub Packages publish pipeline
publish-dry-run:
    cargo xtask publish-dry-run

# Guarded workspace version bump (requires CHANGELOG [Unreleased]; pass --allow-breaking for 0.x minor)
bump *args:
    bun scripts/bump.ts {{args}}

# Package prebuilt ABI, 12 @aphrody/* tarballs, and R2 static registry (pass --sync-consumers to update siblings)
export-consumers *args:
    bun scripts/export-consumers.ts {{args}}
    bun scripts/generate-r2-registry.ts

# Upload dist/r2 release & npm packuments to Cloudflare R2 (aphrody-releases + aphrody-dist)
upload-r2 *args:
    bun scripts/upload-r2.ts {{args}}

# Build static GitHub Pages documentation site + rustdoc + llms.txt into dist/site/
build-docs *args:
    bun scripts/build-docs.ts {{args}}

# Audit all 7 Aphrody Labs repos for drift, dirty trees, and optional cluster parity (--cluster)
fleet-status *args:
    bun scripts/fleet-control.ts status {{args}}

# Atomically upgrade @aphrody/* release tarballs in clean consumer repos with verification + rollback
fleet-upgrade *args:
    bun scripts/fleet-control.ts upgrade {{args}}

# Route a build/job key deterministically onto cluster nodes (n1..n4) via HRW consistent hashing
fleet-route key replicas="2":
    bun scripts/fleet-control.ts route {{key}} {{replicas}}

# Auto-sync .agents/skills + .agents/plugins submodules across repos and refresh global agy install
sync-agents:
    bun scripts/sync-agents.ts

# Sync canonical @aphrody/bun-types from live upstream oven-sh/bun main HEAD
sync-bun-types:
    bun scripts/sync-bun-types.ts
