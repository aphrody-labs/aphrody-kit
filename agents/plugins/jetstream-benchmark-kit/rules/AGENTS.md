# JetStream & Engine Benchmarking Rules

- **Release Builds Only**: Never report JetStream or engine benchmark numbers from debug builds; build release binaries first (`bun run build:release`, `cargo build --profile dist`).
- **Preloading & Decompression Parity**: Prepare/decompress benchmark suites before shell or browser runs and keep prefetching enabled unless debugging, so disk I/O does not skew scores.
- **Geometric Mean Scoring**: Aggregate JetStream sub-scores (`First`, `Worst`, `Average`) using geometric mean so multiplicative gains weigh equally across suites.
- **Engine Parity Reporting**: Pair JS/Wasm JetStream runs with `bun run bench:engines` and report median, p95, and sample count.
