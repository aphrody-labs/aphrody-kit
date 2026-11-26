# Global Engineering Rules (Aphrody Labs)

- **Real code only**: Call and link upstream libraries directly (`@cloudflare/kumo`, `@phosphor-icons/react`, `echarts`, `pixi.js`, `gpui-component`, crates.io). Never write placeholder wrappers (`kit.tsx`, duplicate CSS `tokens.ts` bridges), mock mini-apps, or stub tests.
- **Native over IPC**: Link components in one binary when possible; do not add FFI or WebSocket hops between crates that compile together.
- **Delete before stacking**: Remove superseded legacy UI, routes, wrappers, and dead configs in the same change before adding replacements.
- **Code speaks, not conversation**: Never copy user prompts, chat rules, or agent self-talk into code comments, READMEs, or UI text. Comments explain only non-obvious constraints.
- **Systems craft**: Favor flat control flow, clear data structures that eliminate special cases, compact memory layouts, and measured numbers over adjectives.
- **Tooling discipline**: Use `cargo xtask` for Rust build/codegen logic, `just` as a thin task dispatcher, and `bun` for TS/JS scripts. Structure skills and docs with progressive disclosure (short index + `references/`).
- **Git hygiene**: Use the repository's configured identity and `<subsystem>: <concise change>` commit messages; enforce LF line endings via `.gitattributes` and `.editorconfig`.
- **Verify before claiming**: Read actual manifests and APIs before editing; confirm real builds, tests, payloads, magic bytes, and rendered UI (`impeccable detect`, live browser screenshots) before reporting completion.
