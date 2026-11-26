---
name: wayland-virtio-gpu
description: "Run real Android 17 (AVF / Cuttlefish / Waydroid Binder) and Wayland compositors (Hyprland, Kiri/Niri, Gamescope, Smithay) on Win32 and Chrome WebGPU via virtio-gpu, rutabaga_gfx, Venus, gfxstream, cross-domain, dma-buf, WDDM shared handles, and Sommelier."
---

# Wayland, Android 17 & Virtio-GPU Graphics Pipeline (Win32 & Wasm)

Doc de référence scientifique complète : `docs/architecture/graphics-wayland-android.mdx`.

## Règle fondamentale

Ne jamais recréer Hyprland, Gamescope ou Android 17 sous forme de page HTML/CSS ou de maquette statique. Toute surface affichée sur Win32 ou dans Chrome doit provenir d’un **vrai client Wayland, Vulkan, GLES ou Android 17** transporté vers le GPU hôte.

## Repérage dans le monorepo

Toujours vérifier via `git ls-files src/compositor crates/studio/wayland src/android/web crates/os/android_platform`.
- Les anciens stubs (`src/wayland_smithay`, `src/niri_compositor`) ont été supprimés au profit des vraies piles amont : **`Hyprland 0.54.3`** (`Aquamarine 0.12.0`), **`YaLTeR/niri 26.04`**, **`ValveSoftware/gamescope 3.16.24+ds-2`**, **`Smithay 0.7.0`** (`aphrody-android-wl`) et **`Aphrody_Play_37` (Android 17 WHPX)**.
- `crates/studio/wayland/` (`aphrody-wayland-wgpu`) fournit le routage dual-mode (`HyprlandDesktop` / `GamescopeBigPicture`), les tokens Material 3 Expressive (`#[forbid(unsafe_code)]`) et le terminal WGSL unifié (`0` `Box<dyn>`, `#[inline]`/`#[cold]` Fat-LTO).
- `src/android/web/` + `aphrody-android-ws-relay.exe` + `aphrody-android-win.exe` assurent la présentation réelle Chrome WebGPU et Win32.

## Empilement graphique de référence (prouvé en réel)

1. **Hyprland 0.54.3 sur KVM (`Linux 7.3.5-cachyos-aphrody+`)** : `virtio-gpu-pci,xres=1280,yres=720`, Alpine-edge `/srv/xbuild/hypr-rootfs.ext4`, `seatd` → `HYPR_KMS_OK`, `Virtual-1 1280x720@60.00Hz XRGB8888`, `foot` (`1238×678`, `mapped: true`), `KVM_HYPR_RC=0`.
2. **Niri 26.04 & Gamescope 3.16.24+ds-2 (`n1`)** : `niri` headless + `foot` (`niri msg -j windows/outputs`), `gamescope --backend headless -W 1280 -H 720 -r 60 -- glxgears` (**`9319 frames in 5.0 seconds = 1863.697 FPS`**).
3. **Smithay 0.7.0 (`aphrody-android-wl`) → Chrome WebGPU & Win32** : `foot` (`696×465`) diffusé via `fwa-stream v1` → `aphrody-android-ws-relay.exe` → Chrome WebGPU (**`connected · 1 windows · 130.8 fps`**, `COI=true`, `hasGpu=true`, `0` console errors, `.cache/captures/chrome-smithay-webgpu.png`) et fenêtre Win32 native `aphrody-android-win.exe bridge` (`MainWindowHandle: 3409536`).
4. **Android 17 (`Aphrody_Play_37` WHPX)** : boot réel vérifié (`BOOT_COMPLETED=1`, `RELEASE=17`, `SDK_FULL=37.2`, `/dev/binder -> /dev/binderfs/binder`, `SurfaceFlinger` actif, `.cache/captures/android17-live.png`).
