# P1 / P3 interoperability contract

Use the existing P1 Thought Hub MCP. Do not invent tools or modify the Bridge schema.

Existing P1 tools:
- `thought_hub_search_conversations`
- `thought_hub_get_conversation`
- `thought_hub_get_conversation_materials`
- `thought_hub_get_capture_status`
- `thought_hub_search_knowledge`
- `thought_hub_save_artifact`
- `thought_hub_get_artifact`
- `thought_hub_link_artifact_sources`

P1 Artifact save contract:
- supported `artifact_type`: `conversation_summary`, `thinking_dossier`, `knowledge_context`, `knowledge_item`, `analysis_report`, `content_plan`, `content_draft`, `visual_asset`, `content_package`, `audit_report`, `publishing_record`;
- `title` <= 500 characters;
- `task_id` must match `task_<safe-id>`;
- `source_ids` <= 100;
- `source_attribution` <= 200; every entry must reference a source in `source_ids`;
- `content` <= 2,000,000 characters;
- `format` is `markdown` or `json`;
- P1 creates a new Artifact ID on every save and generates the Vault path; never send arbitrary paths;
- read back with `thought_hub_get_artifact`, request up to 200,000 characters, and verify `content_truncated=false`.

Do not use `thought_hub_link_artifact_sources` for a body update. It only adds source links and P1 reads the old body with a 50,000-character default. For changed content, save a new Artifact and state the prior ID as superseded/extended where appropriate.

External research sources use `source_id=external:<stable-id>` and explicitly mark `source_type=external` or `attribution=external`.

P1 Artifact Markdown/JSON is the source-of-truth record. Binary PNG/SVG/HTML assets are produced locally; P1's current Artifact MCP contract does not provide a binary upload tool. Use the P4 asset sync script only after the Vault path is configured. Never claim a binary asset is in Obsidian unless the script reports success and the target file exists.
