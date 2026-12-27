# Content audit checklist

## 1. Source and attribution
- Every central claim maps to a P3 Artifact, original user message, or external source.
- User-originated, assistant-proposed, jointly-derived, and externally sourced claims are distinguished.
- Annotation semantics are respected: `must_keep` is retention, not agreement; `agree` applies only to the selected range; `disagree` / `exclude` are not endorsements.
- No unsupported first-person claims or fabricated lived experience.
- Source coverage, partial attachments, unavailable branches, and missing tool events are disclosed.

## 2. Factual integrity
- Check time-sensitive facts against current reliable sources.
- Separate facts, interpretations, hypotheses, and hypotheticals.
- No fake statistics, fake citations, unverified trend claims, or misleading causal claims.
- Financial content is educational/contextual, not individualized investment advice or stock-picking.
- Political/social content avoids decontextualized quotes and false equivalence.

## 3. Editorial quality
- The title and first screen match the actual content.
- Reader need and takeaway are clear.
- The opening is concrete and relevant.
- The central insight is defensible and not exaggerated.
- The sequence is understandable without knowing the original AI conversation.
- Counterarguments and boundary conditions are proportionate.
- The ending provides a useful takeaway or authentic open question.
- Language is natural and specific, not generic AI filler.

## 4. Mobile visual quality
- Every slide is 1080×1440 (unless an explicitly approved alternative).
- 360px preview is readable.
- Body text >=42px; secondary >=36px; footnotes >=30px, unless nonessential and explicitly approved.
- No overflow, clipping, accidental overlaps, or text beyond safe margins.
- Contrast is adequate and meaning is not color-only.
- One primary message per slide.
- Same deck uses consistent type, spacing, palette, and footer.
- Diagrams clarify rather than decorate.
- Alt text exists.

## 5. Platform, privacy, rights
- Re-check current Xiaohongshu creator rules and AI disclosure UI before publishing.
- Do not remove or hide AI-generated content labels.
- Do not reuse copyrighted images, creator templates, or full wording without rights.
- Blur/remove names, account IDs, tokens, private messages, and third-party personal data.
- Do not include screenshots of private AI chats unless the user explicitly approves and sensitive material is removed.
- Human approval is required before public release.

## Audit outcomes
- `pass`: no material issue.
- `pass_with_warnings`: safe to present for user review, with listed caveats.
- `fail`: factual/attribution/privacy/platform or visual issue blocks release.
