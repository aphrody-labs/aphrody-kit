---
name: humanizer
description: "Remove AI writing tics from a text (French or English) without changing what it says. Enforces RFC 3629 UTF-8, Unicode CLDR / W3C i18n, French grammar & typography (OQLF, CNRTL, Académie française, Le Robert / Imprimerie nationale), and Plain English (Cambridge, Merriam-Webster, GOV.UK, Purdue OWL)."
license: MIT
metadata:
  upstream: "blader/humanizer@b48c832f0f80 (fork aphrody-labs/humanizer)"
---
> interface text, pages, docs, READMEs, commit messages, release notes. blader/humanizer (MIT).

# humanizer

Rewrite for a specific reader, keep the meaning, the facts and the useful length.
- Catalogue of the 26 AI writing tics: `references/patterns.md` (upstream, English).
- Authoritative UTF-8 / Unicode CLDR / W3C i18n, French grammar & typography (OQLF BDL, CNRTL, Académie française *Dire, Ne pas dire*, Le Robert / Imprimerie nationale), and Plain English (Cambridge *English Grammar Today*, Merriam-Webster, GOV.UK *A to Z Style Guide*, Purdue OWL): `references/i18n-fr-en-standards.md`.

Machine verification before shipping prose or UI copy:
```bash
bun tools/humanize-check.ts <path> [--lang fr|en|auto] [--fix] [--json]
```

## Tics to remove (summary)

- Staging: "not X but Y", one-line dramatic punchline, hollow maxims, preamble ("here is what you need to know"), rebuttal of an absent opponent.
- Mechanical rhythm: forced triads, repeated sentence openings, em dashes everywhere, stacked qualifiers, passive voice without a subject, stacked French present participles copied from English `-ing`.
- Inflation & Plain English (GOV.UK / blader): banish `delve`, `seamless`, `tapestry`, `unlock`, `elevate`, `robust`, `pivotal`, `utilise` (→ `use`), `purchase` (→ `buy`), `commence` (→ `start`), `facilitate` (→ `help`), `leverage` (→ `use`), `in order to` (→ `to`), `prior to` (→ `before`).
- French calques & pleonasms (Académie française *Dire, Ne pas dire* / OQLF / CNRTL): banish « véritable », « incontournable », « au cœur de », « fluide », « révolutionner », « booster », « sublimer », « faire sens » (→ « avoir du sens »), « adresser un problème » (→ « régler »), « supporter » (→ « prendre en charge »), « basé sur » (→ « fondé sur »), « au jour d'aujourd'hui » (→ « aujourd'hui »), « solutionner » (→ « résoudre »), « impacter » (→ « affecter »).
- Reflex formatting: decorative bold, "**Label**: text" lists, decorative headings, English Title Case on French headings, mixed typographic quotes.
- Chat leftovers: "Great question", "I hope this helps", knowledge-cutoff disclaimers, title repeated in the first sentence, text that talks about the document instead of the subject.
- Wrong reader: re-explaining what the reader already knows.

## src rules

1. **UTF-8 NFC & i18n (RFC 3629, Unicode CLDR, W3C i18n)**: zero mojibake (`Ã©`, `â€™`), zero `U+FFFD`, NFC normalization, explicit `lang` attributes, CLDR locale formatting (`Intl.*` / ICU4X for `fr-FR`, `fr-CA`, `en-US`, `en-GB`), 15–30% UI width headroom for French.
2. **Zero emoji in technical docs/code, zero AI attribution, no unmeasured promise** (figures only if sourced).
3. **French typography (Imprimerie nationale / Le Robert / OQLF)**: narrow non-breaking space (`U+202F`) before `; ! ?`, non-breaking space (`U+00A0`) before `:`, guillemets `«\u00A0…\u00A0»`, accented capitals (`É`, `È`, `Ê`, `À`, `Ç`, `Œ`), no Title Case on French headings.
4. **English (Cambridge / Merriam-Webster / GOV.UK / Purdue OWL)**: active voice, short concrete verbs, consistent `en-US` or `en-GB` per file, audience-calibrated diction.
5. **Interface**: short action verbs on buttons, error messages that say what to do, no final period on labels.
6. **Do not rewrite**: quotations, legal text, command output, code, proper nouns, text the author intended that way.
7. **Output**: the rewritten text alone, then one line per possible change of meaning; never a comment on the method.
