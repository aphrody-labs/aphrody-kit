---
name: bun-maintenance-commands
description: "Upstream oven-sh/bun maintenance workflows converted from .claude/commands: find duplicate PRs, triage issues, upgrade BoringSSL, upgrade Node.js tests/headers, and upgrade WebKit/JSC."
---

# Bun Upstream Maintenance Runbooks

Converted from `oven-sh/bun/.claude/commands/*.md` (`6bd9289db8f2`) for Antigravity CLI:

- [find-duplicate-prs.md](./references/find-duplicate-prs.md) — Inspect PR diffs and check for overlapping open PRs.
- [find-issues.md](./references/find-issues.md) — Search and deduplicate upstream GitHub issues.
- [upgrade-boringssl.md](./references/upgrade-boringssl.md) — Update vendored BoringSSL in `vendor/boringssl`.
- [upgrade-nodejs.md](./references/upgrade-nodejs.md) — Sync Node.js test suites / compatibility targets.
- [upgrade-webkit.md](./references/upgrade-webkit.md) — Upgrade `vendor/WebKit` and bump `WEBKIT_VERSION` in `scripts/build/deps/webkit.ts`.
