---
name: linux-wasm-boot
description: "Boot real Linux 7 (+ CachyOS patches) inside Chrome / WebAssembly via arch/wasm64 (linux-wasm / unkernel + Sv39 MMU + kwemu + JSPI) or qemu-wasm (TCG JIT), OPFS storage, COOP/COEP, and WebGPU canvas output."
---

# Linux 7 Boot in Chrome / WebAssembly

Doc de référence scientifique complète : `docs/architecture/linux-wasm-browser.mdx`.

## Règle fondamentale

Ne jamais produire de faux terminal HTML/JS ni de simulateur de syscalls en JavaScript. Le navigateur doit exécuter un **vrai noyau Linux 7** (ordonnanceur, VFS, `ext4`/`erofs`, réseau, syscalls) couplé au rendu WebGPU réel (`src/android/web`).

## Deux architectures complémentaires (prouvées dans Chrome)

### Voie B — Baseline immédiate (`ktock/qemu-wasm`, zéro patch noyau)
- Construit sur `n1` (`localhost/buildqemu-acorn:latest`) et booté dans Chrome Windows sur le **`bzImage` non modifié `Linux 7.3.5-cachyos-aphrody+`** (`-M pc -cpu max,-popcnt` pour contourner le bug TCG wasm32 `genl_split_op_check`/`hweight8`).
- Résultat mesuré réel : `booted: true`, `bootMs: 26127`, `elapsed: 26217ms`, `COI=true`, `SAB=true`, `SCHED_BORE: 1`, `BINDERFS: mount_rc=0 control=1`, `errs: []` (capture `.cache/captures/chrome-qemu-wasm.png`).
- Crates associés : `crates/os/linux_wasm/`, `crates/os/qemu_bridge/`.

### Voie A — Cible performance (`pithings/unkernel` : `arch/wasm64` + `Sv39` + `kwemu` + JSPI)
- Noyau Linux compilé directement en `wasm64` (`Memory64`) + MMU logicielle **`Sv39`** + **`kwemu`** + **Wasm JSPI**.
- Résultat mesuré réel dans Chrome Windows : **`Linux unkernel 7.3.4+` booté en `808 ms`** (`COOP`/`COEP` + `SharedArrayBuffer` + JSPI, capture `.cache/captures/chrome-unkernel.png`).

## Prérequis navigateur et bordure (`crates/cloud/edge` + `src/android/web`)

1. En-têtes HTTP obligatoires pour `SharedArrayBuffer` et `Atomics.wait` :
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: require-corp`
   - `Cross-Origin-Resource-Policy: cross-origin` sur les artefacts `.wasm` servis depuis R2 (`cdn.aphrody.com`).
2. Stockage persistant : **OPFS** (`FileSystemSyncAccessHandle` en Worker dédié) monté comme disque bloc `ext4`/`erofs`.
3. Affichage : transfert des frames / scanout via `SharedArrayBuffer` vers le canvas WebGPU `<canvas id="aphrody-webgpu-compositor">` (`src/android/web`, `wgpu`). Les anciens stubs maison (`src/ostd_wasm`, `src/os_boot`, `src/qemu_vm`, `src/os_kernel`) ont été supprimés.

## Critères de preuve obligatoires

- Ouverture réelle dans Chrome (zéro erreur console, vérification visuelle réelle) ;
- Sortie réelle de `uname -a` du noyau Linux 7 compilé ;
- Exécution d’un binaire ELF Linux non modifié + lecture/écriture persistante sur OPFS ;
- Mesure chiffrée du temps de boot et de la latence syscall.
