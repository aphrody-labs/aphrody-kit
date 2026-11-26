# Stitch, Figma MCP & Impeccable Maquette Pipeline

> Fuses `stitch`, `stitch-design-md`, Figma MCP, and Impeccable's comp-fidelity workflow (`new-work-comp.md`, `comp-spec`, `comp-diff`, `build-phase`, `font-match`, `component-review`).

## 1. Authoritative Files & Figma Keys
- Root specs: `DESIGN.md` and `SITE.md` (strictly anchored to official `androidx.compose.material3` baseline tokens — no custom seeds).
- Official Material 3 Figma Design Kit: `vEr6T5SQaJfMpLxjMUfD55`
- Aphrody Figma Foundations (`aphrody` Pro team): `https://www.figma.com/design/yvdVhEJWAgQOP7IA4ONcZh`
- Aphrody Architecture FigJam: `https://www.figma.com/board/ZCdumL03ELb0nzL9E89GHz`
- Google Stitch Studio: `https://stitch.withgoogle.com/` (MCP `https://stitch.googleapis.com/mcp`)

## 2. End-to-End Maquette -> Production Loop
1. **Context & Brief**:
   - Run `aphrody impeccable context` (or `aphrody design stitch <slug>` for a token-locked Stitch brief).
   - Check Figma tokens with `aphrody design figma` or Figma MCP (`get_design_context`, `get_variable_defs`, `get_screenshot`).
2. **Comp / Maquette Fidelity (`impeccable-comp` + `impeccable-comp-verbs`)**:
   - Generate or inspect approved comps following [new-work-comp.md](new-work-comp.md) and [visualize.md](visualize.md).
   - Measure typography and raster fidelity in-process with `aphrody impeccable comp-spec`, `aphrody impeccable font-match`, `aphrody impeccable build-phase`, and `aphrody impeccable comp-diff`.
   - Use `aphrody impeccable live` for interactive in-browser variant review (`ui/component-review`).
3. **Audit & Delivery Gate**:
   - Run `aphrody impeccable detect` + `aphrody design audit` + `aphrody assets css --check`.
   - Verify live rendered output with `aphrody impeccable shot <page>` or `aphrody verify-ui web`.
