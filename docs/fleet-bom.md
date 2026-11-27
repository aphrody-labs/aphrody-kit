# Fleet BOM & Reusable CI/CD Control Plane

`aphrody-kit` is the Single Source of Truth (SSOT) for toolchains, versioning policy, shared Rust crates, shared Bun/npm catalog packages, and SHA-pinned GitHub Actions across all Aphrody Labs repositories listed in [`fleet.json`](../fleet.json).

## Components

| File | Responsibility |
| --- | --- |
| [`fleet.bom.toml`](../fleet.bom.toml) | Canonical versions for toolchains (`bun`, `rust_nightly`, `rust_stable`, `edition`, `rust_version`, `typescript`), per-repo policy, 50+ shared Cargo crates, shared Bun/npm packages, and 40-char SHA-pinned GitHub Actions. |
| [`scripts/fleet-bom.ts`](../scripts/fleet-bom.ts) | Mechanical audit, CI check, line-preserving reconciler (`Cargo.toml`, `rust-toolchain.toml`, `package.json`, `.github/workflows/*.yml`), and thin CI generator (`render-ci`). |
| [`.github/workflows/reusable-bun-ci.yml`](../.github/workflows/reusable-bun-ci.yml) | Runner-agnostic (`ubuntu-latest` or self-hosted `cluster`) Bun check/lint/test/gitleaks workflow. |
| [`.github/workflows/reusable-rust-ci.yml`](../.github/workflows/reusable-rust-ci.yml) | Runner-agnostic Rust clippy/test/wasm32/`cargo-deny` workflow with optional sibling repo checkout (`aphrody-labs/ay`). |
| [`.github/workflows/reusable-hygiene-ci.yml`](../.github/workflows/reusable-hygiene-ci.yml) | Fleet BOM drift gate, optional `anti-hardcode` + `boundaries`, and `gitleaks`. |
| [`.github/workflows/reusable-release.yml`](../.github/workflows/reusable-release.yml) | Unified crates.io, npm/GitHub Packages, Thin-LTO native/wasm32 prebuilt, SLSA provenance attestation, and GitHub Release workflow. |

## Usage

```bash
# Audit all 7 repos against fleet.bom.toml
just fleet-bom-audit

# Fail CI if a repo has safe drift (patch/minor crate, catalog, toolchain, or unpinned action)
just fleet-bom-check --repos aphrody

# Preview mechanical reconciliation without modifying files
just fleet-bom-sync --dry-run

# Apply safe non-breaking reconciliations on clean repos (or specific subset)
just fleet-bom-sync --apply --only actions,toolchains --repos aphrody-kit

# Generate a thin 20-line CI caller for any repo
bun scripts/fleet-bom.ts render-ci gs
```

## Safety Guarantees

- **SemVer-aware drift classification**: patch/minor updates (`0.8 -> 0.8.66`, `1.45 -> 1.54.1`) are classified `safe`; breaking updates (`0.12 -> 0.13.5`, `0.19.1 -> 0.20.1`, `1.x -> 2.x`) are classified `major` and skipped unless `--include-major` is explicitly passed; exact `=X.Y.Z` pins are classified `pinned`.
- **Line-preserving edits**: `Cargo.toml`, `rust-toolchain.toml`, and `.github/workflows/*.yml` are patched surgically line-by-line so comments, feature arrays, and key order remain intact.
- **Dirty-tree protection**: `sync --apply` refuses dirty repositories by default unless `--allow-dirty` is explicitly supplied.
