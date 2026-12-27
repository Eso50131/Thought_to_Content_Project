# P1 Artifact contract used by P3

Required fields for `thought_hub_save_artifact`:
- artifact_type: one of `conversation_summary`, `thinking_dossier`, `knowledge_context`, `knowledge_item`, `analysis_report`, `content_plan`, `content_draft`, `visual_asset`, `content_package`, `audit_report`, `publishing_record`;
- title <=500 chars;
- task_id matches `task_<safe-id>`;
- source_ids array <=100;
- source_attribution array <=200, each entry references a source_id in source_ids;
- content <=2,000,000 chars;
- format `markdown` or `json`;
- optional project_id and tags.

P1 validates source references. `external:` source IDs must be explicitly marked external (`source_type=external` or `attribution=external`). P1 creates a new artifact_id on every save. P1 returns the generated `revision_path`. For `thinking_dossier`, `knowledge_item` and `knowledge_context` it returns a null `content_path` and `projection_status: disabled` on writes. Use the Chinese readable-note mapping for Wiki links. Never send arbitrary paths.

Read back with `thought_hub_get_artifact`. Default content limit is 50,000 chars; max is 200,000. Inspect `content_truncated`.


## Tools

- `thought_hub_search_conversations`
- `thought_hub_get_conversation`
- `thought_hub_get_conversation_materials`
- `thought_hub_get_capture_status`
- `thought_hub_search_knowledge`
- `thought_hub_save_artifact`
- `thought_hub_get_artifact`
- `thought_hub_link_artifact_sources`
