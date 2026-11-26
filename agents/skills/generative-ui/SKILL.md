---
name: generative-ui
description: "Design AI-native, generative interfaces after Google's 'The Next Interface'. Use when designing or reviewing an assistant, agent UI, AI answer surface or generated-image style, in web"
---
> (Gemini design team): living editorial layouts instead of chat walls, ambient input without mode toggles, perception motion instead of spinners, proactive collaboration, and teaching taste to models with golden responses and negative rules. , Compose or GPUI.

# Generative UI

Read `../design/references/google-design.md` (measured Gemini tokens) and `references/the-next-interface.llm.txt` first (digest of https://design.google/library/the-next-interface-gemini). Its clips can be inspected with the `watch` skill.

## Workflow

1. Name the content shape of each answer (fact, comparison, process, place, object, story). Pick its layout from that shape; the chat bubble is a fallback, not the default.
2. List the inputs the user may have at that moment (voice, camera, selection, text) and expose them together; remove mode buttons that only switch between them.
3. Define one perception motion: what the system is looking at or thinking about, where it gathers, when it starts and stops. Provide a reduced-motion static state.
4. Write the taste spec: 5 to 20 golden examples plus explicit "never generate" rules (filler, uniform detail, misleading realism, off-physics lighting). Put them in system instructions or a style prompt.
5. Choose one visual signature for generated media (light, material, framing) and its documented exceptions.
6. Prototype against live model output (stress type scale, density, long and short answers) before polishing static mocks.

## Checks

- Each screen: is the content itself the interface, or is it boxed in a generic card?
- Is there any spinner without information? Replace it with attention or progress that says what is happening.
- Does generated imagery use selective focus so the eye knows where to look?
- Can a user who cannot touch the screen complete the task (voice, keyboard)?

## Implementations

- GPUI: no reference example yet; a previous attempt was rejected as generic. Build only from studied first-party references.
- Compose / Material 3: pair with the `design` skill references `material-3.md` and `google-design.md`.
