# WebKit & JSC Upstream Rules

- **WebKit Commit References**: Inside a WebKit checkout, reference commits by their `git-webkit find` identifier (`NNNNNN@main`) rather than raw SHA-1 hashes. Never invoke `git-webkit` via `python3`.
- **JSC / AOT Generated Sources**: Do not hand-edit generated files under `JavaScriptCore/DerivedSources/aot`; update source definitions (`aot/ir/AOTSchema.def` or `aot/builtins/*.builtins.ts`). Keep allocator and sanitizer flags synchronized with upstream conventions.
- **C++ Style & Smart Pointers**: Follow WebKit C++ style (`Ref`, `RefPtr`, `CheckedPtr`, `WeakPtr`) and load `webkit-best-practices` before changing WebKit/JSC C++ code.
- **Repository Boundary**: Keep WebKit/JSC strictly confined to upstream WebKit/JSC vendor trees; keep `crates/` pure-Rust.
