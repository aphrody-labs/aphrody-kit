---
name: corpus
description: "Search the local docs corpus on fr1. Use before answering from memory about any of those"
---
> (design.google, Material 3, developer.android.com, source.android.com, Chromium and AOSP docs, GitHub docs, Kotlin, Compose Multiplatform, Rust book/reference/rustc guide, Cargo, std rustdoc) with aphrody corpus and aphrody learn search.


# Docs corpus (`aphrody corpus`)

One SQLite FTS5 store per source under `/srv/xbuild/corpus/` on `fr1` (`<source>.db`), filled by the sibling binary `aphrody-corpus` (crate `crates/aphrody-corpus`). Ask the corpus first, then cite what it returned; an answer about Material 3, Android, Chromium, Kotlin, Rust or Cargo that was not checked here or on the live page is a guess.

## Commands (local pure-Rust `aphrody-corpus` + zero-API-key MCP server replacing Context7)

- `aphrody-corpus mcp`: starts the pure-Rust MCP `2026-07-28` stdio server (`resolve-library-id`, `query-docs`, `query-code`, `read-doc`, `list-sources`) with zero API key, zero quota, local SQLite FTS5 BM25 cache, local `~/.cargo/registry/src` source inspection, and live `llms.txt` / `docs.rs` / `crates.io` / `npm` / `PyPI` / raw GitHub ingestion.
- `aphrody-corpus resolve <lib> [query]`: resolves any library across curated `llms.txt`, `crates.io`, `npm`, `PyPI`, and local Cargo registry.
- `aphrody-corpus query <libraryId> <query> [--limit N] [--refresh]`: searches local SQLite FTS5 BM25 (auto-ingesting on demand).
- `aphrody-corpus code <libraryId> <pattern> [--mode grep|definition|list|read]`: inspects exact local source files and line numbers.
- `aphrody-corpus sources`: ids, titles and licences, derived from the registry in `crates/ai/corpus/src/sources.rs`; never copy the list into a doc.
- `aphrody-corpus status`: per source documents, chunks, bytes, last fetch and the last sync report (`fetched`, `unchanged`, `failed`, `errors`).
- `aphrody-corpus search "<words>" [--source ID] [--limit N]`: bm25 over all stores or one; each hit has `url`, `heading`, a `snippet` (query terms in `[brackets]`), `pinned` (commit-pinned URL for GitHub sources) and `fetched`.
- `aphrody-corpus read <url-substring> [--source ID]`: the full stored markdown of one document.
- `aphrody-corpus sync <id...|all> [--limit N] [--force]`: polite incremental crawl (robots.txt, 250 ms per host, Retry-After, ETag and lastmod, resumable); unchanged documents are skipped.
- `aphrody learn search "<words>"` adds `corpusHits` to the code and history hits; `aphrody corpus ...` forwards to `aphrody-corpus`.

## Refresh

`aphrody-corpus-refresh.timer` on fr1 runs `aphrody-corpus sync all` daily (unit text from `aphrody-corpus systemd --run-as <user> --tmpdir <dir> --root <dir>`). `systemctl list-timers aphrody-corpus-refresh.timer` shows the next run; `journalctl -u aphrody-corpus-refresh` the last report.

## Citing and licences

- Cite the `url` (and `pinned` when present) plus the `fetched` date; a distilled reference states them in its header.
- Google pages (design.google, m3.material.io) are for local search: paraphrase in skills, never paste pages. Android and Chromium text carries CC BY 2.5, Apache-2.0 and BSD-3-Clause; the licence of a source is in `aphrody-corpus sources`.
- `github-orgs` holds metadata of private repositories: it stays on fr1 and is never quoted in public files.

## Where the distilled references live

- `google-design/references/corpus-google-design.md` (design.google, Material 3)
- `android/references/corpus-android.md` (developer.android.com, source.android.com, AOSP)
- `kotlin-compose-m3/references/corpus-kotlin-compose.md` (Kotlin, Compose Multiplatform)
- `rust-cargo/references/corpus-rust-cargo.md` (Rust book, reference, rustc guide, std, Cargo)
- `chromium/references/corpus-chromium.md` (chromium/src docs)
- `corpus/references/sample-qa.md`: five questions answered from the corpus with their citations
