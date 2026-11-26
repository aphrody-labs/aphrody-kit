---
name: "bun-upstream"
description: "How to contribute to and optimise oven-sh/bun (and our fork aphrody-labs/bun): current Rust+C++ source layout, build (bun bd), tests, benchmarks (mitata), BuildKite CI, PR and AI-policy rules, open issue classes, JSC/WebKit pin. Use before changing Bun source, filing or fixing an upstream issue, or benchmarking Bun."
---

# bun-upstream

> **Aphrody Repo Strategy**: We keep `oven-sh/bun` intact in root `Cargo.toml` + `src/` + `packages/bun-*` as a live systems-Rust & LTO reference, while assembling our own **pure-Rust, zero-JSC, zero-WebKit, zero-V8** framework & runtime in `crates/` (`crates/Cargo.toml`: `core`, `sys`, `event_loop`, `framework`, `runtime`).
>
> **Full Fresh Upstream Code Graph (non-forked `oven-sh/bun` HEAD)**: see `references/upstream-code-graph.md` (144 crates: **129 pure-Rust / 15 JSC**, 1,027 edges, 2.69M Rust lines, 15,273 `#[inline]`, 1,584 `#[cold]`, 0.35 `Box<dyn>` / 10k L, plus `bun_dispatch`, `MiniEventLoop` + `DeferredTaskQueue`, `bun_paths::push_scoped`/`push_inside`, `bun_pod`, `mordant.toml`, `hawk.toml`, `REVIEW.md`).

Facts read live on 2026-11-23 (`oven-sh/bun` `main` HEAD `d37223235fea`; re-check anything that drives a decision: `gh api repos/oven-sh/bun/releases/latest`).
Blocker classes and numbers: `$WORKSPACE_ROOT/ay/docs/science/compilers-languages.md` (Bun section). Online: https://github.com/aphrody-labs/ay/tree/main/docs/science

## State of upstream

- Bun is no longer Zig. PR oven-sh/bun#30412 "Rewrite Bun in Rust" closed 2026-05-14; v1.3.14 (2026-05-13) still had `src/main.zig`, v1.4.0 (2026-08-20) does not.
  `gh api repos/oven-sh/bun/languages`: Rust 88.6 MB, C++ 14.4 MB, TypeScript 10.6 MB, C 1.1 MB.
- Latest stable release **`bun-v1.4.5`** (2026-11-19); `main` HEAD **`d37223235fea`** (2026-11-23, `1.4.6-canary.1`). Rust is pinned in `rust-toolchain.toml` (`nightly-2026-11-14`); edition 2024; LLVM 23.1.1 enforced.
- Major recent upstream Rust milestones (Nov 20–23, 2026):
  - **`90ae36b57f5d` (#49369) + `993d430ee9b9` (#49469)**: C++ ICU4C 79.1 replaced in Rust (`src/icu`, ~52k lines, 189+5 C API exports for JSC/WTF/Bun on Linux/Windows/FreeBSD/Android).
  - **`f9c572648c44` (#49146) + `622c311d372a` (#49451)**: Unified `Path` / `OSPath` / `StackPath<N>` type across every backend and platform (breaking on POSIX: `\` is part of a filename, matching Node).
  - **`b6d1433734cd` (#49409)**: LTO enabled on every platform; dropped `-mtune=ampere1`.
  - **`3eb8a1b26bf8` (#49291) + `dac8e3b0f4bc` (#49473) + `902431c5c9a3` (#49480)**: `Bun.diff` and bit-parallel `src/text_diff/{bits,lines}.rs` accelerating `Bun.diff`, `bun pm diff`, `bun lint`, `expect`, `util.diff`, and `node:assert`.
  - **`d37223235fea` (#49482) + `476428f3ae93` (#49324)**: Typed `fd_wait` handle keyed on the IO thread (`src/io/fd_wait.rs`, removes `io_parking.rs`) and 15 IPC re-entry/lifetime/handle fixes.
  - **`feccae1b6e16` (#49372)**: `URLPattern` ported from C++ to Rust; **`25c4fca9ea98` (#49407)**: `ThisPtr` deleted in favor of `RefPtr` callback ownership.
- Tree: one Cargo workspace whose members are `src/*` (~144 crates; no `crates/` dir), `src/codegen/*.ts` (bindgen, cppbind, bundle-modules),
  C++ JSC bindings in `src/jsc/bindings`, `packages/`, `test/`, `bench/`, `scripts/build/` (TypeScript build generating ninja; `scripts/build/deps/*.ts` recipes fetch vendored deps).
- JSC comes from `oven-sh/WebKit` (pin in `scripts/build/deps/webkit.ts`, `WEBKIT_VERSION = cad01dc3cd19aa743283bbfe46944966515d3aec`); local JSC: clone into `vendor/WebKit`, `bun sync-webkit-source`, `bun run build:local`.
- Our fork `aphrody-labs/bun` keeps upstream's layout so merges stay mechanical; fork-only files (`naming.toml`, `paths.allow`, `aphrody-windows.yml`) are additive.

## Workflow

1. Search first: `gh search issues --repo oven-sh/bun "<words>"`; duplicates are closed. Reproduce on the latest canary (`bun upgrade --canary`) before filing.
2. Build: `bun run build` (debug, `build/debug/bun-debug`, ASan on by default on Linux/macOS); `bun bd <args>` builds and runs, e.g. `bun bd test test/js/bun/foo.test.ts`, `bun bd ./repro.ts`.
   Fast Rust check: `cargo check -p <crate>` or `bun run rust:check`. Heavy builds go to the build host (fr1), not the PC.
3. Test: put the test where the area lives (`test/js`, `test/cli`, `test/bundler`, `test/regression`, `test/napi`, `test/bake`); `bun bd test <file>`. The new test must fail without the fix (run it with the system `bun`, it should fail).
4. Verify with the debug binary end to end, not by reading code. For crashes capture the panic text and the exact Bun version.
5. Benchmark (perf claims): `bench/` has its own `package.json` (`bun install` there; mitata 1.0.20); `bun run <name>` from `bench/`, `BUN=path/to/bun` picks the binary. There is no `bun bench` subcommand.
   Use a release build (`bun run build:release`), compare against the system Bun and Node on the same script, report mean and spread (skill `perf-math`).
6. PR: template asks "What does this PR do?" and "How did you verify your code works?". Answer both with commands and output.
7. CI is BuildKite (`.buildkite/ci.mjs`); helpers `bun run ci:status|errors|logs` need `bk` and `BUILDKITE_API_TOKEN`. GitHub Actions only lint, format, release and dependency bumps.
8. Docs voice (`docs/project/contributing.mdx`): active voice, present tense, every example run.

## AI policy (enforced by `.github/workflows/on-slop.yml`)

A PR labelled `slop` is auto-closed. Causes: the problem was not verified to exist, the fix was not tested, wrong assumptions about the codebase, incomplete or misleading text.
AI-written PRs are accepted when they pass those four tests. So: reproduce, test, read the surrounding code, say what was run.

## Open issue classes (snapshot 2026-11-23, `is:issue is:open`)

3,633 open issues and 3,503 open PRs (down from 3,831 issues / 5,946 PRs on 2026-11-17). Historical label breakdown (2026-11-17 baseline): bug 1,900; needs triage 525; bun install 330; bundler 258; confirmed bug 203; crash 190; bun:test 160; windows 141;
needs investigate 95; performance 89; linux 82; bun:serve 69; macOS 68; jsc 66; single-file-executable 51; node:fs 36; regression 36; web:fetch 32; node:http 29; bun:sqlite 29;
sql 27; napi 26; memory usage 24. 510 issues opened and 207 closed in the 30 days before: the backlog grows. Recent crash families: JSC GC write barriers and B3 register
allocation (`jsc`), AOT checker panics, Windows file-lock errors. Best contribution targets: `good first issue` (29), `confirmed bug` with a repro, `performance`, `regression`.
Query form: `gh api -X GET search/issues -f q='repo:oven-sh/bun is:issue is:open label:"performance"' -f per_page=1 --jq .total_count`.

## Optimisation entry points

Hot paths: HTTP server (`bun:serve`, uWebSockets in `packages/bun-usockets`), `node:http`/`node:fs` compat, bundler/transpiler (`js_parser`), install, streams, SQLite/SQL, JSC startup
and the AOT work in `oven-sh/WebKit` (most active area of open PRs on 2026-11-17). Model first (`async-design`, `perf-math`), profile second (`perf`, ETW, `--cpu-prof`), change last.
