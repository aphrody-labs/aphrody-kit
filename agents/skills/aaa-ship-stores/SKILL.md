---
name: aaa-ship-stores
description: "fw OS Build, Packaging, Binary Signing (craft-pe/elf/macho/wasm/pkcs7), and Multi-Store Automated Publishing (Steam, Epic Games Store, itch.io, GOG, Microsoft Store, App Store, Google Play, WebAssembly WebGPU CDN) from our n1/n2 fleet + RTX 4070 + Cloudflare R2 infra."
---

# `aaa-ship-stores` — Automated Packaging, Signing & Multi-Store Publishing

## Build & Fleet Discipline (`aphrody` OS + `aphrody-build`)
- **Heavy native/Wasm builds run on fleet (`n1`/`n2`)**, never cold `--workspace` on the Windows PC CPU; local RTX 4070 runs DX12/Vulkan visual proof & DLSS 5 frame-time verification.
- **Five Target Matrix**:
  1. `windows-x86_64-dx12`: DX12 primary + Vulkan fallback + NVIDIA Streamline DLSS 5 + `x86-64-v3` Fat-LTO + `mimalloc`.
  2. `windows-x86_64-vulkan`: Pure Vulkan 1.4 / SPIR-V (`wgpu` v30) for AMD/Intel/Handheld PCs.
  3. `linux-x86_64-vulkan`: SteamOS / Steam Deck verified, Vulkan 1.4, Wayland/X11, `io_uring`, AppImage + Flatpak.
  4. `macos-aarch64-metal`: Apple Silicon Metal (`aphrody-labs/wgpu` `accepted_msl_version` probe `2798f45cb4`), universal `.app` + notarization.
  5. `wasm32-webgpu`: `opt-level = "z"`, Fat-LTO, `wasm-opt -Oz`, COOP/COEP headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`) served from `crates/fw-edge` + R2 4 MiB chunk streaming.

## Pure-Rust Binary Inspection, Packaging & Signing (`craft-*` libs)
Verify every artifact read-only before upload using workspace `craft-*` crates:
- `craft-pe` (Windows `.exe`/`.dll` imports & Authenticode), `craft-elf` (Linux `DT_NEEDED` & musl/glibc checks), `craft-macho` (macOS Mach-O & entitlements), `craft-wasm` (Wasm section size & SIMD/threads features), `craft-pkcs7` (signature verification), `craft-plist` (macOS/iOS `Info.plist`), `craft-zip` + `craft-tar` (deterministic archives).

## Automated Multi-Store Publishing Pipelines
All credentials live strictly in `aphrody-vault` / `aphrody-secrets` (never committed):
- **Steam**: `Noxime/steamworks-rs` (`099424d8446c`) + `HouraiTeahouse/bevy_steamworks` runtime; `steamcmd +runscript app_build.vdf` uploads per-OS depots + shared 50 GB chunked content depot.
- **Epic Games Store (EGS)**: `BuildPatchTool -mode=PatchGeneration` + `-mode=UploadBinary` targeting Win64/Mac/Linux artifacts.
- **itch.io**: `itchio/butler` (`ba079af29d08`) binary diff push (`butler push dist/<target> aphrody/<game>:<channel> --userversion <semver>`).
- **GOG / Microsoft Store / Apple App Store / Google Play**:
  - GOG Galaxy Pipeline (`galaxy-pipeline-builder` / signed ZIP).
  - Microsoft Store: MSIX bundle (`makeappx` + Partner Center REST API).
  - Apple App Store / macOS: `xcrun notarytool submit` + App Store Connect API JWT.
  - Google Play: Android AAB (`fw android build --release` + Play Developer API).
- **Direct Web & Desktop Launcher (`cdn.aphrody.com`)**: Publish `ddc_manifest.json` + 4 MiB Zstd chunks to Cloudflare R2 (`fw-edge`) -> zero-egress instant delta patcher + instant WebGPU play link.

## Mandatory Release Gate (`ProofVerdict::Proven`)
1. `uv run python -I crates/aphrody-world/Engine/Build/cook.py --verify --check-lock` (DDC SHA-256 + 100% `LOCK_MATCH`).
2. `aphrody verify-ui run` (Desktop GPUI) + `aphrody verify-ui web` (WebGPU/Wasm, 0 console errors) + `aphrody verify-ui cli` (headless 4K/120 frame-budget assertion).
3. Binary audit (`craft-pe`/`craft-elf`/`craft-macho`/`craft-wasm`) + store dry-run upload -> promote channel -> record telemetry in `aphrody-apm` / PG19.
