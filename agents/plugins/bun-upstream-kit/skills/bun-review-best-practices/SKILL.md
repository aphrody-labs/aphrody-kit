---
name: bun-review-best-practices
description: "Upstream oven-sh/bun PR review checklist and situational best practices (~2,500 merged PR lessons: testing invariants, Node/Web compat, API design, performance, FFI/ABI, docs). Use before authoring or reviewing Bun runtime/PR changes."
---

# Bun Review & Landing PRs Best Practices

Synced verbatim from `oven-sh/bun@6bd9289db8f2`.

## Reference Files (Load on Demand)

- [REVIEW.md](./references/REVIEW.md) — Unconditional review rules covering test validity, resource cleanup, `unsafe` invariants, error quality, and PR hygiene.
- [landing-prs.md](./references/landing-prs.md) — Situational checklists for:
  - **Node/Web compat** (`node:*`, Web APIs, `src/runtime/node/`)
  - **API design** (user-facing CLI / JS surfaces)
  - **Performance** (hot paths, allocations, perf claims)
  - **Cross-platform** (Win32 / macOS / Linux gating, FFI/ABI)
  - **Dependencies & vendoring** (`vendor/`)
  - **Docs, types, and comments** (`packages/bun-types/`, JSDoc)
  - **PR process**
