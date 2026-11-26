---
name: no-slop-humanizer
description: "Detect and remove slop before it is produced, in prose, code, design and reasoning. Use before any reply, report, commit, README, UI copy, code change or plan"
---
> the checks are concrete patterns seen in real agent sessions, not style advice.


# No slop: writing, code, design, thinking

Run the four checks before producing anything, not after. Each item is a pattern that has actually shipped and had to be undone.

## 1. Thinking

- **Look before building.** Search what exists first: `bun run app:graph`, `cargo metadata --no-deps`, grep `crates/`, list `apps/workers/`. Two implementations of one capability (two code graphs, a second Worker, a second Docker skill) is the most expensive slop.
- **Read the API, then write the call.** Query `aphrody-docs` (`resolve-library-id` + `query-docs`) or the crate source before using a function or claiming production readiness (e.g. `pingora 0.9.1` marks `rustls` *Highly Experimental*; Cloudflare Workers `IMAGES` has no native VP8L lossless flag).
- **Finish one thing before fanning out.** Launching agents, registering repos or adding catalog entries is not progress until something is wired, tested and verified live.
- **An agent's report is a lead, not a fact.** Check the commit, the test output or the live response before repeating it.

## 2. Code

- **Tests that cannot fail are slop.** `assert_eq!(s, X.min(Y).max(s))` always passes. Every assertion must fail on a plausible bug.
- **No invented items:** modules, derives, methods, flags, features or config keys that were not read in the source or docs this session.
- **No hype naming in code, UI, manifests, or directories:** never name apps, extensions, modules, or titles `Super App`, `Super Extension`, `Unified`, `Ultimate`, `Next-Gen`, `Blazingly fast`, or `Seamless`. Use concrete product names (`Aphrody`, `ay`, `craft`).
- **Name collisions and shadowing:** a second `fn quota` on the same type, a helper that hides a public method.
- **State transitions:** for every flag a function sets, check every path that should clear it (trash/restore left `trashed_by_ancestor` set).
- **Rust workspace discipline:** zero `String::from_utf8_lossy`, zero `todo!()`/`unimplemented!()` in non-test code, zero forbidden C++ engines (`v8`, `rusty_v8`, `skia-safe`, `cef`, `webkit2gtk`, `rquickjs`) inside `crates/`.
- **Chrome MV3 & Web UI:** zero inline `<script>` or `on*=` handlers, zero ephemeral service-worker globals (`chrome.storage.local` + `chrome.alarms`), explicit side-panel open trigger, real icon files or omit `icons`.
- **String literals that carry syntax:** raw strings containing `"#` need `r##`.
- **Shell on Windows:** strip `\r`, never feed backslash paths to `sed`/`xargs`, never `pkill -f` a pattern that matches the current command line.
- **Git on a shared tree:** check `git diff --cached --name-only` before every commit (another agent may have staged files); never replace a whole `Cargo.lock` from another checkout without diffing package names first.

## 3. Writing (replies, reports, commits, docs)

- **Write in the reader's language.** A French message gets a French reply. Follow `.agents/skills/humanizer/references/i18n-fr-en-standards.md` and run the aggressive slop auditor/cleaner: `bun run app:slop` (audit) or `bun run app:slop:fix` (auto-clean + junk purge).
- **UTF-8 / Unicode / CLDR / W3C i18n (RFC 3629)**: valid UTF-8 NFC only (zero mojibake `Ã©`/`â€™`, zero `U+FFFD`), explicit `lang`, locale-aware dates/numbers/plurals (`fr-FR`, `fr-CA`, `en-US`, `en-GB`).
- **French (OQLF BDL, CNRTL, Académie française *Dire, Ne pas dire*, Le Robert / Imprimerie nationale)**: accented capitals (`É`, `À`, `Ê`, `Ç`), non-breaking spaces before `: ; ! ?`, guillemets `« … »`, no Title Case on French headings, no stacked `-ing`-style present participles, no calques (`faire sens`, `adresser un problème`, `supporter`, `basé sur`, `au jour d'aujourd'hui`, `solutionner`, `impacter`).
- **English (Cambridge *English Grammar Today*, Merriam-Webster, GOV.UK *A to Z* Plain English, Purdue OWL)**: active voice, short concrete verbs (`use` not `utilise`, `buy` not `purchase`, `start` not `commence`, `to` not `in order to`), consistent US/UK spelling per file.
- **Report shape:** what changed, the evidence, what is next; about ten lines. No tables or bold-label lists for a three-fact answer, no "Status:" preamble, no recap of earlier turns, no restating the plan.
- **No questions when the decision has a sensible default** and the user said to act; decide and say what was decided.
- **Claims match the state.** "Tracked" is not "integrated"; "uploaded" is not "live"; a number comes from a command run in this turn. Never cite bare `(HTTP 200)` as visual or functional proof — report rendered output, DOM/asset content, or verified magic bytes.
- **Prose tells:** binary contrasts ("not just X, but Y"), throat-clearing ("It is worth noting"), hype ("seamless", "blazingly fast") without a measured number, em-dash cadence, triads of synonyms, dramatic one-line closers.

## 4. Design

- **Measure first, then decide.** Record computed values from the reference (sizes, radii, colours) and write down which ones you changed and why (for example 32px nav items raised to 48px targets).
- **WebGPU WGSL only (zero WebGL) & unified asset/icon/CDN stack.** Never add WebGL libraries or hardcoded icon switches across Aphrody Labs; use native `navigator.gpu` WGSL (`apps/app/design/src/media.ts`), `@iconify/react` (`api.iconify.design`), `@phosphor-icons/react`, `motion`, and `https://cdn.aphrody.com`.
- **No placeholder glyphs or labels as content:** "—" in data cells, "Error" as a page title, an icon plus a generic sentence as every empty state. Say what is missing and what to do.
- **Real libraries, never homegrown wrappers or color-only themes:** render dashboards with real upstream components (`@cloudflare/kumo` `Sidebar`/`LayerCard`/`Table`/`TimeseriesChart`), real icons (`@phosphor-icons/react`), real charts (`echarts`), and real animated sprite engines (`pixi.js`). Never build custom `kit.tsx` wrappers, duplicate `tokens.ts` CSS bridges, or hand-rolled nav shells.
- **Zero hardcoded data or fake widgets:** never ship static repo catalogs, fake GenUI preset cards, mock pet chats, or hardcoded asset/theme lists. Discover assets dynamically and wire every control to a real backend query or mutation.
- **Delete legacy code before stacking:** remove superseded pages, inline HTML dashboards, and dead wrappers in the same change instead of accumulating code on a shaky base.
- **Tokens from `DesignEngine`, never literals:** emit library CSS variables directly from `apps/app/design/src/libraries.ts` (`GET /design/library/kumo`), never hex typed into CSS.
- **Verify rendered pixels and interactions:** run `impeccable detect` (0 anti-patterns), exercise every interactive control in live Chrome, and inspect fresh desktop + mobile screenshots with `read_file` before claiming done.

## 5. Zero HTML/DOM OS Mocks & Zero `clippy`-Only Parity Claims

- **Never fake a Wayland compositor, Android 17 surface, GPU terminal, or Rust OS in basic HTML/CSS `<div>` windows.** Always build on and deploy the monorepo's real GPU engines under `crates/`:
  - Native Wayland / Android 17: `crates/os/android_platform` + `crates/studio/compositor` + `crates/studio/desktop` (GPUI / WGPU v30).
  - Browser WebGPU: `crates/wasm/android_web` (`wgpu 30` single `<canvas>`, `0` window `<div>`s) or `crates/gpui/gpui_web` WebGPU `<canvas>`.
  - Shared protocol & layout core: `crates/studio/wayland` (`wire.rs`, `hyprland.rs`, `session_modes.rs`, `ecosystem.rs`). Never add toy homegrown compositor stubs.
- **Never declare parity from `cargo clippy`, `2/2 tests PASS`, or prose tables.** Real parity requires:
  1. Downloading and inspecting actual upstream prebuilt binaries/releases (`readelf -d`, `sha256sum`, CLI/IPC output, official XML protocols).
  2. Harvesting real themes, `awesome-*` catalogs, releases, and README showcase images via `gh api` (never inventing fake showcase entries or hex palettes).
  3. Archiving binaries, screenshots, socket proofs, and manifests into the brain (`/srv/xbuild/aphrody-learn/parity-vault/`) and R2 CDN (`https://cdn.aphrody.com/v1/...`), verified by live magic-byte readback (`0061736d` for `.wasm`, `89504e47` for `.png`), not HTTP `200` alone.
  4. Running live interactive verification (`aphrody verify-ui web` with `assert_webgpu_canvas`, `aphrody verify-ui cli`, `aphrody verify-ui run`, or built-in browser readback) proving `0` console errors and real GPU/socket behavior.

## Rewrite pass

Replace abstractions with the concrete verb and the measured fact, cut what the reader already knows, keep technical terms exact, and never invent a metric.
