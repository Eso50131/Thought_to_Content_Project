# Retrieval limits and bounded discovery

P1 `search_conversations` query filters title/platform/conversation_id. It does not search raw message bodies. P1 `search_knowledge` filters title/snippet/artifact_type/project_id/tags; it does not perform semantic/vector retrieval or full-body search. Search result snippets are not proof of full-text indexing; P1 snippet length is at most 240 characters.

Use 3–5 query variants, inspect source IDs, then fetch candidate Artifacts. For broad history scans, paginate conversation summaries in batches of 20, but do not deep-read every conversation by default. Default max 10 deep-read conversations. Ask the user before expanding.

Put a concise topic abstract and key terms near the beginning of new Knowledge Context bodies to improve P1 snippet search. Add stable tags. Never state that no knowledge exists solely because the search returned no hits.
