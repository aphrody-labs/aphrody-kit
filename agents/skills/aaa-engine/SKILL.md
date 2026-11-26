---
name: aaa-engine
description: "Aphrody AAA Game Engine runtime (UE6 SceneGraph/Verse/WorldPartition + Bevy 0.20.1 + GPUI + wgpu v30 + all craft-* libs): 4K 120 FPS, DLSS 5 (3D-Guided Neural Rendering via Streamline) / FSR 4 / WebGPU Wasm, 50 GB streaming DDC, and unified CLI/MCP/HTTP/CDN game automation."
---

# `aaa-engine` — Aphrody as a Triple-A Game Engine

## Architecture: The Aphrody Trinity
- **`aphrody` (`crates/`) = The OS**: kernel/IO (`aphrody-os`, `aphrody-linux`, `aphrody-container`, `aphrody-uutils`), hardware RHI & DDC (`crates/wgpu` v30, `crates/aphrody-world`), fleet builds (`n1`/`n2`), edge CDN (`fw-edge`), telemetry (`aphrody-apm`).
- **`aphrody` (`ay/crates/`) = The Bridge ("entre-deux")**: SDK, C ABI/JNI/Wasm bindings (`aphrody-core`), multiplayer & protocol glue (`aphrody-app-protocol`, `aphrody-accounts`, `aphrody-vault`), Cloudflare/R2 deploy (`aphrody-cf`), asset build/media glue (`aphrody-build`, `aphrody-media`, `aphrody-design`).
- **`aphrody` (`aphrody/crates/`) = The AAA Game Runtime**: GPUI/Material 3 Expressive HUD + `bevy_gpui` (Nanite 64v/124t meshlets, Solari GI, MaterialX->Naga WGSL) + Studio Editor + 5-screen Genie 4 World Engine.
- **Unidirectional rule**: `aphrody` (OS) <- `aphrody` (Bridge) <- `aphrody` (AAA Game). Never invert.

## 4K / 120 FPS / DLSS 5 & Multi-Backend RHI (`wgpu` v30)
- **Frame budget**: `120 FPS = 8.33 ms/frame` (CPU/ECS + Verse STM `<= 2.2 ms`, GPU geometry/GI `<= 3.8 ms`, Neural Upscale/MFG + Post `<= 1.8 ms`, Present headroom `0.53 ms`).
- **Upscaling & Neural Rendering**:
  - **Windows DX12 / Vulkan (RTX)**: **DLSS 5** (3D-Guided Neural Rendering + DLSS 4 Multi Frame Generation + Ray Reconstruction) via `NVIDIAGameWorks/Streamline` (`625db07d4bca`), fed by Bevy/WGPU motion vectors, depth, albedo, and roughness G-buffers.
  - **Cross-Vendor DX12 / Vulkan**: **AMD FidelityFX SDK / FSR 4** (`7539ae8b6568`) or Intel XeSS 2.
  - **WebAssembly + WebGPU / macOS Metal**: Pure-WGSL temporal upscaler (`cs_fsq_decode_world` / TAA + `Tonemapping::TonyMcMapface` + `DebandDither`), zero native DLL required.
- **Scalability Tiers**: `crates/aphrody-world/Engine/Config/BaseScalability.toml` (`Low` 320p24 -> `High` 720p24 -> `Epic` 1080p60 -> `Cinematic` 1440p60 -> `Aaa4k120` 2160p120).

## 50 GB Disk Budget & Craft-Libs Asset Pipeline
All 86 workspace `craft-*` crates power offline & runtime cooking into `Engine/DerivedDataCache/ddc_manifest.json`:
- **3D & Materials**: `craft-usd`, `craft-materialx`, `craft-mesh`, `craft-math`, `craft-mcmat`, `craft-timeline` -> `gltfpack -noq` (Bevy 0.20.1 native; never `-cc`/`-tc`), Nanite meshlets.
- **Textures & HDR**: `craft-dds`, `craft-exr`, `craft-hdr`, `craft-gainmap`, `craft-tga`, `craft-psd`, `craft-xcf`, `craft-image-codecs`, `craft-color-transform` -> `toktx --t2 --encode uastc --uastc_quality 2 --zcmp 19 --genmipmap` (KTX2 UASTC+Zstd).
- **Audio & Video**: `craft-audio`, `craft-audio-dsp`, `craft-midi`, `craft-sf2`, `craft-video`, `craft-media`, `craft-captions` -> Ogg Vorbis / Opus + Kira (`b0325713c2cf`).
- **50 GiB Partitioning**: Textures KTX2 `26 GiB`, Models/WorldPartition HLOD `12 GiB`, Audio `5 GiB`, Cutscenes/Video `4 GiB`, Shaders/DDC/Catalog `3 GiB`, split into 4 MiB content-addressed chunks (`12,800` chunks max) streamed via World Partition (`128 m` cells) + `io_uring` / DirectStorage / R2 HTTP Range.

## Distilled Nov 2026 MCP / CLI / HTTP / CDN Contract
Distills `bevy_brp`, `bevy_fairy`, `bevy_mcp_harness`, `blender-mcp` (`a5a8acf2c6ae`), `scenario-labs/skills`, `unity-mcp`, `godot-ai`, and `unreal-engine-mcp` into one pure-Rust surface:
- **CLI**: `aphrody world cook --verify`, `aphrody world cook --check-lock`, `aphrody world run --tier aaa_4k_120 --theme vice_city_m3`, `aphrody verify-ui run <spec.json>`.
- **MCP (JSON-RPC 2.0 via `aphrody-hermes-claw` / BRP)**: `world.scene_spawn`, `world.verse_tx`, `world.patch_wgsl`, `world.apply_theme`, `world.cook_ddc`, `world.profile_frame`, `world.playtest_step`.
- **HTTP / CDN**: `GET /world/ddc/manifest.json`, `GET /world/chunks/{sha256}` (HTTP `Range`, `ETag`, `304`), `POST /api/world/agent/mutate`.
- **Reproducibility Gate**: Pin all external SHAs in `crates/aphrody-world/world.lock.toml` and verify live via `uv run python -I crates/aphrody-world/Engine/Build/cook.py --verify --check-lock`.
