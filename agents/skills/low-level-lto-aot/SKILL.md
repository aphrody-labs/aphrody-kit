---
name: low-level-lto-aot
description: "Build and verify low-level Fat-LTO and AOT binaries across Assembly (x86-64/ARM64/RISC-V), WebAssembly (wasm32/WASI), CUDA/NVPTX64, WebGPU/WGSL, Rust (MSVC/Linux musl/Asterinas OSDK), C, C++, Go"
---
> , Java, Kotlin, Python, and Bun for every architecture inside Fw.


# Fw Low-Level Cross-Language & Cross-Architecture LTO/AOT Guide

Use `fw lowlevel matrix` and `fw lowlevel verify` to inspect and verify real native/GPU/Wasm builds across every supported architecture.

## 1. Compiler & Flag Matrix

- **Rust Static Zero-Dep (`x86_64-pc-windows-msvc`, `x86_64-unknown-linux-musl`, `aarch64`, `riscv64`)**: `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `panic = "abort"`, `strip = true`, `+crt-static` (enforced with `cargo clippy --workspace --all-targets -- -D warnings`).
- **Browser Wasm (aphrody `[profile.web]`: `opt-level = "z"`, thin LTO, `codegen-units = 1`, `panic = "abort"`)**: `cargo build` -> `wasm-bindgen 0.2.130` -> `wasm-opt 133 -Oz`; pins and the measured flag sets are in the `wasm-bindgen` skill (`toolchain.toml` group `wasm`).
- **Rust WebAssembly (`crates/aphrody-wasm`)**: `cargo build --release --target wasm32-unknown-unknown -p aphrody-wasm` (~872 B), verified live via `WebAssembly.instantiate(...)`.
- **Asterinas OSDK Framekernel (`os/aphrody-os`)**: `nightly-2026-11-16`, `#![no_std]`, `#![deny(unsafe_code)]`, `#[ostd::main]`, `OSDK.toml` (`grub-rescue-iso`, `microvm`, `virtio-gpu`, `tdx`).
- **C / C++ (`x86_64`, `aarch64`, `riscv64`, `bpf`)**: `clang -O3 -flto=full -fuse-ld=lld` / `clang++ -std=c++23 -O3 -flto=full`.
- **Assembly (`core/asm/aphrody_kernel.S`)**: Dual-ABI (`_WIN32` x64 `rcx`/`rdx` + SysV `rdi`/`rsi`), links directly with C/C++/Rust LTO objects.
- **C WebAssembly (`core/wasm/aphrody_wasm.c`)**: `clang --target=wasm32 -O3 -nostdlib -Wl,--no-entry -Wl,--export-all -Wl,--strip-all`.
- **CUDA / NVPTX64 (`core/cuda/aphrody_kernel.cu`, `aphrody_nvptx.c`)**: LLVM `clang --target=nvptx64-nvidia-cuda -S -O3` -> PTX (`sm_80`/`sm_89`/`sm_90`) or `nvcc -O3 -dlto -arch=sm_89`.
- **WebGPU / WGSL (`core/webgpu/aphrody_compute.wgsl`, `crates/aphrody-ostd-wasm`)**: Compute & GPUI quad shaders (`@compute`, `@vertex`, `@fragment`).
- **Bun AOT (`src/aphrody_cli.ts`)**: `bun build --compile --aot --trim --no-compile-function-source`.
- **Go (`core/go/aphrody-go`)**: `go build -trimpath -ldflags="-s -w"` (and `-buildmode=c-shared` for C ABI FFI).
- **Java / Kotlin (`core/java`, `kotlin`)**: `javac --release 25` (Ghidra headless bridge) + Kotlin SDK contract.

## 2. Discipline Rust Fat-LTO (modèle `bun_core` / `js_parser`)

Les profils `[profile.dist]`, `[profile.wasm-lto]` et `[profile.bare-metal]` (`lto = "fat"`, `codegen-units = 1`, `panic = "abort"`) ne suffisent pas si la forme du code Rust bloque LLVM. Appliquer les 4 règles suivantes dans `crates/` et les crates systèmes :

1. **Zéro `Box<dyn Trait>` dans les hot-paths** : utiliser des `enum` fermés (dispatch statique), des callbacks typés ou `Result<T, String>` / erreurs statiques — une vtable bloque l’inlining inter-crates même en `lto = "fat"`.
2. **Séparation hot-path / cold-path** : marquer les accesseurs/parseurs/routeurs chauds `#[inline]` et les constructeurs d’erreur / formatage `#[cold]` + `#[inline(never)]` pour garder le cache I-cache (L1i) compact.
3. **Quasi zéro `.clone()`** : passer des slices (`&[u8]`, `&str`, `&Path`), `Cow<'_, str>`, déplacer par valeur (`into_*`), `Option::replace` / `take`, réutiliser des buffers (`String::clear` + `push_str`) ou dériver `Copy` sur les petits records.
4. **Application à la compilation** : `crates/clippy.toml` (interdit `std::mem::zeroed`, `std::mem::uninitialized`, `String::from_utf8_lossy`) + `[lints.clippy]` (`all = "deny"`, `redundant_clone = "deny"`, `unnecessary_to_owned = "deny"`, `needless_collect = "deny"`, `or_fun_call = "deny"`, `manual_memcpy = "deny"`).

### Métriques mesurées (avant → après refactor Fat-LTO)

| Crate (`*.rs`) | Lignes | `#[inline]` | `#[cold]` | `.clone()` (densité / 10k L) | `Box<dyn>` (total / prod) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `crates/os/kiri_vmm/src` | 3 085 | 0 → **26** | 0 → **9** | 19 → **16** (55 → **51,9**) | 6 → **5 / 4** (`0` dans `whpx`/`kiri-whpx`) |
| `crates/studio/wayland/src` | 2 417 | 0 → **37** | 0 → **3** | 32 → **9** (148 → **37,2**) | 0 → **0 / 0** |
| `crates/os/linux/src` | 6 032 | 6 → **18** | 0 → **6** | 52 → **31** (87 → **51,4**) | 1 → **0 / 0** |
| `crates/core/src` *(référence `crates/`)* | 540 | **35** | **10** | **0** (**0,0**) | 2 / 2 |
| `src/bun_core` *(référence Bun)* | 32 037 | **788** | **17** | **4** (**1,2**) | 2 / 2 |
| `src/js_parser` *(référence Bun)* | 52 452 | **231** | **45** | **22** (**4,2**) | 0 / 0 |

## 3. Verification Commands

- `$env:RUSTC_WRAPPER = ""; $env:CARGO_TARGET_DIR = "$env:USERPROFILE\.cache\cargo-target"; $env:CARGO_INCREMENTAL = "0"` avant tout `cargo` sous Windows.
- `cargo clippy --manifest-path crates/Cargo.toml -p kiri-vmm -p aphrody-wayland-wgpu --all-targets -- -D warnings`
- `cargo test --manifest-path crates/Cargo.toml -p kiri-vmm -p aphrody-wayland-wgpu`
- `cargo clippy --manifest-path crates/os/linux/Cargo.toml --all-targets -- -D warnings && cargo test --manifest-path crates/os/linux/Cargo.toml`
- `cargo check --target x86_64-unknown-linux-musl -p aphrody-bin` — zero-dep Linux 7.3 static binary check.
