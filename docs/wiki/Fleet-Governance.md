# Fleet Governance & Cluster Routing

`fleet.json` + `scripts/fleet-control.ts` provide declarative audit, routing, and safe upgrades across all 7 Aphrody Labs repositories (`aphrody-kit`, `aphrody`, `ay`, `gpui-store`, `gs`, `nie`, `shenron`) and cluster nodes (`n1`–`n4`).

## Commands
- `just fleet-status --cluster` — Audit HEAD parity, dirty trees, `.bun-version`, and `@aphrody/*` versions against `n1`.
- `just fleet-route <key> [replicas]` — Deterministic weighted HRW placement matching `aphrody-corelib::RendezvousRouter`.
- `just fleet-upgrade --version X.Y.Z` — Upgrades clean consumer repos only, runs each repo's verification suite, and automatically rolls back on failure.
