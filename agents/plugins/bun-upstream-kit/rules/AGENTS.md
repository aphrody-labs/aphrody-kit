# Bun Upstream Kit Rules

- **Dual-Zone Boundary**: Apply upstream `oven-sh/bun` workflows (`bun bd`, JSC/FFI bindings, `test/` conventions) ONLY inside an upstream Bun checkout tree (`src/`, `packages/bun-*`, `test/`). Keep `crates/` pure-Rust with zero embedded JSC/WebKit/V8.
- **Build & Test**: Never invoke system `bun test` on C++/Rust Bun runtime changes; use `bun bd test <path>` without wrapping `bun bd` in a timeout. Never combine `-u/--update-snapshots` with `-t/--test-name-pattern`.
- **Formatting**: Always run `cargo fmt --all`, never bare `rustfmt`.
- **Review & Evidence**: Before editing upstream Bun user-facing APIs, Node/Web compat, perf paths, or platform code, load the `bun-review-best-practices` skill and consult its references.
