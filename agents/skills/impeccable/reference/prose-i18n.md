# UTF-8, W3C i18n & Anti-Slop Writing (FR / EN)

> Fused from `humanizer` and `no-slop-humanizer` for UI copy, docs, commits, and reports.

## 1. Automated Checks
- Rust CLI / MCP: `aphrody design prose <fr|en> <file>` and `aphrody design i18n`
- Bun checker: `bun tools/humanize-check.ts`

## 2. Rules
- **Encoding (RFC 3629)**: strict UTF-8 NFC, zero mojibake (`Ã©`, `â€™`, `U+FFFD`), explicit `lang` attribute.
- **French (OQLF BDL, CNRTL, Académie française, Le Robert / Imprimerie nationale)**:
  - Accented capitals (`É`, `À`, `Ê`, `Ç`), guillemets `« … »`, typographic apostrophe `’`, non-breaking spaces before `: ; ! ?`.
  - No Title Case in French headings; avoid anglicisms/calques (`faire sens`, `adresser un problème`, `au jour d'aujourd'hui`, `solutionner`, `impacter`).
- **English (GOV.UK Plain English, Cambridge, Merriam-Webster, Purdue OWL)**:
  - Active voice, short concrete verbs (`use` not `utilise`, `buy` not `purchase`, `start` not `commence`, `to` not `in order to`).
  - Zero AI slop tics (`delve`, `pivotal`, `tapestry`, `seamless`, generic buzzwords `unified`/`stack`/`souverain`/`kinetic glass`/`constitution`).
- **UI Copy**: follow [clarify.md](clarify.md) — never use placeholder glyphs (`—`), generic "Error" titles, or empty states without concrete next actions.
