# Source Package and P1 Retrieval Limits

## MCP retrieval

1. `thought_hub_get_conversation_materials` returns the latest Revision, Conversation metadata, up to 500 messages, Annotation records, visible events, attachment metadata and related Artifact IDs.
2. If `truncated=true`, use `thought_hub_get_conversation` with the same revision, `page_size<=100`, and follow cursors to completion.
3. `thought_hub_get_conversation` defaults to latest Revision unless a revision is supplied; raw provider fields are excluded by default.
4. `thought_hub_get_artifact` defaults to 50,000 chars and allows at most 200,000; inspect `content_truncated`.

## Search limits

- Conversation search query matches title/platform/conversation_id; not message body.
- Knowledge search query matches title/snippet/artifact_type/project_id/tags; not full content or embeddings.
- Search pages are at most 20 results.
- `get_conversation_materials` returns current Annotation records as stored; inspect `status` and treat `retracted` records as withdrawn, not active endorsements.
- Default cross-session deep-read budget: 10 conversations; ask before expanding.

## Coverage

`complete_as_visible` means the adapter reports complete capture of currently visible/accessible content, not hidden platform internals. `partial` must remain partial. Attachment metadata does not mean binary content was retrieved. Do not infer hidden reasoning or unexposed tool execution.


# Retrieval limits and bounded discovery

P1 `search_conversations` query filters title/platform/conversation_id. It does not search raw message bodies. P1 `search_knowledge` filters title/snippet/artifact_type/project_id/tags; it does not perform semantic/vector retrieval or full-body search. Search result snippets are not proof of full-text indexing.

Use 3–5 query variants, inspect source IDs, then fetch candidate Artifacts. For broad history scans, paginate conversation summaries in batches of 20, but do not deep-read every conversation by default. Default max 10 deep-read conversations. Ask the user before expanding.

Put a concise topic abstract and key terms near the beginning of new Knowledge Context bodies to improve P1 snippet search. Add stable tags. Never state that no knowledge exists solely because the search returned no hits.
