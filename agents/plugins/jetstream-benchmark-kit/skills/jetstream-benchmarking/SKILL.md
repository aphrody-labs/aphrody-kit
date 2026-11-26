---
name: jetstream-benchmarking
description: "Run and interpret WebKit/JetStream (JavaScript & WebAssembly benchmark suite) in jsc/v8/spidermonkey shells or Chrome/Safari/Firefox, plus Aphrody's bench/engines/jetstream-hyperfine.ts. Use for JS/Wasm engine benchmarking."
---

# WebKit JetStream & Aphrody Engine Benchmarking

Synced from `WebKit/JetStream@5fb9b4915f47`.

## 1. Upstream `WebKit/JetStream` Workflow

1. **Prepare compressed `.z` assets once**:
   `npm install && npm run test:prepare` (runs `utils/compress.mjs --decompress --keep`).
2. **Run in JS Engine Shells** (via `tests/run-shell.mjs` or direct `cli.js`):
   - `npm run test:jsc` / `npm run test:v8` / `npm run test:spidermonkey`
   - Direct `jsc` example: `jsc cli.js -- --test=8bitbench-wasm,richards-wasm --dump-json-results`
3. **Run in Headless Browsers** (via `tests/run-browser.mjs`):
   - `npm run test:chrome` / `npm run test:safari` / `npm run test:firefox` / `npm run test:edge`
   - Local server: `npm run server` → `http://localhost:8010/?test=8bitbench-wasm,web-ssr`
4. **Validation Gates**:
   - `npm run format:check` (prettier + eslint)
   - `npm run test:build` / `npm run test:license` / `npm run test:in-depth`

## 2. Aphrody Local Engine Harness (`bench/engines/jetstream-hyperfine.ts`)

Run Aphrody's Bun + pure-Rust layout/SSR/Wasm benchmark suite:
```sh
bun run bench:engines                # full 15-round median/p95 stats
bun bench/engines/jetstream-hyperfine.ts --quick --hyperfine
```

## Reference Files

- [README.md](./references/README.md) — Preloading, compression, and geometric mean score formula (`5000 / max(ms, 1)`).
- [cli-and-scripts.md](./references/cli-and-scripts.md) — Full `cli.js` flags and `package.json` test matrix.
