# `@aphrody/craft-web`

Browser & Wasm runtime bridge pairing with `aphrody-craft-gpui`, `gpui_web`, and `craft-web-host`:

- `probeWebCapabilities()` & `resolveWebBackend()` — live WebGPU -> WebGL2 backend resolution + `SharedArrayBuffer` / `Atomics.waitAsync` threading detection.
- `CoalescedImeMirror` — 512 UTF-16 code unit sliding window around the caret with 1-write-per-turn coalescing (matching `zed/crates/gpui_web/src/ime_mirror.rs`).
- `isCanvasFallbackEligible()` & high-bit `FontId` codec — `OffscreenCanvas` Emoji/CJK fallback without bloating `.wasm` bundles.
- `CraftWebHostBridge` — typed host-page message contract (`craft-web-host`) + JSON-RPC semantic snapshot & command dispatch (`gpui-agent` / MCP parity).
