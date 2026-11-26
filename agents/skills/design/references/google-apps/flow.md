# Google Flow (flow.google.com) - measured map

Observed 2026-11-21 in a signed-in Chrome tab (read-only). Viewport 1994x1068 CSS px, devicePixelRatio 1.25, root font-size 24px (Flow scales its whole UI from a 24px root; divide by 24 for rem). Boxes are `[x, y, w, h]` from getBoundingClientRect. Icons are Material/Google Symbols ligatures rendered as text (font `"Google Symbols"`, 36px, FILL 0, wght 300, color rgb(227,227,227)).

## 1. Sitemap (observed)

```
/                                         home: project grid, sort, banner, Flow TV / Flow Music / Discord / Instagram / X links
/project/<uuid>                           project workspace (grid + sidebar + prompt box)
  sidebar filters (client state, URL unchanged): All media | Images | Videos | Characters | Scenes | Uploads | Library (collections list)
/project/<uuid>/character/<uuid>          character editor (portrait + body + voice + personality)
/project/<uuid>/tools                     tools hub: tabs Explore tools | My Tools | Community | Templates; "Create New"
/project/<uuid>/create-tool               tool builder: prompt-to-tool, presets Style morph / Time stretcher / Image filter
/project/<uuid>/trash                     trash: "0 items in trash", Restore all, Delete all
external: labs.google/flow/tv (Flow TV), flowmusic.app (Flow Music), support.google.com/flow/answer/<id> (help)
```
Page title pattern: `Google Flow - <project name>`; hub pages: `Google Flow - AI Creative Studio for Video, Images & Custom Tools: <Page>`.
Not found as URL routes: scenes, uploads, library (these are sidebar filters inside `/project/<uuid>`). Settings and agent are popovers/panels, not routes. Help center: Flow Agent 17093911, create videos 16353334, scenes 16935718, images 16729550, avatar 17102997, tools 17104535, assets/collections 16935308, models 16352836, shortcuts 17069754, credits 16526234 (all under support.google.com/flow/answer/).

## 2. Features and where they live

- Home (`/`): "Last modified" sort button, project cards `a[Open project]` 625x351 with Edit title / Delete icons, "+ New project", dismissible banner "Introducing Gemini Omni 1.2 Flash" with "Try it now!". Header: Flow Music, Flow TV, Discord, Instagram, X, Product help, More options, account chip with plan badge "ULTRA".
- Project top bar: Home, editable title input, project More options, Search (natural language per help), Filter/sort, Add media menu (Upload, New collection, Create character, New scene), Product help, Settings, More options, account.
- Add media menu items: `upload Upload`, `folder New collection`, `account_circle Create character`, `play_movies New scene`.
- Project settings popover (`settings_2`): View mode radios Grid / Batch; Grid size S/M/L; switches Sound on hover, Return silent videos, Show tile details, Clear prompt on submit.
- Prompt box (bottom, centred): contenteditable textbox "What do you want to create?", `add` (Add ingredients), Settings trigger "Video · 720p · 8s | crop_16_9 | x2", Flow Agent (`spark_off`), Start generation (`arrow_forward`).
- Settings trigger popover: radios Image / Video; Frames / Ingredients; 16:9 / 9:16; model dropdown; resolution 360p (info icon) / 720p; Length "8 Sec"; outputs x1 x2 x3 x4; footer "Generating will use 48 credits" (x2, 720p, 8s, Omni 1.2 Flash).
- Video models in dropdown: Omni 1.2 Flash, Omni 1.1 Flash (Leaving Dec 5), Veo 3.1 - Lite, Veo 3.1 - Fast (Leaving Dec 5), Veo 3.1 - Quality (Leaving Dec 5). Help page adds: Omni 1.2 Flash 3-10s free / 3-15s paid; Veo 3.1 Lite/Fast/Quality 4,6,8s; Omni 1.1 4-10s; Extend and Upscale need subscription.
- Image models (character editor dropdown "Select model family"): Nano Banana Pro, Nano Banana 2 Lite, Nano Banana 2.1 (current).
- Ingredients picker (dialog from prompt-box `add`): left tabs All, Images, Videos, Voices, Characters, Uploads; search "Search assets"; virtual listbox "Asset list" of options (name + type); `Upload media`. In the character editor the tabs are All, Images, Characters, Uploads (no Videos or Voices).
- Characters: sidebar filter shows tiles "New character" (250x250 `add`) and "Create my avatar" (`person`), then existing characters (tile with `accessibility_new` badge). Help: avatar made via phone QR scan, referenced with `@me` in the prompt, not offered in EEA/UK/CH.
- Character editor: Portrait and Body image tabs, voice picker (30 presets, e.g. "Achernar - Female, soft, high pitch"), personality textarea "Describe how your character acts...", prompt-box editing "What do you want to change?" with Nano Banana model, history panel, Done.
- Scenes: empty state text "Start creating or drop media" (drag-and-drop target); built via New scene. Help: scene builder edits and joins clips.
- Collections: tiles with menu Favorite / Download collection / Rename / Move all contents to trash; nest by drag; sidebar Library lists collections ("Untitled collection"); sidebar `add` creates one (Create collection button 51x51 at [285,617]).
- Tool creation: "Creating tools does not currently cost credits."; placeholder prompt "Build a retro pixel effect app with a large upload drop zone and a settings sidebar."
- Flow Agent panel: greeting "Hey <name>, what do you want to create?", "Use side panel" (`right_panel_open`), "Describe your goal", `settings_2`, send.
- Shortcuts (help): `@` opens + menu in promptbox, Ctrl+U upload, Ctrl+G group into collection, Ctrl+D download, Shift+I/V/U filter images/videos/uploads, Shift+G toggle view, `=` `-` `0` grid size, `/` or Ctrl+F search, Space lightbox, Enter open edit view, Del delete.
- Credits (help): 50/day free, subscribers get monthly pools, refunds within an hour on failure. Footer string on every page: "Google Flow can make mistakes, so double check it".

## 3. Click zones

### Project page `/project/<uuid>` (1994x1068)
| role / tag | accessible name | icon text | box |
|---|---|---|---|
| button | Home | home | 30,27,60,60 |
| input text | Editable text (title) | - | 102,38,298,38 |
| button | More options for the project | more_vert | 400,27,60,60 |
| button | Search | search | 633,32,51,51 |
| input text | Search | - | 693,38,574,38 |
| button | Filtering and sorting options | filter_list | 1285,27,63,60 |
| button | Add media menu | add | 1483,27,60,60 |
| button | Product help | help | 1552,27,60,60 |
| button | Settings | settings_2 | 1621,27,60,60 |
| button | More options | more_vert | 1690,27,60,60 |
| div button | Account details | ULTRA | 1768,21,177,72 |
| a button | Google Account | avatar img | 1883,37,40,40 |
| sidebar button | All media | dashboard | 24,114,324,72 |
| sidebar button | Images | image | 24,193,324,72 |
| sidebar button | Videos | videocam | 24,272,324,72 |
| sidebar button | Characters | accessibility_new | 24,352,324,72 |
| sidebar button | Scenes | movie | 24,431,324,72 |
| sidebar button | Uploads | drive_folder_upload | 24,510,324,72 |
| sidebar a | Library (href = project) | folder | 24,607,324,72 |
| button | Create collection | add | 285,617,51,51 |
| sidebar a | Tools (/tools) | apps_spark_2 | 24,704,324,72 |
| sidebar a | Create tool (/create-tool) | add | 24,783,324,72 |
| sidebar a | Trash (/trash) | delete | 24,867,324,72 |
| sidebar button | Collapse | left_panel_close | 24,946,324,72 |
| tile button x30 | Favorite / More options (42x42 each, top-right of tile) | - | e.g. 528,132 / 573,132 |
| tile caption button | file name (27px tall, bottom) | - | e.g. 390,330,225,27 |
| tiles | img alt "Tile displaying a user's image" | - | row 1 y=114 h=261; widths 261 (1:1) / 464 / 568 (landscape) |
| textbox | What do you want to create? | - | 569,964,520,30 |
| button | Add ingredients to the prompt box | add | 503,955,48,48 |
| button | Settings trigger | crop_16_9 (+ text) | 1113,955,222,48 |
| button | Flow Agent | spark_off | 1341,956,72,45 |
| button | Start generation (never click) | arrow_forward | 1419,955,48,48 |
Sidebar width 370px; grid starts x=372; gap between tiles about 24px; grid is a cdk virtual scroller (scrollHeight 4416, client 1056). Layout: 3-column shell (sidebar 24..348, content, prompt box floating bottom centre).

### Character editor `/project/<uuid>/character/<uuid>`
| role / tag | accessible name | icon text | box |
|---|---|---|---|
| button | Go back | arrow_back | 30,27,60,60 |
| input text | Editable text ("Untitled character") | - | 102,38,322,38 |
| button | Favorite | favorite | 1558,32,51,51 |
| button | Move to trash | delete | 1621,32,51,51 |
| button | Hide history | history | 1684,32,169,51 |
| button | Done | - | 1864,32,81,51 |
| input text | Character name | - | 72,246,465,60 |
| button | Edit name | edit | 549,251,51,51 |
| button | Select a voice | voice_selection | 72,342,528,84 |
| textarea | Character personality | - | 72,498,528,288 |
| img | Generated character image | - | 672,243,870,490 |
| button | Download image | download | 1428,261,42,42 |
| button | Delete image | delete | 1482,261,42,42 |
| tab button | Portrait | - | 963,790,148,60 |
| tab button | Body | - | 1123,790,128,60 |
| img | history thumbnail | - | 1581,757,248,140 |
| button | Save to projects | - | 1724,775,42,42 |
| button | Download | - | 1769,775,42,42 |
| textbox | What do you want to change? | - | 703,911,805,30 |
| button | Add ingredients to the prompt box | add | 691,971,48,48 |
| button (disabled) | Format | personal_recommendations | 751,971,125,48 |
| button | Select model family | arrow_drop_down | 1240,971,226,48 |
| button | Start generation (never click) | arrow_forward | 1478,971,48,48 |
Voice dialog (412,99,1170x870): Close 1507,123,51x51; search input "Search assets" 884,260; list 543,300,288x568 of 72px option rows (2160px scroll = 30 voices); right pane "Play preview" 811,254,741x204; "Add to character" 811,888,741x51. Ingredients picker dialog (project): 400,59,1170x870, tabs 418,143..428 each 180x54 spaced 57px; "Upload media" 418,860,180x51; search 666,88,685x32; list option rows 348x72 at x=607.
Home: logo 36,44,139x30; Flow Music 898,27; Flow TV 1159,27; Product help 1594,27; Sort 1760,870,198x48; project card 625x351 at 36,936; "+ New project" last button.

## 4. Tokens (computed)

- Fonts: `"Google Sans Text", "Google Sans", sans-serif`; icons `"Google Symbols"`.
- Page: html background rgb(0,0,0); text rgb(255,255,255) (icons rgb(227,227,227)); root 24px / line-height 36px.
- Sizes seen: 16.5px/500 (chips, settings trigger), 18px/500 (Done, history, voice), 21px/400 (prompt text, personality, menu items), 21.3px (sidebar, Portrait/Body), 24px (inputs, search), 30px (send icon), 36px (nav icons), 48px (character name input).
- Surface alpha ramp (base rgb(218,220,224)): 0.05 idle chip, 0.10 search bar and inactive tab, 0.25 selected sidebar item, 0.90 selected tab fill (text black); popovers rgba(22,23,24,0.9), cards/buttons rgba(22,23,24,0.5).
- Text alpha: 0.5 disabled/idle send, 0.75 secondary chip text, 0.9 tab text.
- Radii: tile and sidebar item 16px, search bar 16px, prompt settings trigger 15px, popover 18px, menu 24px, voice button 20px, Done/history/tab 12px, send button 999px (pill), agent 22.5px, favourite/more 10px, title input 4px.
- Padding: sidebar item 0 16 0 0 (icon gutter), settings trigger 0 18, tabs 6 18 6 6, popover 12, menu 0 12, persona textarea 24, account chip 12.
- Shadow: popover and menu `rgba(0,0,0,0.4) 0 16px 32px -8px`; no border anywhere.
- Selected radio in settings popover: text rgb(32,33,36) on light pill (selected state fill inferred from text colour; idle white 18px).

## 5. Upload mechanics (observed)

- No persistent `<input type=file>`; Flow creates one on click and removes it. With `HTMLInputElement.click` hooked (no native chooser opened, nothing uploaded):
  - Project Add media > Upload: `accept=".png,.jpg,.jpeg,.webp,.gif,.heif,.heic,.mp4,.m4v,.mov,.3gp,.avi"`, `multiple=true`, no directory.
  - Ingredients picker > Upload media (project prompt box): same list, `multiple=true`.
  - Character editor picker > Upload media: images only `.png,.jpg,.jpeg,.webp,.gif,.heif,.heic`, `multiple=true`.
- "Rights to use this image" consent dialog: not observed, it only appears after a file is chosen and I did not upload; no dialog was in the DOM after clicking Upload, and the string is not in the 6 initial script bundles (likely lazy chunk). A third-party guide reports a usage-rights confirmation after selecting a file; treat as unverified.
- Drop target: Scenes empty state says "Start creating or drop media".
- Help: characters take 1 or 2 images (portrait, body) and need at least one; Ctrl+U uploads in grid.

## Summary
1. Flow is a 3-region shell: 370px left sidebar of media filters, virtual-scrolled tile grid, floating bottom-centre prompt box.
2. Only home, project, character, tools, create-tool and trash are routes; scenes, uploads, library are sidebar filters; settings and agent are popovers.
3. Prompt box = textbox + ingredients (+) + settings chip "Video · 720p · 8s · x2" + Flow Agent + pill send.
4. Settings popover: Image/Video, Frames/Ingredients, 16:9/9:16, model, 360p/720p, length, x1-x4, live credit cost (48).
5. Models: Omni 1.2 Flash (default), Omni 1.1, Veo 3.1 Lite/Fast/Quality; images Nano Banana Pro, 2 Lite, 2.1.
6. Character editor: name, voice dialog (30 presets), personality, Portrait/Body tabs, history, image-edit prompt with Nano Banana.
7. Tokens: black canvas, white text, Google Sans Text, rgba(218,220,224,a) overlays, radii 10-24px and 999px pill, dark glass popovers.
8. Icons are ligature text in Google Symbols, which is how accessible names pair with glyphs.
9. Uploads accept images plus mp4/m4v/mov/3gp/avi, multiple; character picker is images only; consent dialog not observed.
10. Nothing was generated, uploaded or changed; own tab closed.

Files: C:\src\fw\plugins\aphrody\skills\design\references\google-apps\flow.md
