---
name: webkit-best-practices
description: "Authoritative WebKit/WebKit code style, commit review, AI policy, security policy, and oven-sh/WebKit JSC/WTF/bmalloc/AOT build guide. Use whenever building, patching, or reviewing JavaScriptCore, WTF, bmalloc, or upstream WebKit C++."
---

# WebKit & JavaScriptCore Best Practices

Synced from `oven-sh/WebKit@cad01dc3cd19` and `WebKit/WebKit@eb00b31ae355`.

## Reference Manuals (Progressive Disclosure)

- [oven-webkit-CLAUDE.md](./references/oven-webkit-CLAUDE.md) — Bun's WebKit fork: CI `lanes.mjs`, `icu/source.json`, CMake `JSCOnly` flags, AOT IR/builtin codegen rules, `WTF::Vector` ASan ABI matching, and `ENABLE_FUZZILLI`.
- [code-style.md](./references/code-style.md) — Official WebKit C++/Objective-C/IDL coding guidelines.
- [commit-review.md](./references/commit-review.md) — WebKit commit & review standards.
- [ai-tool-use-policy.md](./references/ai-tool-use-policy.md) — Upstream WebKit AI tool disclosure and verification policy.
- [security-policy.md](./references/security-policy.md) — Security reporting & boundary rules.
