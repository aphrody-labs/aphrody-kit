---
name: tree-sitter
description: "In-tree Bun-optimized Tree-sitter 0.28.0 (`crates/tree_sitter` + `crates/tree_sitter_language`): incremental parsing, zero-alloc AST cursor walks (`tree_sitter::fast`), thread-local parser pooling, symbol ID tables, and SQLite kernel/depot code graphs."
---

# In-Tree Bun-Optimized Tree-sitter 0.28.0 (`crates/tree_sitter`)

Aphrody vendors and heavily patches upstream `tree-sitter/tree-sitter` (`0.28.0`, base `65e36c5`) directly in-tree at [`crates/tree_sitter`](file:///C:/src/aphrody/crates/tree_sitter) and [`crates/tree_sitter_language`](file:///C:/src/aphrody/crates/tree_sitter_language), routed globally across the root Cargo workspace via `[patch.crates-io]` in [`Cargo.toml`](file:///C:/src/aphrody/Cargo.toml).

## Framekernel TCB Boundary

Following Asterinas' framekernel model, `crates/tree_sitter` is an **audited FFI TCB boundary crate** (the only parsing crate permitted to call C FFI); all consumers (`aphrody-linux`, `aphrody-depot`, `bun_llvm_ir_ffi`, `aphrody-runtime`, `gpui-component`) stay 100% safe Rust (`#![forbid(unsafe_code)]`).

## Bun-Style Patches Applied In-Tree (`crates/tree_sitter/PATCHES.md`)

1. **Unity C `-O3` & MSVC `/O2 /Oi /Ot /Gy`** (`binding_rust/build.rs`, `src/aphrody_opt.h`): `lib.c` always compiles at `-O3 -DNDEBUG -funroll-loops -fomit-frame-pointer` (even in `dev`/`test` builds) with portable `TS_LIKELY`, `TS_UNLIKELY`, `TS_COLD`, `TS_HOT`, `TS_NOINLINE`, `TS_FORCEINLINE`.
2. **Direct Fast-Path Allocator + Out-of-Line Cold OOM** (`src/alloc.h`, `src/alloc.c`): bypasses indirect allocator function pointers when default libc allocator is active while preserving 100% `ts_set_allocator` compatibility; `ts_oom_abort` is `TS_COLD TS_NOINLINE`.
3. **Out-of-Line Cold `_array__grow_slow`** (`src/array.h`): keeps every inlined `array_push` site compact in L1 instruction cache.
4. **Expanded Pools & Pre-Reservation** (`src/subtree.c`, `src/stack.c`, `src/tree_cursor.c`, `src/parser.c`):
   - `TS_MAX_TREE_POOL_SIZE`: `32 -> 4096` (initial reserve `256`).
   - `MAX_NODE_POOL_SIZE`: `50 -> 512`.
   - `TreeCursor` stack pre-reserved to `32` slots; parser scratch arrays pre-reserved.
5. **Hot Lexer & Progress Callback Short-Circuit** (`src/lexer.c`, `src/parser.c`):
   - Branchless column increment (`self->column_data.value += (uint32_t)self->column_data.valid`) and `TS_LIKELY` ASCII fast path in `ts_lexer__advance`.
   - Single-range 2-instruction fast path in `ts_lexer__mark_end`.
   - `TS_FORCEINLINE` zero-overhead early return in `ts_parser__check_progress` when `progress_callback == NULL` (also accelerates `ts_parser__balance_subtree`).
6. **Zero-Alloc Rust Fast-Path API** (`tree_sitter::fast` in `binding_rust/aphrody_fast.rs`):
   - `with_thread_local_parser(&lang, |p| ...)` / `parse_slice_fast(&lang, bytes)`: thread-local 8-slot `Parser` pool keyed by raw `TSLanguage` pointer (0 repeated `Parser::new()` + `set_language()`).
   - `walk_preorder_ids(root, |cursor, kind_id, parent_kind_id| ...)`: iterative pre-order walk on inline `[u16; 256]` stack (0 `Vec<&str>` heap allocations, 0 per-node `CStr::from_ptr` calls).
   - `resolve_named_kind_ids(&lang, [...])`: pre-resolve `u16` grammar node IDs once per `OnceLock`.
   - `count_error_regions_fast(root)`: O(1) short-circuit on error-free trees (`!root.has_error()`), zero allocation.
   - `wyhash_bytes(bytes)`: deterministic 64-bit content hash for incremental AST/graph caching.

## Usage Pattern (Mandatory for All Aphrody AST/Graph Crates)

```rust
use std::sync::OnceLock;
use tree_sitter::Language;

fn c_lang() -> &'static Language {
    static LANG: OnceLock<Language> = OnceLock::new();
    LANG.get_or_init(|| tree_sitter_c::LANGUAGE.into())
}

// 1. Parse via pooled thread-local Parser (zero Parser::new churn)
let tree = tree_sitter::fast::parse_slice_fast(c_lang(), source)?.unwrap();

// 2. Walk via u16 kind IDs (zero Vec<&str>, zero CStr FFI per node)
let [fn_id, call_id] = tree_sitter::fast::resolve_named_kind_ids(
    c_lang(),
    ["function_definition", "call_expression"],
);
tree_sitter::fast::walk_preorder_ids(tree.root_node(), |cursor, kind_id, _parent_id| {
    if kind_id == call_id {
        let _range = cursor.node().byte_range();
    }
    true
});
```

## Verification

- `cargo test -p tree-sitter -p aphrody-linux -p aphrody-depot`
- `cargo build --profile dist -p aphrody-runtime && aphrody-rt bench`
