# Reuse P3 without duplicating its logic

P4 consumes P3 artifacts; it does not replace P3's analysis responsibilities.

- Use `conversation-analyst` / `thinking-dossier-auditor` when a selected source conversation has not yet been processed or the Dossier's quality is uncertain.
- Use `knowledge-curator` for cross-session synthesis.
- Use `knowledge-wiki-builder` to materialize verified Obsidian links and Graph View edges.
- P4 may read already approved `thinking_dossier`, `knowledge_context`, and `knowledge_item` Artifacts through `thought_hub_search_knowledge` + `thought_hub_get_artifact`.
- Do not reinterpret `must_keep` as `agree`; do not widen a narrow `agree` selection to the surrounding paragraph.
- Preserve `user_original`, `assistant_proposed`, `jointly_derived`, `external`, and user stance separately.
- Never turn an AI-proposed statement into first-person user opinion without an explicit user statement supporting that attribution.
- Reuse only sources that were actually read. Record artifact_id, version, conversation_id, revision, annotation_ids, and coverage limitations.
- If P3 source retrieval is incomplete, disclose it and either produce a limited candidate brief or ask the user to select a different source.

## Human-readable Wiki paths

Read P3 source records from Thought Hub MCP by Artifact ID and version. Thinking dossiers, knowledge items and knowledge contexts have a revision_path and a null content_path. For Wiki links, resolve the Chinese readable-note mapping and verify paths through Obsidian MCP. Preserve canonical IDs for source attribution.
