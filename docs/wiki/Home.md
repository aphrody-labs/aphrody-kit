# Aphrody Kit Wiki

Welcome to the canonical technical wiki for **`aphrody-kit`** — the polyglot foundation library, C ABI, and shared Bun/TypeScript 7 package suite for **Aphrody Labs**.

> Maintained as code in [`docs/wiki/`](https://github.com/aphrody-labs/aphrody-kit/tree/main/docs/wiki) and auto-synced on push to `main`.

## Quick Navigation
- [[Architecture]] — Pure-Rust `#![forbid(unsafe_code)]` crates, single-leaf `ffi_slice` C ABI, and workspace SSOT invariants.
- [[C-ABI-Reference]] — Stable C ABI v1.2 (`aphrody_abi.h`), binary wire framing (`APHR` v1), and Bun/Python/Go bindings.
- [[Packages-Catalog]] — All 3 Rust crates, 12 `@aphrody/*` Bun/TS7 packages, `py-kit`, and `go-kit`.
- [[Fleet-Governance]] — `fleet.json`, `just fleet-status`, HRW cluster routing (`n1`–`n4`), and safe rollbacks.
- [[Release-Policy]] — SemVer discipline, `[Unreleased]` accumulation, and multi-channel publishing (`crates.io`, `npm`, GitHub Packages, PyPI, R2 CDN, GitHub Releases, Pages, Wiki).

## Live Endpoints
- **Documentation Portal (GitHub Pages)**: <https://aphrody-labs.github.io/aphrody-kit/>
- **Prebuilt Releases CDN (Cloudflare R2)**: <https://releases.aphrody.com/aphrody-kit/latest.json>
- **Static npm Packuments (Cloudflare R2)**: <https://cdn.aphrody.com/npm/>
- **GitHub Releases**: <https://github.com/aphrody-labs/aphrody-kit/releases>
