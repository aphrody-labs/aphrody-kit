# Gemini web app: measured map (signed-out)

Source: `gemini.google.com` and `gemini.google` driven with `agent-browser` (session `gemini-map`, Chrome 158 headless, viewport 1440x900, dpr 1, 2026-11-21). Dark theme was the default ("System" checked in Theme). Boxes are `getBoundingClientRect` in CSS px `x,y,w,h`. Everything below was observed; "not observed" means it was not reached. Screenshots: `shots/gemini-*.png`. Cookie dialog (Google consent, `Tout refuser` chosen) appears first on `/app` (shot 00); `?hl=en` forces English.

## 1. Sitemap

```
gemini.google.com  (robots.txt: Allow /app/download; Disallow /app/, /chat/)
├─ /                       landing, serves the app (zero state)
├─ /app                    app shell, empty state (shot 01)
│  ├─ /app/download        in-app "Get App" view: Windows, iOS, Android (shot 09)
│  ├─ /app/download/mobile mobile store redirect (linked from marketing "Try Gemini")
│  └─ /app/<16 hex>        a chat; signed-out it works in-session, reload returns to /app
├─ /images                 "Create images" template gallery (shot 10)
│  └─ /images/prompt/<id>  42 template ids in sitemap (neon, pastel, bloom, mug, dappled, ...) -> /app?target=images&nav_id=<id>
├─ /gems/create            "New Gem" editor, renders signed-out (shot 24); Save not tried
├─ /download               -> /app/download
├─ /faq                    -> support.google.com/gemini
├─ /updates                -> gemini.google/us/release-notes/
├─ /writing, /ai-resume-builder, /ai-travel-planner -> /app?campaign=<writing|career_resumes|travel>
├─ /campaign/<slug>        daily-habits, happydiwali, kbcquiz (-> /?prompt_id=..&prompt_action=autosubmit)
├─ /chat                   -> /app
├─ /videos, /canvas, /gems/view, /mystuff -> /app (listed in sitemap or probed; no own page)
└─ /notebooks, /history, /scheduled-actions -> 404
sitemap.xml: 943 locs, hreflang variants via ?hl= (ar, bg, bn, cs, da, de, el, en-*, es-*, fr-CA, ... zh-TW)

gemini.google  (marketing, sitemap index -> sitemap_1..3.xml, 52 route templates; locale prefix /<cc>/ e.g. /us/, ?hl=)
├─ /about/                 hero "Look what you can do", Try Gemini (shot 21)
├─ /overview/              explainer, side TOC: Introduction, What Gemini is, How Gemini works, Limitations, What's next (shot 20)
│  └─ /overview/{gemini-live, image-generation, video-generation, music-generation, deep-research,
│                personal-intelligence, daily-brief, canvas, gemini-in-chrome, productivity,
│                storybook, apps, long-context}/
├─ /students/  /business/  /subscriptions/  /desktop/  /assistant/  /explore/  /import-memory/
├─ /gemini-drops/  /latest-news/  /release-notes/  /our-approach/  /policy-guidelines/
└─ /discover/{ai-career-coach, ai-trip-planner}/
Header nav: For Students | For Business | Features v (10 feature links) | Subscriptions | What's New v (Gemini for desktop, Gemini Drops, Latest News) | social (Instagram, TikTok, Discord, X) | Try Gemini
Footer: Features (15), Overview/Our Approach/Policy Guidelines/Drops/News/Subscriptions/Release Notes/desktop/YouTube, X/Instagram/GitHub/Discord, google.com, Privacy, Gemini Apps Privacy Hub, Terms
Related: support.google.com/gemini (Help Center), design.google/library/{gemini-ai-visual-design, the-next-interface-gemini, ai-sparkle-icon-research-pozos-schmidt}
```

Sidebar external targets (open a new tab, with `utm_*`): About Gemini -> `gemini.google/about/`, For Business -> `gemini.google/business/`, Subscriptions -> `gemini.google/subscriptions/`, Settings > View subscriptions -> `one.google.com/ai`.

## 2. Features

| Feature | Where | Signed-out |
|---|---|---|
| Chat with Gemini (text prompt, streamed answer) | composer, `/app` | Yes (shot 12) |
| Response actions: Redo, Copy, Show more options; user message: Copy prompt, Edit | under each message | Yes (visible); behavior not exercised |
| Chat history | sidebar | No: note "Sign in to save activity" |
| Model/mode picker: Auto (Adapts to your needs), Everyday help (4 Hydrogen), Deeper analysis (4 Neon, badge New), Code & complex work (4 Carbon) | composer right | Only Auto selectable; others locked (lock icon), row "Sign in / Get more access" |
| Upload files, Add from Drive, More uploads (submenu) | composer `+` > Upload & tools | Listed but greyed; panel footer "Sign in to try tools: Add files, create & more" |
| Tools: Create image, Create video, Canvas, Deep research | same menu (`menuitemcheckbox`) | Greyed; sign-in required |
| `@` mentions | type `@` in composer | Panel says "Avatar, Skills and Connectors are not available." |
| Dictation (mic), shortcut Ctrl+Shift+D (label `Dictate (^⇧D)`) | composer right | Button present; recording not tried |
| Images gallery + "Create images ... with Nano Banana" | `/images`, sidebar Images | Gallery visible; prompting needs sign-in per page copy |
| Gems editor (Name, Description, Instructions, Default tool, Knowledge, Preview); banner "Gems will become skills later this year" | `/gems/create` | Editor renders; save/use not tried |
| Get App (Windows download, iOS and Android QR) | sidebar bottom, top bar, `/app/download` | Yes |
| Theme System/Light/Dark | sidebar Settings | Yes (local) |
| Media watermark On/Off | Settings > Media watermark | Visible, "Off" checked |
| Send feedback (right-docked iframe 412px wide, screenshot capture) | Settings | Yes (shot 07) |
| Help Center / Privacy | Settings > Help | Yes |
| Location (from IP) + Update location | sidebar footer | Yes |
| Sidebar collapse to 52px rail | `Close sidebar` / `Open sidebar` | Yes (shot 14) |
| Gemini Live, Video, Music, Deep Research, Personal Intelligence, Daily Brief, Storybook, Gemini in Chrome | marketing `/overview/*` | Marketing only; in-app entry not seen signed-out |
| New chat | sidebar link, `Ctrl+Shift+O` (verified: returns to `/app`, clears chat) | Yes |
| Help Center topics (read from support.google.com/gemini, not observed in app): Connected Apps, notebooks, schedules, skills, memory/personalization, Gemini app for Mac/Windows | Help | Not observed |

Signed-out nudges: sidebar note, banner above composer in chat ("Sign in to connect to Google apps, create images, and more" + Sign in), mode row, tools footer row. Help center states some features work without sign-in and history needs a Google Account.

## 3. Click zones (1440x900, dark, English)

Layout: sidebar `0,0,288,900` (bg `#1f1f1f`); content `288,70,1152,830` (bg `#0f0f0f`); top bar overlays at y 12-50.

Top bar (empty state)
| Element | Role / name | Icon | Box |
|---|---|---|---|
| Logo link | link "New chat" -> `/` | sparkle img 24x24 + "Gemini" | 14,12,95,32 |
| Get App | button | `download` | 1247,14,105,36 |
| Sign in | button | none | 1359,14,69,36 |
Chat view hides Get App; only Sign in remains.

Sidebar (open)
| Element | Role / name | Icon | Box |
|---|---|---|---|
| Collapse | button "Close sidebar" (expanded) | `side_nav` | 244,8,36,36 |
| New chat | link `/app` (dim until a chat exists) | `gemini_chat` | 8,60,272,32 |
| Images | link `/images` | `image_create` | 8,92,272,32 |
| Sign-in note | link "Sign in" in "Sign in to save activity" | info | 10,136,270,36 |
| About Gemini | button, opens `/about` tab | `spark_outline` | 8,617,272,32 |
| For Business | button, opens `/business` tab | `work` | 8,653,272,32 |
| Subscriptions | button, opens `/subscriptions` tab | `sell` | 8,689,272,32 |
| Settings | button, opens menu above it | `settings` | 8,725,272,32 |
| Location | span button "Montpellier, France" (+ "From your IP address") | none | 48,761,126,20 |
| Update location | button | `autorenew` | 250,768,24,24 |
| Sign in | button, filled | none | 16,808,258,36 |
| Get App | button, tonal | `download` | 16,852,258,36 |
Collapsed rail (52px wide): Open sidebar `side_nav_expand` 8,10,36,36; New chat 10,60,32,32; Images 10,92,32,32; About 10,700; Business 10,736; Subscriptions 10,772; Settings 10,808 (32x32 each); Sign in `account_circle` 14,848,32,32.

Empty state and composer
| Element | Role / name | Icon | Box |
|---|---|---|---|
| Greeting | h1 "Hi, I'm Gemini. Where should we start?" | none | 555,334,619,44 |
| Composer container | `input-area-v2` | none | 534,418,660,64 |
| Upload & tools | button (expanded) | `plus` (becomes X when open) | 550,434,32,32 |
| Prompt | textbox "Enter a prompt for Gemini"; placeholder "Ask Gemini", on focus "Type @ for connectors, skills and more" | none | 590,438,443,24 |
| Mode picker | button "Open mode picker, currently Auto" | `keyboard_arrow_down` | 1041,430,93,40 |
| Dictate | button "Dictate (^⇧D)" | `mic` | 1146,434,32,32 |
| Send | button "Send message", appears once text exists, replaces mic slot; mic shifts to x 1104 | `arrow_upward` | 1146,434,32,32 |
| Disclaimer | links Google Terms 487,867,84,17; Privacy Policy 623,867,82,17; Your privacy & Gemini 1113,867,132,17 | none | row y 867 |
Multi-line (Shift+Enter): composer grows to 534,417,660,126, textbox on top row 558,433,612,48, toolbar row below: `+` 552,496; mode 999,491,93,40; mic 1104,495; send 1146,495 (32x32).

Menus (all panels open adjacent to trigger, shots 02-06)
| Menu | Items (role, name, icon, box) |
|---|---|
| Upload & tools, pane 550,474,246,345 | menuitem Upload files `attach_file` 558,482,233,36; Add from Drive `drive` 558,518; More uploads `more_horiz` 558,554 (submenu chevron); divider; menuitemcheckbox Create image `image_create` 558,607; Create video `movie` 558,643; Canvas `canvas` 558,679; Deep research `deep_research` 558,715; Sign in to try tools `person` 558,751,233,52 |
| Mode picker, `gem-menu` 915,474,219,271 | menuitemradio Auto 923,482,203,51 (checked, outlined); Everyday help 923,533; Deeper analysis 923,584; Code & complex work 923,635 (disabled); menuitem Sign in / Get more access `person` 923,686,203,51 |
| Settings, pane 8,430,240,295 | group labels Account, Preferences, Data & privacy; menuitem View subscriptions `person` 16,471,224,36; Theme `routine` 16,540 (submenu System/Light/Dark, pane 240,499,240,124); Media watermark `photo` 16,576 (submenu On/Off); Send feedback `chat_info` 16,645; Help `help` 16,681 (submenu Help Center `help`, Privacy `privacy_tip`, pane 240,640,240,88) |
| `@` panel | pane 534,482,660,33, text only when signed out |

Chat view (after one prompt, shot 12)
| Element | Role / name | Icon | Box |
|---|---|---|---|
| User bubble | text "Hello", right aligned | none | 1122,141,94,64 |
| Copy prompt / Edit (on user message) | buttons | `copy`, `edit` | 1132,209,36,36 / 1168,209,36,36 |
| Redo / Copy / Show more options | buttons under reply | `refresh`, `copy`, `more_horiz` | 510,289 / 542,289 / 574,289 (32x32) |
| Scroll to bottom | button | `arrow_downward` | 848,628,32,32 (y 391 on `/images`) |
| Sign-in banner | `gem-banner-container` | none | 534,674,660,88; button Sign in 1097,694,77,48 |
| Composer (docked) | same controls | | 534,786,660,64; plus 550,802; mode 1047,798; send 1146,802 |

`/images` (shot 10): hero icon + h2 "Create images", composer 544,449,628,64, six chips (all `div role=button`, 117x156, y 553): Neon 489, Pastel 612, Bloom 735, Mug 858, Dappled 981, "See more images" 1104.
`/app/download` (shot 09): Download for Windows link 424,313,188,48 (`gemini.google/download/windows/`); iOS 424,595,156,188 (apps.apple.com id6477489729); Android 620,595,156,188 (Play `com.google.android.apps.bard`).
`/gems/create` (shot 24): back `arrow_back_ios_new` 298,223,40,40; Save 1312,227,80,40; name input 398,345,437,24; instructions textbox 384,557,501,44; undo/redo/Power up 40x40 at x 396/436/484, y 621; Default tool select 725,703,158,32; Knowledge add `add_2` 837,815,42,42; coach marks with "Got it".
Mobile 375x812 (shot 18): hamburger "Main menu" `menu` 8,8,48,48; mode picker moves to top bar 56,10,135,44 ("Gemini Auto"); Sign in 294,14,69,36; sparkle above h1; composer pill `+` 36,681,40,40, textbox 84,689,195,24, mic 299,681,40,40. Breakpoint value not measured (matchMedia 599/959/1239 all false at 1440).

Keyboard (verified in session): `Enter` send; `Shift+Enter` newline; `Ctrl+Shift+O` new chat; `Escape` closes menu; `Ctrl+Shift+D` dictate (from aria-label, not triggered); `Ctrl+/` did nothing signed-out (shot not kept). No `aria-keyshortcuts` attributes in DOM. No official shortcut list found; third-party lists were not trusted.

## 4. Tokens (computed, dark unless noted)

Platform: Angular + Material (`mat-*`), 919 CSS variables on `body` (692 `--gem-sys-*`, 208 `--bard-color-*`, 47 `--lumi-sys-*`, `--mat-*`). Body classes include `dark-theme lm-component-theme zero-state-theme`; `light-theme` swaps the whole set. Body flags `lr26`, "luminous" (`lm`/`lumi`) variant.

Fonts: `Google Sans Flex` (variable: wght, wdth, opsz, ROND, slnt) for nearly all UI; `Google Sans Text`/`Google Sans`/Roboto as fallbacks; icons `Luminous Symbols` (class `lumi-symbols`, `FILL 0, GRAD 0, ROND 100, opsz 20, wght 320`, 20px) ; `Google Symbols` 16/18/20/24px tokens. Raw `body` is Times New Roman; every component sets its own family. Webfonts were still "unloaded" in the headless session; computed values come from CSS.

| Role (`--gem-sys-typography-type-scale--*`) | size/line | wght / wdth / opsz | Observed on |
|---|---|---|---|
| display-m | 36/44 | 320 / 100 / 36 (ROND 100) | greeting h1 |
| display-l, display-s | 42/48, 32/38 | 280, 360 | not seen |
| headline-l, -m, -s | 28/36, 24/28, 20/24 | 350, 380, 470 | markdown h1-h3 |
| title-l | 20/24 (17px computed in side logo "Gemini", w470 wdth94) | 470 / 94 | logo wordmark |
| body-l | 17/24 | 400 / 92 / 17 | composer input, chat text |
| body-m | 15/20 | 400 / 92 | banner text |
| body-s | 13/17 | 400 / 92 | sidebar labels, menu text, disclaimer |
| label-m / label-s | 15/20, 13/20 | 370 / 92 | |
| buttons (Sign in, Get App, mode) | 14/20 | 500 | top bar, sidebar |

Colors (dark): surface `#131314` / page `#0f0f0f` (`--lumi-sys-color--surface`), sidebar `#1f1f1f`, composer/menu/banner `#1e1f20`/`#1f1f1f`, user bubble and tonal buttons `#171717`, on-surface `#e3e3e3` (UI text `#e6e6e6`), on-surface-variant `#c4c7c5`, muted label `rgba(255,255,255,0.55)`, outline `#8e918f`, outline-variant `#444746`, primary `#a8c7fa`, primary-container `#1f3760`, secondary `#7fcfff`, tertiary `#6dd58c`, error `#f2b8b5`, primary button fill (Sign in) `#1f3b9b` (`--lumi-sys-color-acc-color--accent`), glow `rgb(31,59,155)`. Brand: blue `#3186ff`, green `#0ebc5f`, red `#ff4641`, yellow `#fc0`; wordmark gradient strip colors `#336ef3 #9254ea #f63bb3 #ed3733 #ff6b2b #fec700 #57c200 #00af57 #009aaa`.
Light: page `#faf9f9`, surface `#fff`, composer/sidebar `#fff`, surface-container `#f0f4f9`, on-surface `#1f1f1f` (`#000` lumi), primary `#0b57d0`, primary-container `#d3e3fd`, outline `#747775`, outline-variant `#c4c7c5`, Sign in fill `#9dd2ff` (shot 17).

Radii: composer 32px; banner and sidebar sections 28px; user bubble 40px; menu `gem-menu` 20px; menu item 12px; buttons and icon buttons `9999px` (pills); sidebar items 9999px; token ladder `none 0, xs 4, s 8, m 12, l 16, l-inc 20, l-max 24, xl 28, xl-inc 32, xl-max 40, xxl 48, xxl-inc 56, full 9999`.
Spacing tokens: xs 4, s 8, m 12, l 16, xl 20, xxl 24, xxxl 28. Measured paddings: composer inner 12px, textbox row 8px 0, banner 20px, user bubble 20px 28px, menu 8px, sidebar item `0 8px 0 6px` (32px tall), top-bar buttons `0 12px` (36px tall), mode button `0 16px` (40px tall), icon buttons 32x32 (36 for collapse). Layout: composer 660px wide centered in the content area (center x 864); greeting-to-composer gap 40px; chat column 516-1224 (708px).
Elevation: composer `0 2px 8px -2px rgba(0,0,0,0.16)`; lumi elevation `0 0 20px rgba(0,0,0,0.28/0.4)`; menu container tokens `0 3px 1px -2px rgba(0,0,0,.2), 0 2px 2px rgba(0,0,0,.14), ...`; sidenav shadow none, divider transparent.
State layers: hover 0.08, focus 0.08, pressed 0.12, dragged 0.16, disabled layer 0.12, disabled text 0.38 (lumi hover `rgba(230,230,230,0.08)`).
Motion tokens: durations short 50/100/150/200, medium 250/300/350/400, long 450/500/550/600, extra-long 700-1000 ms; easings emphasized/standard `cubic-bezier(0.2,0,0,1)`, emphasized-accelerate `(0.3,0,0.8,0.15)`, emphasized-decelerate `(0.05,0.7,0.1,1)`, standard-accelerate `(0.3,0,1,1)`, standard-decelerate `(0,0,0,1)`, legacy `(0.4,0,0.2,1)`. Used: top-bar and sidebar buttons `box-shadow 0.28s cubic-bezier(0.4,0,0.2,1)`; sidenav `background-color 0.3s cubic-bezier(0.2,0,0,1)`; zero-state glow `1s cubic-bezier(0.2,0,0,1)` animation `lm-glow-grow`. Menu open/close animation values not captured (panels were mid-fade in shots 02, 03).
Background: `lm-glow::before` radial gradient `42% 100% at 66% 81%` of `rgb(31,59,155)` over `#0f0f0f` (blue pool under the composer, shots 01, 17 light variant `#9dd2ff`).
Marketing (`gemini.google`, light header on `/overview`, black hero on `/about`): body `Google Sans` 16/24; h1 hero `Google Sans Flex` 108/108 w500 ls -3.24px; h2 48/52.8 w500 ls -1.92px; lede 20/28 `#666`; Try Gemini pill `#1a73e8` radius 48px pad 12px 20px (hero 122x44), header Try Gemini 1249,12,156,48 radius 60px, nav links 20px ls 0.2px; header height 72; transitions 0.3s.
Design principles (design.google): circle as core shape; gradients lead attention (sharp leading edge, diffuse tail; radial for voice); "Living Layouts", "Immersive View", particle clusters replace spinners; sparkle icon alone reads as AI, mic plus sparkle reads better than mic alone (2,000 participants, 8 countries).

## 5. Screenshots (`shots/`)
00 consent, 01 empty state, 02 upload and tools menu, 03 mode picker, 04 settings menu, 05 theme submenu, 06 help submenu, 07 send feedback panel, 09 get app, 10 images, 11 composer typed, 12 chat response, 14 sidebar collapsed, 16 multiline composer, 17 light theme, 18 mobile 375, 19 @ panel, 20 overview, 21 about, 22 faq redirect (help center), 24 gems create.
