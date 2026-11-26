---
name: git-forge-automation
description: Consolidated pure-Rust control plane (`aphrody-deploy` in `crates/cloud/deploy`) and `aphrody-depot` (`crates/tools/depot`) for Git/GitHub worktrees, parallel deploy queue, Cargo/npm auto-bump, skills audit, MCP 2026-07-28, Tree-sitter, git-ingest, and graphify. Use instead of writing ad-hoc shell, Python, or JS scripts.
---

# Git Forge, Deploy Control Plane, Tree-sitter & Graphify (`aphrody-deploy` + `aphrody-depot`)

Use **`cargo run -p aphrody-deploy -- <subcommand>`** ([crates/cloud/deploy](file:///c:/src/aphrody/crates/cloud/deploy/src/main.rs)) and **`aphrody-depot`** ([crates/tools/depot/src/forge.rs](file:///c:/src/aphrody/crates/tools/depot/src/forge.rs)) instead of writing one-off scripts.

## Single Consolidated Entrypoint

| Command | Purpose |
|---|---|
| `cargo run -p aphrody-deploy -- serve` | Starts the isolated pure-Rust Admin Dashboard + HTTP API + SSE + MCP server on `127.0.0.1:9440` (never touches public sites). |
| `cargo run -p aphrody-deploy -- deploy <target> [local\|n1\|n2\|all]` | Runs the zero-gate parallel SQLite WAL pipeline (`build -> verify -> promote`). |
| `cargo run -p aphrody-deploy -- bump scan [--online]` | Scans all `Cargo.toml` & `package.json` manifests and optionally checks crates.io + npm in parallel. |
| `cargo run -p aphrody-deploy -- bump version <patch\|minor\|major\|X.Y.Z> [--apply]` | Bumps workspace & package versions format-preservingly via `toml_edit` and `serde_json`. |
| `cargo run -p aphrody-deploy -- skills <list\|audit\|regenerate>` | Pure-Rust NHITL skills scanner, slop/path auditor, and `.agents/skills-nhitl.json` + `.agents/rules/nhitl-skills.md` generator. |
| `cargo run -p aphrody-deploy -- forge <git\|apps\|upstreams>` | Pure-Rust Git status, prebuilt app catalog verifier, and GitHub upstream tracker. |
| `cargo run -p aphrody-deploy -- fleet` | Parallel TCP/HTTP health probes across `aphrody.app`, `aphrody.com`, `n1`, `n2`, Pingora, Firecrawl, and FluxDown. |
| `cargo run -p aphrody-deploy -- mcp` | Real MCP 2026-07-28 JSON-RPC 2.0 stdio server (11 tools + 4 live resources). |
| `cargo run -p aphrody-depot -- forge <graphify\|ingest\|sync-check>` | Pure-Rust Cargo dependency graph, SHA-256 git-ingest digest, and zero-mutation conflict oracle. |

## Polyglot Catalog (`configs/ecosystem/devtools-forge.toml`)

- **Rust**: `aphrody-deploy`, `aphrody-depot`, `gix`, `octocrab`, `tree-sitter`, `oxlint`, `ast-grep` (`sg`), `jj`, `git-cliff`, `delta`, `difft`, `hyperfine`.
- **Go**: `gh`, `gh-poi`, `gh-dash`, `gitleaks`, `act`.
- **C / C++**: `libgit2`, `libtree-sitter`, `clang`, `clang-format`, `clang-tidy`, `lld-link`, `cmake`, `ninja`.

## Git & Branch Conventions

- Always prefix feature/fix branches with `aphrody/` (`aphrody_branch_name` in `crates/tools/depot/src/forge.rs`).
- Never push to remote without explicit user approval.
