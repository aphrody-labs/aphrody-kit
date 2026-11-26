# UTF-8, Unicode, W3C i18n, Français & Plain English — Référentiel agents

Référentiel canonique pour que tout texte produit par un agent (interface, documentation, réponse, message de commit, note de version) respecte l'encodage UTF-8, la typographie française, la grammaire vivante et le Plain English — sans aucun tic d'IA.

---

## 1. Encodage, Unicode & Internationalisation (W3C / CLDR)

### Sources officielles
- **IETF RFC 3629 (UTF-8)** : <https://www.rfc-editor.org/rfc/rfc3629> — encodage sur 1 à 4 octets, rejet strict des surrogates (`U+D800`–`U+DFFF`) et des formes surlongues (*overlong*).
- **Analyse FR de la RFC 3629 (Stéphane Bortzmeyer)** : <https://www.bortzmeyer.org/3629.html>.
- **Unicode CLDR** : <https://cldr.unicode.org/> et <https://github.com/unicode-org/cldr> — règles XML/JSON par locale (`fr-FR`, `fr-CA`, `en-US`, `en-GB`) : dates, heures, pluriels, séparateurs de milliers/décimales, devises, ponctuation.
- **W3C Internationalization (i18n)** : <https://www.w3.org/International/i18n-drafts/nav/learn> et <https://www.w3.org/International/articlelist>.

### Règles strictes d'encodage et d'i18n
1. **UTF-8 NFC partout** : aucun caractère de remplacement `U+FFFD` (``), aucun mojibake UTF-8 lu en Latin-1/Windows-1252 (`Ã©`, `Ã¨`, `Ã `, `â€™`, `Â«`, `Â»`). Toujours normaliser en **NFC** (les lettres accentuées précomposées `é` = `U+00E9`, pas `e` + `U+0301`).
2. **Balisage de langue & direction (W3C i18n)** : toujours déclarer `lang="fr"` / `lang="en"` (ou BCP 47 complet `fr-FR`, `fr-CA`, `en-US`, `en-GB`) sur `<html>` et sur les fragments d'une autre langue ; utiliser les propriétés CSS logiques (`margin-inline-start`, `padding-inline`, `text-align: start`) plutôt que `left`/`right`.
3. **Formatage culturel CLDR** : ne jamais concaténer à la main une date, une devise ou un pluriel. Utiliser `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.PluralRules` (JS/Bun) ou ICU4X (Rust) :
   - `fr-FR` : `1 234,56 €`, `22 novembre 2026`, `14 h 30` (espace fine insécable `\u202F` en séparateur de milliers, virgule décimale).
   - `en-US` : `$1,234.56`, `November 22, 2026`, `2:30 PM`.
   - `en-GB` : `£1,234.56`, `22 November 2026`, `14:30`.
4. **Budget d'expansion UI** : le français est en moyenne **15 à 30 % plus long** que l'anglais — ne jamais figer une largeur de bouton ou d'onglet sur la longueur du libellé anglais.

### Table des points de code typographiques clés
| Caractère | Point de code | Nom Unicode | Usage |
| :--- | :--- | :--- | :--- |
| ` ` | `U+00A0` | NO-BREAK SPACE | Avant `:`, après `«`, avant `»`, entre nombre et unité (`12 Mo`, `40 px`) |
| ` ` | `U+202F` | NARROW NO-BREAK SPACE | Avant `;`, `!`, `?`, séparateur de milliers français (`1 000`) |
| `«` / `»` | `U+00AB` / `U+00BB` | LEFT/RIGHT DOUBLE ANGLE QUOTATION MARK | Guillemets français primaires (`« texte »`) |
| `’` | `U+2019` | RIGHT SINGLE QUOTATION MARK | Apostrophe typographique en prose éditoriale (droite `'` dans le code) |
| `—` / `–` | `U+2014` / `U+2013` | EM DASH / EN DASH | Incise ponctuelle (jamais en cadence répétitive d'IA) ; `–` pour intervalles (`2024–2026`) |
| `…` | `U+2026` | HORIZONTAL ELLIPSIS | Points de suspension uniques (jamais `...` en prose publique) |
| `É È Ê À Ç Œ` | `U+00C9` `U+00C8` `U+00CA` `U+00C0` `U+00C7` `U+0152` | Capitales accentuées et ligature | **Toujours accentuer les majuscules en français** (`État`, `École`, `Être`, `À`, `Ça`, `Œuvre`) |

---

## 2. Langue française : Grammaire, Conjugaison, Vocabulaire & Typographie

### Sources de référence
- **OQLF — Vitrine linguistique (BDL)** : <https://vitrinelinguistique.oqlf.gouv.qc.ca/banque-de-depannage-linguistique> et conjugaison <https://vitrinelinguistique.oqlf.gouv.qc.ca/la-grammaire/le-verbe/conjugaison>.
- **CNRTL / CNRS** : <https://www.cnrtl.fr/> (Trésor de la langue française informatisé, Morphalou, synonymie et proxémie).
- **Académie française — *Dire, Ne pas dire*** : <https://www.academie-francaise.fr/la-langue-francaise-dire-ne-pas-dire/dire-ne-pas-dire>.
- **Le Robert — Guide de la langue française** : <https://dictionnaire.lerobert.com/guide> (règles inspirées du *Lexique des règles typographiques en usage à l'Imprimerie nationale*).

### Typographie française (Imprimerie nationale / Le Robert)
1. **Ponctuation double (`;`, `:`, `!`, `?`)** : précédée d'une espace fine insécable (`U+202F` devant `;`, `!`, `?` ; `U+00A0` devant `:`) et suivie d'une espace normale. Jamais d'espace avant `.` ni `,`.
2. **Guillemets** : en prose publique française, utiliser `«\u00A0…\u00A0»` (et guillemets courbes `“…”` uniquement au second niveau). Réserver `"..."` au code, JSON et ligne de commande.
3. **Majuscules** : **toujours accentuées** (`État`, `Édition`, `À propos`, `Être`, `Çà et là`). Pas de *Title Case* anglais sur les titres français : seule la première lettre du titre prend une majuscule (*Gestion des clés SSH*, jamais *Gestion Des Clés SSH*).
4. **Syntaxe naturelle** : éviter les participes présents empilés calqués de l'anglais `-ing` (*« offrant une expérience fluide, permettant aux utilisateurs de… »* → couper en deux phrases avec des verbes conjugués).

### Chasse aux calques, anglicismes et pléonasmes (*Dire, Ne pas dire* / OQLF)
| À bannir (calque / tic IA) | Forme française naturelle |
| :--- | :--- |
| faire sens | avoir du sens, être logique |
| adresser un problème / un point | régler un problème, traiter un point |
| supporter (une fonction, un format) | prendre en charge, gérer |
| basé sur | fondé sur, reposant sur, issu de |
| au jour d'aujourd'hui | aujourd'hui, actuellement |
| suite à | à la suite de, après |
| au niveau de (fourre-tout) | pour, quant à, dans |
| impacter | affecter, toucher, modifier |
| solutionner | résoudre |
| performer | réussir, être performant |
| initier (un processus) | lancer, démarrer, engager |
| finaliser | achever, terminer |
| véritable / incontournable / au cœur de / fluide / sublimer / booster | supprimer ou remplacer par un fait mesuré |
| en termes de | pour, en matière de, sur le plan de |
| c'est pourquoi il convient de noter que | supprimer le préambule, aller au fait |

---

## 3. Langue anglaise : Grammaire, Usage & Plain English

### Sources de référence
- **Cambridge Dictionary — *English Grammar Today*** : <https://dictionary.cambridge.org/grammar/british-grammar/> (grammaire fondée sur un corpus réel > 2 milliards de mots).
- **Merriam-Webster — *Grammar & Usage*** : <https://www.merriam-webster.com/grammar> et <https://www.merriam-webster.com/grammar/usage-notes> (phrasal verbs, usage contemporain, *singular they*).
- **GOV.UK — *A to Z Style Guide* (Plain English)** : <https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide/>.
- **Purdue OWL — *Diction & Tone*** : <https://owl.purdue.edu/owl/general_writing/writing_style/diction/index.html> et <https://owl.purdue.edu/owl/subject_specific_writing/professional_technical_writing/tone_in_business_writing.html>.

### Règles Plain English (GOV.UK / Cambridge / Purdue OWL)
1. **Voix active et verbes courts** : sujet concret + verbe d'action court (*« The worker parses the header »*, pas *« The header is parsed by the worker »*).
2. **Cohérence de variante** : choisir **en-US** (`color`, `analyze`, `center`) ou **en-GB** (`colour`, `analyse`, `centre`) par document/produit et ne jamais mélanger dans un même fichier.
3. **Phrasal verbs et *singular they*** : privilégier les verbes naturels (*set up*, *run*, *check*, *cut*) plutôt que les latinismes lourds ; utiliser *they/them* pour une personne générique plutôt que *he or she*.
4. **Diction calibrée (Purdue OWL)** : varier la longueur des phrases, supprimer les adverbes vides (*very*, *really*, *actually*, *basically*, *literally*), garder les termes techniques exacts.

### Table GOV.UK Plain English & anti-tic IA
| Bannir | Préférer (Plain English) |
| :--- | :--- |
| utilise / utilize | use |
| purchase | buy |
| commence | start, begin |
| facilitate | help, enable |
| leverage | use |
| endeavour / endeavor | try |
| methodology | method |
| in order to | to |
| prior to | before |
| subsequently | then, later |
| with regard to / in terms of | about, for |
| delve / seamless / tapestry / pivotal / elevate / unlock / robust | concrete verb or measured number |
| not just X, but Y | state X and Y plainly |

---

## 4. Contrôle automatique exécutable

Vérifier tout fichier Markdown, texte ou copie d'interface avant commit :

```bash
bun tools/humanize-check.ts <fichier-ou-dossier> [--lang fr|en|auto] [--fix] [--json]
```

Contrôles vérifiés en machine :
- UTF-8 strict (RFC 3629) : absence de `U+FFFD`, de mojibake (`Ã©`, `â€™`, etc.) et de formes non-NFC.
- Typographie française (Imprimerie nationale) : ponctuation double, guillemets `« … »`, capitales accentuées.
- Calques et tics IA FR (*Dire, Ne pas dire*, OQLF) et EN (GOV.UK Plain English, blader/humanizer).
