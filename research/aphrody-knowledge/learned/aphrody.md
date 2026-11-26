# Learned Rules: Aphrody Labs & Cloudflare Workers

Updated: 2026-11-26 (consolidated from Windows & WSL2 Antigravity brain sessions).

## Architecture & UI Guardrails

- **Strict Rust / Bun boundary (`apps/app/features.ts`)**:
  - `crates/`: Pure-Rust workspace (`#![forbid(unsafe_code)]`, Edition `2024`, MSRV `1.100`, 0 embedded JS/WebKit/V8 engines, 0 `bun.lock`).
  - `apps/`: Bun/TypeScript control plane (`apps/app/`), Chrome MV3 extension (`apps/extension/aphrody/`), and Cloudflare Workers (`.cloudflare/{cdn,edge,kb}/`). Erasable TypeScript (`erasableSyntaxOnly: true`), 0 `Cargo.toml`.
  - `packages/`: Shared TypeScript packages (`astryx`, `base-ui`, `bun-types`, `kumo`), 0 `Cargo.toml`.
  - `third_party/`: Gitignored on-demand upstream checkouts (`DEPS` / `just third-party`); never duplicate crates.io dependencies.
- **Real UI libraries only & delete-before-stacking**:
  - Import upstream UI/graphics libraries directly (`@cloudflare/kumo`, `@phosphor-icons/react`, `echarts`, `pixi.js`, `gpui-component`). Never build homegrown `kit.tsx` switch wrappers, parallel `tokens.ts` CSS bridges, or hand-rolled app shells.
  - Discover assets/themes dynamically from disk or live APIs — zero hardcoded catalogs, toy chats, or fake demo widgets.
  - Delete superseded legacy pages/routes in the same change before adding replacements.
- **Symlink discipline (`AGENTS.md` -> `CLAUDE.md`)**: `AGENTS.md` is tracked in git as mode `120000` pointing to `CLAUDE.md`. Edit `CLAUDE.md` directly and preserve the symlink.

## Cloudflare Workers, Better Auth & Email Service Guardrails

- **Cloudflare Workers Runtime Parity (Zero unguarded `Bun.*`)**:
  - Any module reachable from a Cloudflare Worker (`apps/auto/server/src/worker.ts`, `apps/app/auto/src/`, `apps/app/auto/workflow/`, `.cloudflare/*/worker.ts`) must use Web Standards (`crypto.randomUUID()`, WebCrypto) or `node:crypto` (`nodejs_compat`), or explicitly guard `typeof Bun !== "undefined"`.
  - Local `bun test` passes unguarded `Bun.randomUUIDv7()` / `Bun.CryptoHasher` / `Bun.cron.parse()`, which crash with `500 ReferenceError: Bun is not defined` in production Workers.
- **Better Auth `jwks` Rotation & Cookie E2E Proof**:
  - Whenever `BETTER_AUTH_SECRET` changes, clear stale encrypted Ed25519 rows in D1 `jwks` so `GET /api/auth/get-session` never returns `500`.
  - Never close auth work on `sign-in` `200` alone: verify a full live authenticated cookie round-trip (`sign-up/sign-in` -> `get-session` -> protected `/v1/*` + Durable Object routes), then delete the temporary test account.
- **Cloudflare Email Service**:
  - Send transactional mail from Workers via native `send_email` binding (`env.EMAIL`) with responsive HTML + plain-text templates and strict HTML escaping.
  - Guard inbound `email()` auto-replies with RFC 3834 loop checks.
