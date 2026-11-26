# Upstream `oven-sh/bun` Live Code Graph (Non-Fork Fresh Clone)

Generated directly from a fresh non-forked `oven-sh/bun` clone at commit `6bd9289db` (`Bump WebKit: keep the cell state of an array that map() widens under --aot (#49486)`).

## Workspace Summary

| Metric | Value |
| :--- | ---: |
| Total Cargo workspace crates | **144** |
| Pure-Rust (0 JSC) crates | **129** (89.6%) |
| JSC-boundary crates | **15** (10.4%) |
| Internal crate dependency edges | **1027** |
| Total Rust source lines (`.rs`) | **2,694,331** |
| Total `#[inline]` annotations | **15,273** |
| Total `#[cold]` annotations | **1,584** |
| Total `.clone()` calls | **4,426** (16.4 / 10k lines) |
| Total `Box<dyn ...>` occurrences | **95** (0.35 / 10k lines) |

## Exact 15 JSC-Boundary Crates (Split-Adapter Pattern)

Upstream Bun isolates JSC behind thin `*_jsc` adapter crates while keeping **89.6%** of the workspace completely JSC-free:
- `bun_ast_jsc` (`src/ast_jsc`, 38 L, out=2, in=1)
- `bun_bundler_jsc` (`src/bundler_jsc`, 948 L, out=5, in=1)
- `bun_css_jsc` (`src/css_jsc`, 796 L, out=5, in=1)
- `bun_http_jsc` (`src/http_jsc`, 6,248 L, out=20, in=1)
- `bun_install_jsc` (`src/install_jsc`, 475 L, out=11, in=1)
- `bun_js_parser_jsc` (`src/js_parser_jsc`, 1,358 L, out=12, in=2)
- `bun_jsc` (`src/jsc`, 51,203 L, out=41, in=12)
- `bun_jsc_macros` (`src/jsc_macros`, 325 L, out=0, in=2)
- `bun_patch_jsc` (`src/patch_jsc`, 143 L, out=4, in=1)
- `bun_runtime` (`src/runtime`, 320,969 L, out=103, in=1)
- `bun_semver_jsc` (`src/semver_jsc`, 114 L, out=3, in=1)
- `bun_sourcemap_jsc` (`src/sourcemap_jsc`, 1,602 L, out=13, in=1)
- `bun_sql_jsc` (`src/sql_jsc`, 8,686 L, out=12, in=1)
- `bun_sys_jsc` (`src/sys_jsc`, 414 L, out=3, in=1)
- `bun_uws` (`src/uws`, 1,670 L, out=5, in=7)

## Top 30 Dependency Hub Crates (by In-Degree)

| Crate | Path | JSC? | In-Deg | Out-Deg | Lines | `#[inline]` | `#[cold]` | `.clone()` | `Box<dyn>` |
| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `bun_core` | `src/bun_core` | no | 110 | 11 | 32053 | 788 | 17 | 5 | 2 |
| `bun_alloc` | `src/bun_alloc` | no | 59 | 2 | 4616 | 199 | 9 | 0 | 0 |
| `bun_collections` | `src/collections` | no | 44 | 4 | 9612 | 288 | 4 | 17 | 0 |
| `bun_sys` | `src/sys` | no | 42 | 8 | 17330 | 233 | 2 | 3 | 0 |
| `bun_paths` | `src/paths` | no | 36 | 5 | 5217 | 238 | 7 | 20 | 0 |
| `bun_ast` | `src/ast` | no | 34 | 8 | 17780 | 401 | 22 | 1 | 0 |
| `bun_wyhash` | `src/wyhash` | no | 32 | 0 | 1077 | 61 | 4 | 0 | 0 |
| `bun_ptr` | `src/ptr` | no | 25 | 2 | 2864 | 97 | 1 | 3 | 0 |
| `bun_highway` | `src/highway` | no | 24 | 0 | 3846 | 125 | 0 | 2 | 0 |
| `bun_threading` | `src/threading` | no | 24 | 5 | 5374 | 73 | 9 | 2 | 0 |
| `bun_errno` | `src/errno` | no | 20 | 3 | 2007 | 23 | 0 | 0 | 0 |
| `bun_base64` | `src/base64` | no | 17 | 4 | 991 | 10 | 0 | 0 | 0 |
| `bun_options_types` | `src/options_types` | no | 17 | 12 | 3316 | 30 | 0 | 2 | 0 |
| `bun_opaque` | `src/opaque` | no | 16 | 0 | 389 | 12 | 1 | 0 | 0 |
| `bun_removable_features` | `src/trim/removable_features` | no | 16 | 0 | 1592 | 17 | 2 | 1 | 0 |
| `bun_io` | `src/io` | no | 15 | 9 | 8587 | 64 | 8 | 3 | 0 |
| `bun_sema` | `src/sema` | no | 15 | 9 | 400401 | 2094 | 352 | 574 | 21 |
| `bun_lint` | `src/lint` | no | 15 | 13 | 329335 | 1616 | 73 | 561 | 16 |
| `bun_url` | `src/url` | no | 14 | 5 | 1936 | 14 | 0 | 2 | 0 |
| `bun_glob` | `src/glob` | no | 14 | 5 | 8579 | 139 | 20 | 8 | 0 |
| `bun_sema_standalone` | `src/sema/standalone` | no | 13 | 11 | 3547 | 0 | 0 | 3 | 0 |
| `bun_parsers` | `src/parsers` | no | 13 | 8 | 19369 | 123 | 25 | 7 | 0 |
| `bun_analytics` | `src/analytics` | no | 12 | 2 | 574 | 1 | 0 | 0 | 0 |
| `bun_semver` | `src/semver` | no | 12 | 4 | 4216 | 54 | 0 | 4 | 0 |
| `bun_dotenv` | `src/dotenv` | no | 12 | 8 | 1707 | 13 | 0 | 5 | 0 |
| `bun_zstd` | `src/zstd` | no | 12 | 4 | 20612 | 414 | 11 | 17 | 0 |
| `bun_jsc` | `src/jsc` | yes | 12 | 41 | 51203 | 696 | 58 | 42 | 2 |
| `bun_http_types` | `src/http_types` | no | 10 | 4 | 3637 | 19 | 0 | 3 | 0 |
| `bun_js_parser` | `src/js_parser` | no | 9 | 15 | 52452 | 231 | 45 | 22 | 0 |
| `bun_boringssl_sys` | `src/boringssl_sys` | no | 9 | 2 | 1487 | 3 | 0 | 0 | 0 |

## Top 25 Largest Pure-Rust (0 JSC) Crates in Upstream Bun

| Crate | Path | Lines | `#[inline]` | `#[cold]` | `.clone()` | `Box<dyn>` |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| `bun_sema` | `src/sema` | 400401 | 2094 | 352 | 574 | 21 |
| `bun_lint` | `src/lint` | 329335 | 1616 | 73 | 561 | 16 |
| `bun_aot` | `src/aot` | 291445 | 332 | 7 | 408 | 14 |
| `bun_format` | `src/format` | 132003 | 642 | 66 | 90 | 1 |
| `bun_install` | `src/install` | 101129 | 292 | 93 | 159 | 0 |
| `bun_react_compiler` | `src/react_compiler` | 61143 | 229 | 61 | 663 | 0 |
| `bun_bundler` | `src/bundler` | 58158 | 154 | 17 | 142 | 1 |
| `bun_css` | `src/css` | 55394 | 375 | 3 | 176 | 0 |
| `bun_icu` | `src/icu` | 55056 | 502 | 80 | 49 | 2 |
| `bun_js_parser` | `src/js_parser` | 52452 | 231 | 45 | 22 | 0 |
| `bun_lint_eslint` | `src/lint/eslint` | 42267 | 178 | 9 | 13 | 0 |
| `bun_lint_typescript` | `src/lint/typescript` | 40811 | 16 | 5 | 11 | 0 |
| `bun_lint_react` | `src/lint/react` | 34833 | 10 | 11 | 34 | 5 |
| `bun_sema_parser` | `src/sema/parser` | 34551 | 505 | 238 | 3 | 0 |
| `bun_core` | `src/bun_core` | 32053 | 788 | 17 | 5 | 2 |
| `bun_lint_driver` | `src/lint/driver` | 29482 | 5 | 4 | 197 | 2 |
| `bun_lint_plugins` | `src/lint/plugins` | 29033 | 9 | 8 | 45 | 1 |
| `bun_sema_driver` | `src/sema/driver` | 27465 | 2 | 0 | 107 | 5 |
| `bun_aot_builtins` | `src/aot/builtins` | 21330 | 32 | 0 | 17 | 0 |
| `bun_zstd` | `src/zstd` | 20612 | 414 | 11 | 17 | 0 |
| `bun_parsers` | `src/parsers` | 19369 | 123 | 25 | 7 | 0 |
| `bun_resolver` | `src/resolver` | 18580 | 108 | 10 | 31 | 0 |
| `bun_exe_format` | `src/exe_format` | 18371 | 7 | 0 | 87 | 0 |
| `bun_ast` | `src/ast` | 17780 | 401 | 22 | 1 | 0 |
| `bun_sys` | `src/sys` | 17330 | 233 | 2 | 3 | 0 |

## Key Architectural Patterns Extracted from Upstream Source

1. **Split-Adapter Zero-JSC Core (`foo` + `foo_jsc`)**: Every core engine (`bundler`, `http`, `js_parser`, `ast`, `sql`, `semver`, `sourcemap`, `sys`, `install`, `patch`, `css`, `event_loop`) compiles with 0 JSC; only 15 crates touch JSC.
2. **Link-Time Static Cross-Crate Dispatch (`bun_dispatch::link_interface!`)**: Low-tier crates declare closed-set interfaces implemented in high-tier crates via `extern "Rust"` direct calls — **0 vtables**, inlines identically to an in-crate enum under Fat-LTO.
3. **JavaScript-Free Event Loop (`MiniEventLoop` + `DeferredTaskQueue`)**:
   - Dual `immediate_tasks` / `next_immediate_tasks` swap queues (stops self-enqueue infinite loops).
   - Batched `next_tick` interleaved with `microtasks`.
   - `DeferredTaskQueue` runs *after* microtasks to batch I/O flushes (returns `bool` whether to stay queued).
   - Intrusive thread-safe `ConcurrentTaskQueue` for worker threads.
   - `enter()` / `exit()` depth counter drains microtasks only at depth 0.
4. **Zero-Alloc Path Handling (`bun_paths`)**: `StackPath<N>`, `push_scoped()` RAII truncation guard (0 heap alloc per directory entry), `push_inside()` CWE-22 jail, `climbs_out()`, thread-local path-buffer pool.
5. **Safe Zero-Copy Binary Framing (`bun_pod`)**: `bytes_of`, `read_prefix`, `try_cast_slice`, `Unaligned<T>` with compile-time layout proofs.
6. **Runtime-Dispatched SIMD & Const Hashing (`bun_highway`, `bun_wyhash`)**: `wyhash::hash_const` byte-identical at compile-time and runtime; SIMD byte search instead of scalar `str::find`.
7. **Mordant & Hawk Static Analysis (`mordant.toml`, `hawk.toml`, `REVIEW.md`)**:
   - `generic-body-not-generic`: outline non-generic bodies out of generic wrappers to prevent LTO monomorphization bloat.
   - Validate-first, allocate-last on all untrusted inputs; per-crate typed `Error` enum; zero panics on user input; zero dead code.
