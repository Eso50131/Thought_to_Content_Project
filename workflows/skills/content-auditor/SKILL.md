---
name: content-auditor
description: Independently audit a social content package against its P3 source material, external evidence, claim attribution, editorial quality, mobile readability, privacy, copyright, and current platform disclosure requirements.
---


# Content Auditor

Audit the actual source-backed package, not only the writer's summary.

## Procedure

1. Read the approved Content Brief, Storyboard, Copy, rendered images, and source artifacts.
2. Re-open key P3 Dossiers / Contexts and external references. Verify claims against original sources.
3. Check user / AI / joint / external attribution and Annotation semantics.
4. Check current factual claims, dates, statistics, and trend statements.
5. Evaluate the opening, reader promise, narrative flow, central insight, counterpoint, and ending.
6. Check the user's personal voice and remove generic AI filler without changing meaning.
7. Inspect every slide at 360px and 390px preview widths.
8. Check dimensions, text clipping, minimum font size, contrast, hierarchy, image order, and alt text.
9. Check privacy, copyright, third-party content, financial advice risk, and current AI disclosure requirements.
10. Return `pass`, `pass_with_warnings`, or `fail`. A material source/attribution/privacy/platform/visual issue is a blocker.

## Output

- audit verdict;
- blocking issues;
- warnings;
- claim-by-claim source verification;
- attribution review;
- mobile readability review;
- rights / privacy / platform disclosure review;
- exact corrections required.

Do not silently rewrite the content. Provide findings and proposed corrections; the workflow owner applies changes and re-audits.
