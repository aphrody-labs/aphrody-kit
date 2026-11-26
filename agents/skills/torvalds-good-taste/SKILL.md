---
name: torvalds-good-taste
description: "Linus Torvalds systems engineering doctrine for Rust, Bun/TypeScript, C. Use when designing, reviewing, or refactoring systems code, APIs, CLIs, or kernels."
---
> and WGSL: Good Taste (eliminate edge cases via data layout), Simplicity First, Surgical Changes, Never Break Users, and Show Me the Code.


# Torvalds Good-Taste Systems Engineering

Grounded in the Linux Kernel Coding Style, *Good Taste* refactoring, and `aphrody-labs/aphrody`'s flat `src/` Rust, Bun/TypeScript, C, and WGSL codebase.

## 1. The Five Non-Negotiable Principles

| Principle | What It Prevents | Concrete Action |
| :--- | :--- | :--- |
| **Data First** | Branch-heavy spaghetti patching bad state | Design structs, enums, slices, and indexes first so invalid states are unrepresentable and special cases merge into the normal path. |
| **Simplicity First** | Enterprise trait/factory bloat & speculative flags | Prefer a plain `struct` + free functions over layers of indirection until 3 concrete callers demand polymorphism. |
| **Surgical Changes** | Drive-by rewrites, churn, broken blame | Modify only lines needed for the task; remove only dead code introduced by your diff. |
| **Never Break Users** | Regressing CLI flags, MCP/HTTP JSON, ABI, or workflows | Keep existing commands, routes, and serialized schemas backward-compatible. Add, don't silently break. |
| **Show Me the Code** | Unverified claims & hand-waving | Prove every patch with `cargo test`, `cargo clippy -- -D warnings`, `wasm32` build, or live smoke commands. |

## 2. Good Taste in Rust, C, and TypeScript

### Eliminate Special Cases via Data Layout
- **Bad taste**: Special-casing head/tail, empty state, or first element with duplicate `if`/`else` blocks.
- **Good taste**: Use an invariant-preserving representation (sentinel, `Option` via `?`, slice/index arithmetic, `BTreeMap::entry`, `std::mem::replace`, or pointer-to-pointer in C) so one uniform loop handles all cases.

### Shallow Nesting (≤ 3 Levels)
- If a block crosses 3 indentation levels, stop and restructure:
  1. Invert guards and exit early (`let Some(x) = ... else { return ... };`).
  2. Split the inner loop body into a focused helper with ≤ 5–10 locals.
  3. Collapse boolean state flags into an explicit `enum` state machine.

### Naming & Comments
- Locals: concise (`i`, `len`, `buf`, `row`, `ws`).
- Public APIs & modules: explicit, domain-exact, zero jargon.
- Never hide indirection, locking, or allocation behind clever `type` aliases.
- Document *what* and *why* (invariants, ABI/wire contracts, failure modes) at the function/type boundary — never narrate *how* obvious statements execute.

### Cleanup & Error Paths
- **Rust**: RAII (`Drop`), atomic temp-file + rename for persistence, propagate errors cleanly with `?`, never swallow critical failures.
- **C / FFI**: Single-exit `goto err_...;` cleanup chain freeing resources in reverse acquisition order.
- **TypeScript / Bun**: `try { ... } finally { ... }` for handles/locks/temp dirs, explicit narrowed error types.

## 3. Code Review Rubric (Grade A = Ship)

1. **Data structure fit**: Does the type layout make the algorithm obvious?
2. **Branch count**: Can any `if`/`else` disappear by normalizing input or state upfront?
3. **Diff minimality**: Does every changed hunk directly serve the request?
4. **User compatibility**: Are CLI flags, JSON fields, MCP schemas, and C ABI symbols intact?
5. **Live proof**: Are tests non-trivial (fail on real regressions) and verified green?

## 4. Primary References

- Linux Kernel Coding Style (`Documentation/process/coding-style.rst`)
- Kernighan & Ritchie, *The C Programming Language* (conciseness & clarity)
- Robert Love, *Linux Kernel Development* (3rd Ed.)
- Remzi & Andrea Arpaci-Dusseau, *Operating Systems: Three Easy Pieces* (memory, concurrency, persistence)
