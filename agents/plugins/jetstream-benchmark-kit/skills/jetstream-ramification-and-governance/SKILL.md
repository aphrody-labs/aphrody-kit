---
name: jetstream-ramification-and-governance
description: "Memory-footprint benchmarking of JavaScriptCore/JetStream using WebKit/JetStream RAMification.py (Current Footprint, Peak Footprint, vmmap, smaps_rollup) and JetStream multi-engine governance rules."
---

# JetStream RAMification Memory Profiling & Governance

Synced from `WebKit/JetStream@5fb9b4915f47`.

## `RAMification.py` Memory Benchmark Driver

Measures `Current Footprint`, `Peak Footprint`, optional macOS `vmmap --summary`, and Linux `/proc/<pid>/smaps_rollup` across four test buckets, producing an aggregated allocation geometric mean:

- **JIT Tests** (`--run-jit` / `-j`): 62 JS + Wasm workloads.
- **No-JIT Tests** (`--run-no-jit` / `-n`): 43 workloads with `--useJIT=false -e testIterationCount=1`.
- **Grouped Tests** (`--run-grouped-tests` / `-g`): multi-workload sequences inside a single `jsc` instance to measure heap recovery between workloads.
- **LuaJSFight** (`--lua` / `-l`): interpreter baseline under `Malloc=X` (`--useJIT=false --forceMiniVMMode=true`).

### Key Flags

```sh
python3 RAMification.py -c /path/to/jsc -d /path/to/JetStream -o ramification.json -f
# Add -m for macOS vmmap or --smaps for Linux smaps_rollup (sets JS_SHELL_WAIT_FOR_INPUT_TO_EXIT=1)
```

## Governance & Benchmark Change Discipline

See [Governance.md](./references/Governance.md):
- **Trivial** (whitespace, docs, unofficial tests): 1 non-author reviewer from a participating engine (Blink/V8, Gecko/SpiderMonkey, WebKit/JSC).
- **Non-trivial** (official tests, runners, bug fixes): >= 2 engine approvals, 10-day objection window.
- **Major** (new version release or governance policy): full consensus across participating browser engines.
