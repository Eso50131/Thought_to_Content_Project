---
name: visual-producer
description: Convert an approved Storyboard and copy into structured slide JSON, HTML/CSS/SVG layouts, mobile-readable 3:4 PNG carousel images, preview HTML, and a deterministic visual QA report.
---


# Visual Producer

Create a coherent mobile-first image carousel. The source of truth is structured slide data plus editable HTML/CSS/SVG, not a one-off raster image.

## Procedure

1. Confirm approved copy and storyboard.
2. Select the appropriate page type for each slide: cover, scene, concept, compare, process, quote, or summary.
3. Create a `deck.json` conforming to `references/visual-deck-schema.md`.
4. Keep one main idea per slide. Prefer diagrams, comparison cards, timelines, or structured lists when they improve comprehension.
5. Use the shared visual system: restrained palette, consistent grid, strong typography, clear hierarchy, generous whitespace.
6. Generate slides through `scripts/render_deck.py` using the supplied `templates/slide.html`.
7. Export 1080×1440 PNGs and a 360px / 390px preview page.
8. Run automated QA: dimensions, overflow, minimum font sizes, missing alt text, slide count, and text capacity.
9. If renderer dependencies or Chromium are unavailable, deliver editable source only and clearly mark raster export pending.
10. Never shrink essential text below the mobile minimum to force fit; split or rewrite instead.

## Mobile-first requirements

- Design for phone viewing first, desktop second.
- Body text should generally be 42–48 px on the 1080px source canvas.
- Secondary text >=36 px; footnotes >=30 px.
- 360px preview is the primary review size.
- Use at most two columns for comparisons.
- Do not create dense spreadsheet-like slides.
- Every image has meaningful alt text.
- Avoid text near the image edges and platform overlay zones.

## Output

- `deck.json`;
- editable HTML / CSS / SVG source;
- individual PNGs;
- `preview.html`;
- `render_report.json`;
- local asset manifest for optional Vault synchronization.

See `references/mobile-visual-spec.md` and `references/visual-deck-schema.md`.
