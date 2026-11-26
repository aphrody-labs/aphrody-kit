---
name: learn
description: "Local autonomous learning in aphrody: harvest git history, manifests, docs, code graph, CI runs, releases, issues and pull requests of every product into one store, search it"
---
> , distill rules and publish them to AGENTS.md and llms.txt (`aphrody-learn`, `src/learn/`)


# Learning loop (one store: `aphrody-learn`)

`aphrody-learn` (`crates/ai/learn/`) is the only learning store. It reads every product of the repository, keeps the result in one SQLite FTS5 database, searches it, distills rules from it, and writes those rules where agents read them. No network service is involved except GitHub (through `gh`) and the release manifest. The binary is `aphrody-learn` built from `crates/ai/learn/Cargo.toml` (`cargo run --manifest-path crates/Cargo.toml -p aphrody-learn -- ...`).

## Commands

- `aphrody-learn status`: item counts by kind and product, commits, units, CI runs, rules, the harvested head of each repository.
- `aphrody-learn harvest [--repo DIR | --repos DIR] [--no-graph] [--no-remote]`: read git history (incremental), unit manifests, Markdown, replica parity (`replica/` and `docs/replica/`), code graphs (`aphrody-graph` / `aphrody-graph`), CI runs, the release manifest, issues and pull requests.
- `aphrody-learn distill`: turn the corpus into rules: standing rules from `AGENTS.md` and `CLAUDE.md`, pitfalls (areas with the most fix commits), hot areas, files that change together, architecture, replica parity gaps, CI failure rates, releases, open issues, commit style. Every rule carries its evidence.
- `aphrody-learn search <words> [--kind K] [--product P] [--limit N]`: search first, before re-deriving a known fact. Kinds: `rule`, `rule-source`, `doc`, `commit`, `unit`, `ci`, `release`, `issue`, `pr`, `graph`, `replica`, `ecosystem`. The reply carries `codeGraphHits` and `corpusHits` (`src/corpus/`, binary `aphrody-corpus`) next to the store hits.
- `aphrody-learn rules [--product P] [--full]`: the distilled rules as Markdown.
- `aphrody-learn publish [--dry-run] [--publish-all]`: commit, by path through a temporary index onto `origin/main` (or diff against `HEAD` / `--rev` on `--dry-run`), a generated block in each product's `AGENTS.md` (and `CLAUDE.md` when it exists), `docs/knowledge/learned/<product>.md`, `llms.txt` and `llms-full.txt`. The generated blocks are fenced by `<!-- learn:begin ... -->` and `<!-- learn:end -->` comments; edit around them, never inside.
- `aphrody-learn loop`: harvest, distill and publish on an interval; `aphrody-learn systemd` prints a hardened unit for a build host.

## Store

Dataset root: `--root <dir>`, else `APHRODY_LEARN_ROOT` (with `APHRODY_LEARN_XFS_ROOT` fallback), else `/srv/xbuild/aphrody-learn` (or `/srv/xbuild/aphrody-learn`) on a build host, else `~/.fx/learn-xfs`. `learn.db` holds everything; `graphs/<repo>-<product>/` holds the code graphs. Legacy JSONL shards (`observations/`, `corpus/`, `docs/`) are imported once. Text is scrubbed of emails, home paths, IP addresses and tokens before it is stored. Claude Code's own memory directory stays the store for user preferences; `aphrody-learn` holds what code and history can show.

## Upstream Parity, `gh api` Ecosystem & R2 CDN Vault

When auditing or building parity against upstream ecosystems (Wayland, Hyprland, Niri, COSMIC, Jay, Smithay, Iced, egui, GPUI, Android 17):
1. **Harvest real facts via `gh api` and official prebuilt packages (on `n2` Arch Linux)** — never invent versions, themes, or showcase metadata from memory. Extract real theme palettes (`catppuccin/palette`, `tokyonight`, `libcosmic`), `awesome-*` lists, release tags, README showcase images, prebuilt ELF binaries (`readelf -d`, `sha256sum`), and official XML specs (`wayland.xml`, `wayland-protocols`).
2. **Archive in both the Brain and R2 CDN**:
   - Local store & repo docs: `/srv/xbuild/aphrody-learn/parity-vault/` + `docs/knowledge/learned/aphrody.md` + `src/wayland/data/ecosystem_showcase.json`.
   - Public CDN (`r2:aphrody-assets` -> `https://cdn.aphrody.com/v1/`):
     - `https://cdn.aphrody.com/v1/aphrody-android-web/` (real `wgpu` WebGPU Android/Wayland viewer, `0` window `<div>`s)
     - `https://cdn.aphrody.com/v1/aphrody-ecosystem/ecosystem_showcase.json` + `screenshots/` (`gh api` themes, showcases, awesome index)
     - `https://cdn.aphrody.com/v1/wayland-parity/` (manifest, 9 live captures, AF_UNIX & Smithay 0.7 socket traces, 58 XML protocols)
   - Prebuilt binary archive: `r2:aphrody-releases/wayland-parity/`.
3. **Verify live CDN readback by magic bytes** (`0061736d` WASM, `89504e47` PNG, JSON parse) and run `cargo run --manifest-path src/learn/Cargo.toml -- harvest --repo /srv/build/src/aphrody --no-graph --no-remote && cargo run --manifest-path src/learn/Cargo.toml -- distill` on `n2` after major refactors.
