---
name: asterinas-style
description: "Asterinas 0.19.0 (`5dd4a20`) framekernel architecture, 5-persona Rust coding guidelines, layered acyclic crate discipline, and real Linux 7.3.5-cachyos vs Asterinas parity contract for Aphrody."
---

# Asterinas Framekernel & Code Style Standard (`asterinas/asterinas 0.19.0`)

Distilled directly from fresh upstream `asterinas/asterinas` (`5dd4a20`, `AGENTS.md`, `Cargo.toml`, `rustfmt.toml`, `clippy.toml`, `book/src/to-contribute/coding-guidelines/`).

## 1. Framekernel Two-Half TCB Separation

> "The security of a microkernel, the speed of a monolithic kernel."

- **Audited Unsafe Lower Half (TCB)**: `unsafe` is strictly isolated in minimal FFI/hardware crates (`ostd`, `crates/tree_sitter`, `kiri_vmm::whpx::ffi`). Every `unsafe` block MUST carry a `// SAFETY:` proof, and every `unsafe fn` MUST document `# Safety` caller obligations.
- **Safe Upper Half (`#![forbid(unsafe_code)]`)**: organized as an **acyclic 5-layer crate graph** (`crates/os/linux/src/framekernel.rs`):
  1. **Assembler (`Layer 1`)**: `aphrody-runtime` (`aphrody-rt`)
  2. **High-Level Components (`Layer 2`)**: `aphrody-framework`, `aphrody-comp` (`crates/studio/wayland`), `design-engine`
  3. **Core OS Services (`Layer 3`)**: `aphrody-linux` (`crates/os/linux`), `aphrody-sys`
  4. **Low-Level OS Components (`Layer 4`)**: `kiri-vmm`, `kiri-init`, `aphrody-ostd-vfs`, `android-platform`, `steam-client`
  5. **Pure Safe Libraries (`Layer 5`)**: `aphrody-core`, `aphrody-event-loop`, `kiri-proto`, `kiri-share-proto`
- Rule: a crate at Layer `L` may only depend on Layer `L` or deeper (`L <= target`). Never invert.

## 2. Enforced Workspace Tooling & Lints

- **`rustfmt.toml`**: `edition = "2024"`, `imports_granularity = "Crate"`, `group_imports = "StdExternalCrate"`, `reorder_imports = true`.
- **`clippy.toml`**: `check-inconsistent-struct-field-initializers = true` + disallowed `std::mem::zeroed`, `std::mem::uninitialized`, `String::from_utf8_lossy` (use `aphrody_core::decode_utf8`).
- **`Cargo.toml` `[workspace.lints]`**: `unsafe_code = "forbid"`, `redundant_imports = "warn"`, `inconsistent_struct_constructor = "deny"`, `redundant_test_prefix = "deny"`, plus Bun Fat-LTO clippy denies (`redundant_clone`, `or_fun_call`, `needless_collect`, `vec_init_then_push`, `manual_memcpy`).
- Use `#[expect(...)]` at the narrowest possible scope instead of module-wide `#[allow(...)]`.

## 3. Five-Persona Review Checklist

- **Maintainability**: `single-responsibility`, `dry`, `top-down-reading`, `narrow-visibility` (`pub(crate)` by default), `qualified-fn-imports` (`module::func()`, not bare imports of free functions), `enum-over-dyn`, `no-bool-args`, `alphabetical-attrs` (`#[derive(...)]` last with sorted traits), `module-docs` (`//!`), `rfc1574-summary` + `comment-punctuation`, `error-message-format` (lowercase start, no trailing period), `track-error-caller` (`#[track_caller]` on `Errno`/`Error` constructors).
- **Development**: `checked-arithmetic`, `debug-assert`, `propagate-errors` (`?`), `raii` (`Drop`), `no-linear-hot-paths`, `minimize-copies`, `no-premature-optimization` (justify with measured benchmarks), `test-visible-behavior` (no `test_` prefix).
- **Security**: `deny-unsafe-kernel`, `justify-unsafe-use`, `document-safety-conds`, `module-boundary-safety`, `validate-at-boundaries`.
- **Hardware**: explicit ABI `#[repr(C)]` / `#[repr(i32)]` (`crates/os/linux/src/errno.rs`, `unix_abi.rs`), 16-byte stack alignment for asm boundaries.
- **Documentation**: `semantic-line-breaks`, update parity & compatibility docs whenever Linux/Asterinas coverage changes.

## 4. Audited Linux 7.3.5-cachyos vs Asterinas 0.19.0 Parity (`crates/os/linux/src/parity.rs`)

Query live at any time via `aphrody-rt linux parity`:
- **Syscalls (x86_64)**: Aphrody Linux `7.3.5-cachyos-aphrody+` = **386** verified UAPI syscalls (`100%`) vs Asterinas `0.19.0` (`5dd4a20`) = **243 / 335** audited syscalls (`72.53%`: `166` full flags, `77` partial, `92` missing).
- **Filesystems**: Linux (`ext4`, `EROFS`, `btrfs`, `xfs`, `overlayfs`, `virtio-fs` DAX, `io_uring`, `binderfs`) vs Asterinas (`13` in-tree FS: `cgroupfs`, `configfs`, `devpts`, `devtmpfs`, `exfat`, `ext2`, `overlayfs`, `procfs`, `pseudofs`, `ramfs`, `sysfs`, `tmpfs`, `virtiofs`).
- **Full-Rust OS Stack**: **`aphrody-comp`** (Pop!_OS COSMIC System76 + Gamescope Rust + Hyprland + Vice City WGSL) + **`aphrody-uutils`** (67 POSIX applets) + **`aphrody-rt`** (`0` JSC) + **`kiri_vmm`** (`OpenVMM` + `crosvm` WHPX) over dual kernels (`Linux 7.3.5-cachyos` for 200 GB AAA/LLM/Android 17 + `Asterinas 0.19.0` framekernel model & `crates/os/ostd_vfs`).
