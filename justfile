# Thin task dispatcher delegating build/codegen/verification to `cargo xtask`, `bun`, `uv`, `go`.
set shell := ["sh", "-eu", "-c"]

default:
    @just --list

# Full polyglot verification via cargo xtask
ci:
    cargo xtask ci

# Rust checks (sccache + wild dev linker)
check-rust:
    cargo fmt --all --check
    cargo clippy --workspace --all-targets -- -D warnings
    cargo test --workspace

# Build memory-safe LLVM Thin LTO + lld release artifacts (CachyOS x86-64-v3)
release:
    cargo xtask build-release

# Build C ABI cdylib + run all Bun package lint & tests (including AOT)
check-bun:
    cargo build -p aphrody-abi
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
