---
name: kernel-compiler
description: "Compile Linux 7 + CachyOS kernels and develop a real Rust C compiler (GNU11, asm goto, freestanding ABI, LLVM IR / e-graphs, GCC/Clang differential testing, QEMU boot oracle). Use when working on kernel compilation or src/c_compiler."
---

# Kernel Compiler Engineering (`src/c_compiler` & `crates/os/linux`)

Doc de référence scientifique complète : `docs/architecture/kernel-compiler.mdx`.

## Règle fondamentale

Ne jamais encapsuler `make` ou `clang` en prétendant avoir construit un compilateur de noyau. Distinguer systématiquement :
1. **Chaîne de référence production** : `Clang/LLVM` (`LLVM=1`, ThinLTO, AutoFDO) + `lld` + `rustc` pour produire les noyaux bootables `cachyos-7.3.5-2` / `v7.3.5` / `v7.4-rc4` (pins dans `crates/os/linux/kernel.toml`).
2. **Compilateur C Rust (`src/c_compiler`)** : vrai frontend/IR/codegen C GNU11 progressant par substitution de `.o` face à un oracle Clang/GCC + boot QEMU réel.

## Repérage dans le monorepo

Toujours vérifier l’état courant par `git ls-files src/c_compiler crates/os/linux` avant d’éditer.
- `src/c_compiler/src/preprocess.rs`, `lexer.rs`, `parser.rs`, `codegen_llvm.rs` : frontend C11 + émission LLVM Text IR / `.o`.
- `src/c_compiler/src/rucc_driver.rs` : pilote vérifié vers **`tamnd/rucc v0.30.15`** (`cargo test -p aphrody-c-compiler` : 5/5 tests verts) ; a compilé **5 unités `lib/*.c` non modifiées de Linux 7.3.5** (`ctype`, `hexdump`, `list_sort`, `math/gcd`, `string`) reliées dans `bzImage-rucc-hybrid` et bootées sous KVM (`HYBRID_BOOT_RC=0`).
- `crates/os/linux/` (`kernel.toml`) : gestion des pins `v7.4-rc4`, `v7.3.5`, `cachyos-7.3.5-2`, graphe Tree-sitter/SQLite (`30/30` tests verts, `0` `Box<dyn>`, discipline Fat-LTO).

## État prouvé (Stage 1 & Stage 6)

- **Noyau réel compilé sur `n1`** (`LLVM/Clang 23`): `Linux 7.3.5-cachyos-aphrody+` (`cachyos-7.3.5-2` + `0001-bore-cachy.patch`), boot KVM vérifié (`SCHED_BORE: 1`, `BINDERFS: mount_rc=0 control=1`, `BENCH_FORK1000_MS=2327.930`), mis en cache sous `.cache/linux7-cachyos/`.
- **Boot hybride `rucc` vérifié** : substitution d’objets `lib/*.o` produits par `rucc v0.30.15` dans le noyau CachyOS réel puis boot KVM complet (`HYBRID_BOOT_RC=0`).

## Méthodologie de référence (`rucc` / `claudes-c-compiler`)

1. **Échelle sans patch (*zero-patch target ladder*)** : C11 → SQLite → unités feuilles noyau (`lib/ctype.c`, `lib/string.c`, `lib/rbtree.c`, `lib/sha256.c`) → `mm/` & `fs/` → `kernel/sched/` (BORE + `sched_ext`) → `vmlinux` complet.
2. **Vérification post-passe** : toute IR générée doit passer `opt -passes=verify` (et, à terme, des réécritures par e-graph acyclique vérifiées par SMT).
3. **Protocole d’oracle différentiel** :
   - Compiler un noyau de référence avec `clang` (`LLVM=1`) et vérifier le boot QEMU + KUnit.
   - Remplacer 1 `.o` (puis $k$ `.o`) par la sortie de `src/c_compiler`.
   - Vérifier les symboles/relocations (`readelf -sW`) et **booter réellement le `vmlinux` hybride sous QEMU**.
   - Exécuter `Csmith`/`YARPGen` contre `clang -O2` et `gcc -O2` ; chaque divergence devient un test de non-régression.

## Critères de preuve obligatoires

Ne jamais conclure sur la seule foi d’un `cargo check` ou d’un test unitaire jouet. Exiger :
- compilation sans patch d’un vrai fichier `.c` du noyau Linux 7 ;
- validation `opt -passes=verify` + objet ELF `.o` valide ;
- lien dans `vmlinux` + boot réel sous QEMU (`uname -a` + KUnit vert).
