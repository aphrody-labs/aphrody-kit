# Gemini Omni (observed 2026-11-21, public pages only, signed out)

Method: agent-browser session `omni-map`, viewport 1440x900, no sign-in. Boxes `x,y,w,h` CSS px, page coordinates at scrollY=0 unless noted. Some hosts (flow.google.com, gemini.google, support.google.com) served French copy to this browser; strings are translated here and marked FR.

## 1. Sitemap
```
deepmind.google/models/gemini-omni/                    model page (#capabilities #performance #safety #showcase #try-gemini-omni)
  /prompt-guide/                                       prompt guide
  deepmind.google/models/model-cards/gemini-omni-1-2-flash/   model card (published 5 Nov 2026)
  -> gemini.google.com                                 "Try in Gemini" (signed-out shell, tools disabled)
  -> flow.google  => flow.google.com/about             "Try in Google Flow" (landing public; app redirects to /about when signed out)
  -> aistudio.google.com/prompts/new_chat?model=gemini-omni-1.2-flash   "Build with Gemini Omni" (sign-in redirect)
  -> gemini.google/overview/video-generation/          Gemini app marketing page for Omni (FR copy)
  -> gemini.google.com/veo, youtube.com/shorts, docs.google.com/videos/create (Vids), ai.google.dev/gemini-api/docs/models
flow.google.com/about                                  #overview #models #capabilities #tools #flow-sessions #pricing
```

## 2. Features as stated by Google
Model page (deepmind.google/models/gemini-omni/):
- Tagline "Create anything from any input - starting with video". "Think of Gemini Omni like Nano Banana, but for video. Every edit you make builds on the one before."
- Capabilities: edit video through step-by-step conversation (transform world, reimagine action, edit real videos from reference images, multi-turn edits, swap characters/objects); apply real-world knowledge (physics, history, science, math, text synced to on-screen action); reference anything (image, text, video, audio combined; transfer motion and style; swap via reference image; sketches to video); creative control: extend scenes, first and last frame, "reference up to three seconds of video", 360p drafts vs standard 720p, upscale to 1080p and 4K.
- Performance: "Gemini Omni Flash delivers exceptional results in Video Editing, Text to Video, Image to Video, and Reference to Video" (4-slide benchmark carousel; numbers not read).
- Safety: content from Gemini app, Flow, YouTube carries SynthID and C2PA Content Credentials; verification in Gemini app, "coming soon to Chrome and Search".
- Showcase: 7 partner quotes (FLORA, Picsart, Cartwheel, Astrocade, HubX AI Lab, Stan, Artlist, Lovart, Agent Opus).
- Try tiles: Gemini, Google Flow, YouTube Shorts, Google Vids, Google AI Studio, Gemini API, Gemini platform. Footnote: "Google AI subscription required. Features vary by tier and geography."
- Model id in link: `gemini-omni-1.2-flash`.
Model card (…/gemini-omni-1-2-flash/): "Gemini Omni 1.2 Flash", based on Gemini Omni Flash; inputs text, images, audio, video; output "High-quality, high-resolution video with audio"; part of the Gemini 3 series; channels Gemini App, Gemini Enterprise App, AI Studio, YouTube, Flow, Vertex AI, Gemini API, Workspace; changing people's speech in edits is restricted for now. Latest model cards list names Genie 4, Nano Banana 2.1, Gemini 4 Neon/Hydrogen/Argon.
Prompt guide (…/prompt-guide/): elements = shot framing and motion, style, lighting, location, action. Edit iteratively without re-prompting the whole scene; edit camera ("over the violinist's shoulder"); direct camera terms ("one continuous shot", "oner", "static", "locked off", "push in", "dolly zoom", "natural smartphone zoom", "webcam style"); less prescriptive than Veo; quote text and ask for timing; reference media with inline tokens `<video>`, `<image>`, `<audio>` (e.g. "The birds from <video> ... shape based on <image> ... move to the music from <audio>").
Gemini app page (gemini.google/overview/video-generation/, FR): "Gemini Omni 1.1 Flash" replaces Veo 3.1 in the Gemini app; 10-second videos, native audio, up to 5 photos to video, multi-turn chat editing; AI avatar (upload once, share with friends, manage permissions); extend scene; browse templates; paid Google AI plan required; 18+. (Version string differs from the DeepMind page's 1.2: both seen on 2026-11-21.)
Flow tiers (flow.google.com/about#pricing, FR, USD, "prices vary by market"):
| tier | price | Omni in Flow |
|---|---|---|
| no Google AI plan | free, 50 daily credits | Omni 1.2 Flash (<= 10 s), Nano Banana Pro, Nano Banana 2.1, Veo 3.1 Lite, tools use-only, Agent, text/images/ingredients/video-to-video, Scenebuilder, 2K image upscale, Characters, Avatars |
| Google AI Plus | $4.99/mo, +200 monthly credits | Omni 1.2 Flash (11-15 s), video extension, tools creation, 720p/1080p video upscale |
| Google AI Pro | $19.99/mo, +1,000 credits | all Plus, credit top-ups, Gemini app 3.1 Pro |
| Google AI Ultra | $99.99/mo, +10,000 credits | 4K image and video upscale, highest agent access |
| Google AI Ultra | $199.99/mo, +25,000 credits | all of the above, 30 TB storage |
Flow landing also lists: agent ("Plan"), Create, Refine, custom tools (Text Overlay, Video Resizer, Image Editor, Storyboard Studio, Shader Effects, Mockup, Ribbit, Synthesize, Character X-ray, pixelBento, Grid Architect, Scout360), Flow Sessions artist program, models Gemini Omni / Nano Banana / Veo 3.1.
Sign-in only (not observed): the Flow app itself, Gemini app video tool ("Create video" menu item present but disabled with "Sign in to try the tools"), AI Studio.

## 3. Click zones
### deepmind.google/models/gemini-omni/ (scrollY=0)
| role | name | box |
|---|---|---|
| link | Home (Google DeepMind wordmark) | 72,8,144,48 |
| button | Open the website selector panel (chevron) | 220,24,24,16 |
| link | Models / Research / Science / About | 292,13,84,37 / 380,13 / 482,13 / 574,13,76,37 |
| link | Build with Gemini (outlined pill) | 1074,15,156,34 |
| link | Try Gemini (sparkle icon pill) | 1238,15,130,34 |
| region | hero carousel "Slide 1 of 4", rounded 36px cards, neighbors peek at edges | ~55,80,1330,722 (from screenshot) |
| link | Try in Gemini (primary white pill) | 414,724,155,48 |
| link | Try in Google Flow (primary) | 577,724,199,48 |
| link | Build with Gemini Omni (protected/glass pill) | 785,724,241,48 |
| button | Previous / Next (hero, 42x36) | 1276,828 / 1322,828 |
| button | Play video (center of showcase video) | 696,1501,48,48 |
| nav | sticky jump bar (pill, y=1948 when unstuck; stuck at y~16): Capabilities 343,1948,149,52; Performance 497; Safety 660; Showcase 768; Try Gemini Omni 907,1948,190,52 | |
| button | per-video Pause video 48x48 (circle), Mute/Unmute video 48x48, Expand 24x24; prompt caption "Prompt: ... +" with expand plus icon | e.g. 1307,3358 |
| button | carousel Previous/Next (left-aligned under slides) | 76,3521 / 122,3521 (42x36) |
Footer: newsletter input 72,~,1296,44 + Sign up; link columns Models / Research / Science / About.
### flow.google.com/about (FR, 1440x900)
Header: logo Google Flow; anchors Présentation 375,18 / Modèles 514 / Capacités 624 / Outils 745 / Sessions Flow 835 / Tarifs 984 (h43); X 1194,31; Instagram 1236,28; Discord 1284,28; Autres options (more_vert) 1332,26,28,28. CTA "Créer avec Google Flow" 566,740,300,60. Links Abonnements Google AI 599,822; Questions fréquentes 758,822. Pause video 1360,824,48,48. Models carousel: per model "Essayer dans Google Flow" 295x48 + "En savoir plus" 179x48 at y=2924. Pricing cards (5, r ~28px, ~300 wide at x=8/316/624/932/1240, y=612): CTA "Commencer" pills; "Essayer Google Flow" pill 572,463,288,60 with note "avec un compte Google".
### gemini.google.com/app (signed out)
Sidebar 288 wide: Nouvelle discussion link 8,60,272,32; Images /images 8,92,272,32; collapse 244,8,36,36; Se connecter 16,808,258,36; Télécharger l'appli 16,852,258,36. Composer pill 534,418,660,64: "+" Importation et outils 550,434,32,32; mode picker "Auto" 1041,430,93,40 (items Auto, 4 Hydrogen, 4 Neon [Nouveau], 4 Carbon, Se connecter); mic Dicter 1146,434,32,32. "+" menu: Importer des fichiers, Ajouter depuis Drive, Plus d'importations, Créer une image, Créer une vidéo, Canvas, Deep Research (menuitemcheckbox, 233x36, y=607/643/679/715), footer card "Connectez-vous pour essayer les outils". Topbar: À propos de Gemini 698,12; Abonnements 856,12; Pour les entreprises 978,12; Télécharger l'appli 1136,14,170,36; Se connecter 1314,14,114,36.

## 4. Visual tokens (computed)
- deepmind.google: font "Google Sans Flex"; bg #121317; text #f8f9fc; muted #b2bbc5 (subtitles), rgba(255,255,255,.72) hero description; hero title ~80-98px w500 ls -2.4 to -2.7px; section title 32/33.9 w500 ls -0.544px with 42/43.7 w450 muted subtitle stacked directly beneath (two-tone heading); body 17.5/25.4 ls .208px; card title 20/29 w500; `button--primary` #f8f9fc on #121317 r 9999 pad 12/24 17.5px w450; `button--protected` bg rgba(18,19,23,.18) + ring rgba(230,234,240,.12) + blur 6px; `button--text` 14.5/18 pad 8/12/8/16 with trailing chevron; jump bar `div.jumplinks` sticky pill bg #18191d r 9999 (494x62), links pad 12/24 with 2px transparent border, active = #f8f9fc fill/#121317 text, bg+box-shadow+color transition .2s; video controls: Pause 48x48 circle bg rgba(18,19,23,.18) blur 4px; carousel arrows 48x48 r 9999 bg #18191d (hero) or 42x36 transparent pill; Expand 24x24 bg #18191d; media rounded 36px.
- Motion: carousel slide peeks, autoplaying muted looped videos, per-video play/pause/mute overlays; no spring curves exposed.
- flow.google.com: "Google Sans" / "Google Sans Text"; bg #000; hero wordmark 80/72 w500 ls -3.2px white; tagline 24px w500 over image mosaic (rounded tiles); anchors 16/43 opacity transition .2s ease-in-out; cookie button #1a73e8 r 48. Pricing cards dark gradient glass r ~28px, CTA white pill.
- gemini.google.com: bg rgb(15,15,15) #0f0f0f with radial blue glow; text rgb(227,227,227); h1 28/36 w350 "Google Sans Flex", sub 17/24; sign-in pill bg rgb(31,59,155) r 9999 14px w500 pad 0 12; nav items r 9999 h32, selected bg rgb(23,23,23); composer r 32 (full pill), tiles r 40px 117x156; box-shadow transition .28s cubic-bezier(.4,0,.2,1).

## 5. Screenshots (shots/)
omni-01-deepmind-gemini-omni.png (hero), omni-02-chapters-nav.png, omni-03-edit-carousel.png (sticky jump bar + carousel arrows), omni-04-prompt-guide.png, omni-05-model-card.png, omni-06-flow-landing.png, omni-07-flow-pricing.png, omni-08-gemini-overview-video-generation.png.
