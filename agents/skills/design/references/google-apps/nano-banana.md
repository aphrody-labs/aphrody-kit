# Nano Banana / Gemini Image (observed 2026-11-21, public pages only, signed out)

Method: agent-browser session `banana-map`, viewport 1440x900. On gemini.google.com the Google consent dialog was answered with "Tout refuser" (reject all); no sign-in anywhere. Boxes `x,y,w,h` CSS px, scrollY=0 unless noted. gemini.google.com and gemini.google served FR copy to this browser (translated here, marked FR).

## 1. Sitemap
```
deepmind.google/models/gemini-image/              model family page (#overview #model-family #try-nano-banana)
  /prompt-guide/                                  prompt guide (#prompt-construction, editing with prompts, general prompting)
  -> gemini.google.com/app                        Gemini app shell (signed-out: composer, tools disabled)
       /images                                    "Create images" landing (Nano Banana), style tiles
  -> gemini.google/overview/image-generation/     marketing page "Nano Banana 2.1 est arrive" (FR)
  -> docs.google.com/images/create                Google Pics (sign-in redirect to accounts.google.com, not followed)
  -> aistudio.google.com/prompts/new_chat?model=gemini-3.1-flash-image-preview | gemini-3.1-flash-lite-image | gemini-3-pro-image-preview   (sign-in redirect)
  -> ai.google.dev/gemini-api/docs/image-generation/   Gemini API docs
  -> console.cloud.google.com/agent-platform/overview  Gemini Enterprise Agent Platform
  -> flow.google.com/about                        Flow lists Nano Banana as a model (app is sign-in only, redirects to /about)
```

## 2. Features as stated by Google
deepmind.google/models/gemini-image/:
- "Nano Banana: State-of-the-art image generation and editing models, built on Gemini." Hero carousel of 4 slides: Nano Banana (family), Nano Banana 2 Lite, Nano Banana 2, Nano Banana Pro.
- Family (model-family section) with API model ids from the Build links: Nano Banana Pro = Gemini 3 Pro Image (`gemini-3-pro-image-preview`), "studio-quality levels of precision and control"; Nano Banana 2 = Gemini 3.1 Flash Image (`gemini-3.1-flash-image-preview`), "pro-level image generation and editing, at Flash speed"; Nano Banana 2 Lite = Gemini 3.1 Flash-Lite Image (`gemini-3.1-flash-lite-image`), "fastest, most efficient ... lowest cost yet".
- Capabilities: multimodal understanding (upload images + text), conversational inputs (keep iterating in everyday language), real-world knowledge (reasoning-grounded images). "Natively multimodal."
- Try tiles: Gemini, Google Pics ("Create and refine images using Google's most advanced AI"), Google AI Studio, Gemini API, Gemini Enterprise Agent Platform.
- Model cards index (deepmind.google/models/model-cards/gemini-omni-1-2-flash/ sidebar) lists "Nano Banana 2.1".
Prompt guide (…/gemini-image/prompt-guide/): construct prompts from style, subject, setting, action, composition; edit iteratively (change character, composition, action, setting, style); quote exact text and name typography ("bold sans-serif", "neon cursive signage"); translate/localize with quoted target text; request aspect ratio (4:3, 1:1, 9:16) and "look for the in-product resolution dropdowns to upscale to 2K or 4K"; ask for multiple images ("three distinct variations"); name each character/object for consistency; ask for timelines/flowcharts for real-world knowledge.
Gemini marketing page (gemini.google/overview/image-generation/, FR):
- "Nano Banana 2.1 is here": free users get Nano Banana, paid Google AI plans get Nano Banana 2.1 ("most advanced image model: superior quality, reasoning, visual design"). Model compare card: "Nano Banana 2 ... Sans frais" vs "Avec un forfait Google AI"; features: character consistency, text rendering, combine photos, precise edits (lighting, camera angles, format), 2K resolution, world knowledge (infographics, diagrams); higher limits on paid plans.
- FAQ (expanded): select "Create images" in the tools menu then prompt or upload; Pro/Plus/Ultra get Nano Banana 2.1 and can regenerate with Nano Banana Pro via three-dots menu "Recreate with Pro" (FR: "Recréer avec Pro"). Prompt formula "Create/Generate an image of <subject> <action> <scene>", add composition, style, quality, ratio ("2:3"). Page also pitches AI avatar and student promo (Plus free one year, banner).
Flow (flow.google.com/about#pricing, FR): Nano Banana Pro and Nano Banana 2.1 included in the free tier (50 daily credits); Flow overview: "excellent subject consistency, text rendering, enhanced reasoning". 2K image upscaling in free tier, 4K on Ultra. Flow Image Editor tool: "transform objects, add text, resize with a multi-layer editor".
Gemini app signed-out (gemini.google.com/images): title "Create images" (FR "Créer des images"), subtitle "Sign in to try a model or describe an idea in the chat. Create with Nano Banana." Style tiles: Mug, Parachute, Yoga, Fresque (fresco), Pastel, plus a 2x2 "Voir plus d'images" tile.
Sign-in only (not observed): generation, "Create image" tool, Recreate with Pro, AI Studio model picker, Google Pics, Flow model picker, resolution dropdowns.

## 3. Click zones
### deepmind.google/models/gemini-image/
| role | name | box |
|---|---|---|
| link | Home wordmark | 72,8,144,48 |
| button | website selector | 220,24,24,16 |
| link | Models / Research / Science / About | 292,13,84,37 / 380,13 / 482,13 / 574,13 |
| link | Build with Gemini (outlined pill) / Try Gemini (sparkle) | 1074,15,156,34 / 1238,15,130,34 |
| link | Try in Gemini (primary) | 411,724,155,48 |
| link | Build with Nano Banana (glass) | 574,724,241,48 |
| link | View prompt guide (glass) | 824,724,205,48 |
| button | Previous / Next (4-slide hero) | 1276,828,42,36 / 1322,828,42,36 |
| nav | sticky jump bar (stuck at y~16): Overview 477,1256 (131x52); Model family 611 (158); Try Nano Banana 773 (190) | |
| link | per-model "Build with Nano Banana 2 Lite" 1437,256,242,34; "Build with Nano Banana 2" 2913,227,229,34; "Build with Nano Banana Pro" -1127,227,245,34 (carousel slides offset by 1312px) | |
| link | Learn how to prompt | in model-family section |
| link x5 | Try tiles (288x277): Gemini 72,4994; Google Pics 408,4994; AI Studio 744,4994; Gemini API 1080,4994; Enterprise Agent Platform 72,5331 | each tile has a 100x100 icon box, title 20px, desc, text link with chevron |
| input+button | newsletter email 72,6012,1296,44 / Sign up 1260,6017,106,34 | |
### gemini.google.com/images (signed out, FR)
Sidebar 0-288: logo 14,12; Nouvelle discussion 8,60,272,32; Images (selected, bg rgb(23,23,23), r 9999) 8,92,272,32; collapse 244,8,36,36. Center: banana icon 845,288; h1 "Créer des images" (28/36 w350); subtitle (17/24); composer pill 544,449,628,64: "+" Importation et outils 560,465,32,32 (menu: files, Drive, more imports, Créer une image, Créer une vidéo, Canvas, Deep Research; all inert signed out); mode picker "Auto" 1019,461,93,40 (Auto "adapts to you", 4 Hydrogen "everyday help", 4 Neon "deeper analysis, New", 4 Carbon "code and complex tasks", Se connecter "extended access"); mic 1124,465,32,32. Tiles (role=button, 117x156, r 40px, label bottom-left): Mug 489,553; Parachute 612; Yoga 735; Fresque 858; Pastel 981; Voir plus d'images 1104,553. Topbar: Se connecter 1314,14,114,36; Télécharger l'appli 1136,14,170,36.
### gemini.google/overview/image-generation/ (FR)
Logo 20,19,152,34; Ce que Gemini peut faire (submenu: Gemini Live, Génération d'images, de vidéos, de musique, Deep Research, Personnalisation, Canvas) 289,-1,297,74; Abonnements 586; Nouveautés 761 (Gemini sur ordinateur, Gemini Drops, Actualités); social icons 1058-1166,26; Essayer Gemini (blue pill) 1210,12,195,48; hero CTA "Essayer Nano Banana 2.1" 562,547,302,48; promo banner Close 1349,89,40,24; sections have dot tabs (role=tab "Show item n", 20x20); FAQ accordion rows 175,8694,1076,70 each (5 rows); cookie "J'ai compris" 1273,842,144,50.

## 4. Visual tokens (computed)
- deepmind.google (shared with Genie/Omni): font "Google Sans Flex"; bg #121317, text #f8f9fc, muted #b2bbc5; h1 "Nano Banana" 98px w500 ls -2.67px followed by banana emoji; two-tone section header 32/33.9 w500 white over `p.section-header__subtitle` muted; card title 20/29 w500, card text 17.5/25.4 #b2bbc5; buttons: primary #f8f9fc/#121317 r 9999 pad 12/24 17.5px w450; protected glass rgba(18,19,23,.18)+ring+blur 6px; text button 14.5/18 pad 8/12/8/16 + chevron; sticky jump bar `div.jumplinks` pill bg #18191d 494x62, active link white fill; hero media r ~36px with neighbors peeking (carousel); try tiles have a 100x100 icon box with a dark rounded border (radius approx 24px from screenshot).
- gemini.google.com: bg #0f0f0f (15,15,15) with large radial deep-blue glow behind composer; text rgb(227,227,227); font "Google Sans Flex"; h1 28/36 w350; subtitle 17/24; composer `input-area-v2` 660x64, r 32px, bg rgb(30,31,32); sign-in pill bg rgb(31,59,155) text rgb(230,230,230) 14/20 w500 r 9999; nav row 16px r 9999 h32; image style tiles r 40px with white label; menu 233 wide, items 36 high; transitions box-shadow .28s cubic-bezier(.4,0,.2,1).
- gemini.google (marketing): light theme, white bg, "Google Sans"; section title 72/72 w500 ls -2.88px black; hero shows "Nano Banana 2.1" in blue over black "est arrive." and a blue pill CTA with white text (from screenshot, exact gradient not read); body 20/28 #666; nav 20/24 with underline on active, color transition .3s.
- Motion: carousels with peeking slides, dot tabs, FAQ accordions, lazy autoplay muted videos; consent dialog uses bottom sheet with light-blue pills.

## 5. Screenshots (shots/)
nano-banana-01-deepmind-gemini-image.png, nano-banana-02-overview.png (jump bar + overview statement), nano-banana-03-try.png (try tiles), nano-banana-04-prompt-guide.png, nano-banana-06-gemini-tools-menu.png, nano-banana-07-gemini-mode-picker.png, nano-banana-08-gemini-images.png, nano-banana-09-gemini-images-mode-picker.png, nano-banana-10-gemini-overview-image-generation.png.
