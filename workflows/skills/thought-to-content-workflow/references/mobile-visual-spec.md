# Mobile-first visual specification

## Canvas and viewing model

Default export: 1080 × 1440 px (3:4 portrait), with all slides in one carousel using the same aspect ratio. This is a production default, not a claim that the platform requires this size. Verify current creator-center constraints at publishing time.

The design must be judged at actual phone-feed scale:
- preview width: 360 CSS px (also spot-check 390 px);
- scale factor for a 1080 px export: approximately 1/3;
- cover title target: 72–96 px source size (24–32 CSS px at 360 preview);
- body text target: 42–48 px (14–16 CSS px at preview);
- secondary text target: >= 36 px (>=12 CSS px);
- footnotes / labels: >= 30 px unless genuinely nonessential; avoid tiny dense footnotes.
- line-height: 1.35–1.55 for Chinese body copy;
- safe outer margin: 72–96 px;
- high contrast; never rely on color alone to distinguish meaning.

## Reading comfort

- One primary message per slide.
- Cover: one clear promise or question, no paragraph.
- Body slide: headline + one explanatory unit + one visual or example.
- Keep body copy around 45–90 Chinese characters per slide as a default; split if it becomes dense.
- Avoid tables with more than 3 columns; convert to cards or comparisons.
- Use short paragraphs, clear line breaks, generous spacing, and consistent alignment.
- Keep essential text away from edges and UI-overlay zones.
- Keep carousel slides in a consistent visual grammar; vary layout only when it helps meaning.
- Do not use decorative diagrams that repeat the paragraph without adding understanding.

## Visual hierarchy

1. Primary question / claim.
2. Supporting explanation.
3. Evidence / example / caveat.
4. Page number / source label.

Use a limited palette (background, text, one or two semantic accents). Use whitespace to separate ideas, not just decoration.

## Automated checks

The renderer must:
- export every slide at 1080×1440;
- open a 360×480 / 390×520 scaled preview;
- detect any element whose bounding box exceeds the slide canvas;
- detect text overflow / clipping where measurable;
- verify minimum configured font sizes;
- report slide count and failed checks;
- preserve editable HTML/CSS/SVG source.
Visual quality still requires human review; automated checks cannot determine whether a metaphor, diagram, or hierarchy is genuinely clear.

## Accessibility and comfort

- Do not use very low contrast gray for essential text.
- Use labels as well as colors for status / comparison.
- Avoid all-caps English microtext and long justified paragraphs.
- Use alt descriptions in the content manifest for each slide.
- Ensure the key meaning survives when the image is viewed at 360 px wide.
