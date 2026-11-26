---
name: aaa-multiplayer-cdn
description: "ay Bridge Layer ('entre-deux' between fw OS and aphrody AAA): deterministic multiplayer netcode (Lightyear QUIC/WebTransport + Matchbox WebRTC + Avian physics), World Partition interest management, and 50 GB zero-egress Cloudflare R2 delta-chunk CDN on our existing fw-edge + n1/n2 infra."
---

# `aaa-multiplayer-cdn` — `aphrody` Bridge, Authoritative Multiplayer & 50 GB R2 CDN

## Role of `aphrody` ("Entre-Deux" Layer)
`aphrody` (`ay/crates/*`) isolates game code (`aphrody`) from OS/infra specifics (`aphrody`):
- `aphrody-core` (C ABI / JNI / Wasm FFI bindings), `aphrody-app-protocol` (RPC & replication framing), `aphrody-accounts` + `aphrody-vault` (player identity, session tokens, anti-cheat signing), `aphrody-cf` (Cloudflare Workers/R2/DO bindings), `aphrody-build` + `aphrody-media` + `aphrody-design` (asset packaging & Material 3 bridge).

## Multiplayer Architecture (Native + WebAssembly)
Grounded in live-pinned Nov 2026 Rust stack (`world.lock.toml`):
- **Physics & Determinism**: `Jondolf/avian` (`e496f4a7620a`) in fixed timestep (`60 Hz` or `120 Hz`) coupled with `VerseTransaction<T>` atomic rollback for zero desync.
- **Replication & Transport**:
  - **Native (Windows/Linux/macOS)**: `cBournhonesque/lightyear` (`736e16950abb`) over **QUIC** (UDP, 0-RTT, unreliable state snapshots + reliable ordered RPCs).
  - **Browser (Wasm + WebGPU)**: **WebTransport** (primary) with automatic **WebRTC DataChannel** fallback via `johanhelsing/matchbox` (`02ca84838c13`).
- **Spatial Interest Management**: Driven directly by `WorldPartitionGrid` (`128 m` cells) — each client only receives entity deltas for `Resident` cells (`radius = 2..8` by `ScalabilityTier`), capping bandwidth at `< 128 KB/s` per player even in 1000-player worlds.
- **Current Infra Placement (Zero New Cloud)**:
  - **Edge Matchmaking & Lobbies**: Cloudflare Durable Objects in `crates/fw-edge` (isolated per game tenant, global Anycast WebSocket/WebTransport signaling).
  - **Authoritative Dedicated Game Servers**: Fleet nodes `n1` (`fr1`, 12 vCPU) & `n2` (`prd`, 8 vCPU Zen 4) running Linux CachyOS + `io_uring` + BBR3 + `aphrody-redis` (`127.0.0.1:16379` session/leaderboard cache) + `aphrody-postgres` PG19 (`16432` PgBouncer persistent player inventory & replay ledger).

## 50 GB Game Asset CDN on Existing `fw-edge` + Cloudflare R2
Reuses `crates/fw-edge/src/drive_cdn.rs` R2 streaming (`Range`, `ETag`, `304`, `FixedLengthStream`) with zero egress fees:
- **Content-Addressed 4 MiB Chunks**: `cook.py` splits 50 GiB cooked pak trees into `<= 4 MiB` SHA-256 chunks (`12,800` max) stored in R2 (`s3://aphrody-game-cdn/chunks/<sha256[0..2]>/<sha256>`).
- **Delta Patching**: Clients download only `ddc_manifest.json` (`< 2 MiB` Zstd), diff local SHA-256 table, and fetch missing chunks concurrently via HTTP/3 `Range` requests with `Cache-Control: public, max-age=31536000, immutable`.
- **Browser Streaming (Wasm + WebGPU)**: Boot shell `< 6 MiB` (Wasm + Material 3 HUD + `t=0` Genie anchor); World Partition streams KTX2/GLB chunks on demand from `https://cdn.aphrody.com/world/chunks/<sha256>` into Origin Private File System (OPFS) cache.
- **CLI / MCP / HTTP**: `fw edge cdn sync-ddc`, `fw cluster game-server deploy --node n1`, `POST /api/multiplayer/matchmake`, `GET /world/chunks/{sha256}`.
