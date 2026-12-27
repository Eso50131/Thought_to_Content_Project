---
name: conversation-analyst
description: Analyze one archived AI conversation and produce a source-grounded Thinking Dossier. Use when the user asks to summarize, extract core arguments, reconstruct how a discussion evolved, distinguish their views from AI suggestions, or preserve important annotations from a specific conversation. Do not write social-media copy or visual assets.
---

# Conversation Analyst

Turn one archived Conversation into a traceable Thinking Dossier. Use the P1 MCP source as the authority; never reconstruct missing messages from memory or guess.

## 1. Inputs and preconditions

Required: `conversation_id` or a clearly identified conversation from `thought_hub_search_conversations`.

Call `thought_hub_get_conversation_materials` with:

```json
{
  "conversation_id": "conv_xxx",
  "include_annotations": true,
  "include_events": true,
  "include_attachment_metadata": true,
  "include_raw_provider_fields": false,
  "message_limit": 500
}
```

If `truncated=true`, page through `thought_hub_get_conversation` at the same `revision`, `page_size=100`, until the cursor is empty. Preserve the exact revision analyzed.

If `capture_status=partial`, add a prominent limitation statement. If `failed`, do not present the output as a complete Dossier.

## 2. Interpret annotations correctly

- `must_keep`: preserve prominently; not necessarily agreement.
- `agree`: user agrees with the selected text; do not change the original author.
- `disagree`: user disputes the text; do not invent a full counterargument.
- `follow_up`: unresolved question or future inquiry.
- `note`: user's additional context; not automatically verified fact.
- `exclude`: retain in internal traceability but mark excluded from any future public-content candidate.
- `tag`: classification only.

Record each used annotation ID. If many annotations exist, prioritize all `must_keep`, `disagree`, `follow_up`, and `exclude`, then include relevant `agree`, `note`, and `tag` entries. Treat `status=retracted` as withdrawn and do not use it as an active stance signal. Do not silently omit the count or state which ones were not individually cited.

## 3. Analyze visible discussion, not hidden reasoning

Extract the actual discussion structure:

1. Real-world trigger / concrete problem that initiated the conversation.
2. Initial question, uncertainty, and user's initial position.
3. Key stages of the dialogue: question, clarification, challenge, counterexample, revision, synthesis.
4. Core claims and supporting arguments.
5. Important distinctions, assumptions, boundary conditions, and counterarguments.
6. What changed from the initial position, and what did not change.
7. Final insights and unresolved questions.

Do not turn every assistant explanation into the user's belief. Preserve disagreement and uncertainty. Do not overstate a tentative exchange as a settled conclusion.

## 4. Claim provenance

For each core claim, assign:

- `attribution`: `user_original`, `assistant_proposed`, `jointly_derived`, or `external`;
- `user_stance`: `confirmed`, `rejected`, `unclear`, or `not_expressed`;
- evidence `message_id` values;
- relevant `annotation_id` values;
- a short explanation of why the attribution is justified.

A user `agree` annotation can produce `assistant_proposed + confirmed`, not `user_original`. A `must_keep` annotation affects priority, not authorship. Use `jointly_derived` only if both participants materially shaped the conclusion across turns.

Read `references/source-attribution.md`.

## 5. Dossier format

Use the exact section structure in `references/thinking-dossier-template.md`. Start the content with a compact abstract and the source conversation ID + revision within the first 240 characters; P1 indexes at most a 240-character snippet for knowledge search.

The Dossier should be readable, detailed enough to preserve the reasoning path, and not merely a short summary. Use concise direct quotations only where exact wording matters. Attach message IDs to core claims.

## 6. Artifact payload

Use:
- `artifact_type`: `thinking_dossier`
- `title`: `思想档案｜<conversation title>` (keep within 500 chars)
- `task_id`: `task_YYYYMMDD_HHMMSS`
- `source_ids`: conversation ID plus directly cited Annotation IDs and relevant prior Artifact IDs; max 100
- `source_attribution`: claim-level records; max 200; every source_id must appear at least once
- `format`: `markdown`
- `content`: Dossier body without a second YAML frontmatter block
- `tags`: concise topic tags

P1 accepts additional attribution properties. Use `claim_id`, `claim`, `attribution`, `user_stance`, `evidence_message_ids`, `annotation_ids`, `description`. Keep the complete content <=200,000 characters to allow full P1 read-back. For external source IDs, use `external:<stable-id>` and explicitly set `source_type: external` or `attribution: external`.

## 7. Duplicate and revision handling

Before saving, search `thought_hub_search_knowledge` with the conversation ID and/or distinctive title, `artifact_type=thinking_dossier`. Search matches title/snippet/type, not a source-id index; inspect returned `source_ids` and then read candidate Artifacts.

- Same conversation + same Revision + existing Dossier: reuse it unless the user explicitly asks to regenerate.
- Newer Conversation Revision: create a new Dossier Artifact and include `supersedes_artifact_id` in the body, preserving the old Artifact.
- Explicit regeneration of same Revision: create a new Artifact and mark it as a replacement candidate; do not overwrite.

## 8. Save and verify

Only save when the user explicitly requested write-back or approved the preview. Call `thought_hub_save_artifact`, then `thought_hub_get_artifact` with the returned artifact_id. Verify version, source_ids, content_hash, `content_truncated=false`, and revision_path. A thinking dossier has a null content_path. If read-back differs, report it; do not claim success.

## Human-facing Wiki integration

For a requested Wiki/Graph, preserve the canonical Artifact and use knowledge-wiki-builder to publish a Chinese-named reading copy with verified links. Review that the Chinese reading page preserves the source version, authorship and annotation status. Keep machine IDs in provenance metadata and return a Chinese entry name to the user.
