# `@aphrody/bun-types`

Canonical shared Bun `1.4.6+` and TypeScript 7 type definitions for all Aphrody Labs repositories (`aphrody-kit`, `aphrody`, `ay`, `gs`, `nie`, `shenron`).

## What it provides

- **Live upstream `oven-sh/bun` `packages/bun-types` parity** (synced via `bun scripts/sync-bun-types.ts`, pinned in `UPSTREAM.json`), including `Bun.diff`, `Bun.TOML.stringify`, `Bun.XML`, `Bun.Image`, `Bun.WebView`, `Bun.FetchSession`, `Bun.ModuleGraph`, `Bun.cron`, `Bun.markdown`, `Bun.deepMatch`, `Bun.randomUUIDv5`, `Bun.JSONC/JSON5/JSONL`, `Bun.Archive`, `Bun.Terminal`, `Bun.SQL`, `Bun.S3Client`, `Bun.RedisClient`, `Response.textStream()`, `bun:ffi` `cc`, `bun:test` `aroundAll`/`aroundEach`/`onTestFinished`/`expectTypeOf`, and TypeScript 7.1 `ts7.1/` import-attributes support.
- **Live runtime gap fixes** ([`aphrody-runtime.d.ts`](aphrody-runtime.d.ts)): `ReadableStream.{text,json,bytes,blob}` and `Bun.registerMacro`, enforced against `Object.getOwnPropertyNames(Bun)` by `test/bun-types.test.ts`.
- **Aphrody Labs built-in modules** ([`aphrody.d.ts`](aphrody.d.ts)): `bun:posix`, `bun:wasm`, `bun:cross`, `bun:compat`, `bun:gpu`, `bun:dioxus`, `bun:taffy`.
- **Shared strict TypeScript 7 base config** ([`strict.tsconfig.json`](strict.tsconfig.json)): extend `@aphrody/bun-types/tsconfig` for `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, and `verbatimModuleSyntax`.

## Usage in consumer repos

Map `@types/bun` to `@aphrody/bun-types` so `"types": ["bun"]` resolves automatically with zero `tsconfig.json` boilerplate:

```json
{
  "devDependencies": {
    "@aphrody/bun-types": "^0.3.0",
    "@types/bun": "npm:@aphrody/bun-types@^0.3.0"
  }
}
```
