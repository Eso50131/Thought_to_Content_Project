# Human-readable Obsidian Wiki and graph contract

The reader-facing file name is a product feature. A graph full of IDs is not an accepted Wiki, even when every technical link resolves. Use descriptive Chinese file names, H1 titles and link labels; do not rely on aliases to rename graph nodes.

## Canonical source versus readable note

Thought Hub Bridge stores complete immutable revisions of thinking dossiers, knowledge items and knowledge contexts under `99_System/artifact-revisions/`. Obtain them through `thought_hub_get_artifact` by ID and version. Use `revision_path` for traceability. These types return a null `content_path` and have no numbered note.

Create managed reading notes through existing Obsidian MCP vault tools under `03_Knowledge/Wiki/`. The mapping belongs at `99_System/wiki/readable-note-map.json`, outside the Bridge's index namespace. Use `kind: readable_wiki`, not `kind: artifact`, so the Bridge does not treat the human layer as a competing canonical Artifact.

Use Chinese names such as:
- `知识主页.md`
- `主题/个体偶然、历史趋势与行动空间.md`
- `概念/评价决策应区分过程质量与最终结果.md`
- `会话档案/辩证看待自由冲突.md`

Each reading note retains source_artifact_id, source_artifact_version and source_content_hash in metadata. Exact messages, annotations, authorship and full provenance remain in canonical sources; convert visible ID references to human descriptions without inventing content. A technical source panel can be collapsed. Do not promote unresolved discussion to verified fact.

## Mapping and refresh

Read canonical Artifacts first, then read the existing mapping and current human files through MCP. The helper in knowledge-wiki-builder builds a deterministic plan from those returned records. It does not read or write the Vault itself.

For new files use ifNoneMatch. For existing managed files require a fresh vault_read version and compare the previous projection hash. Reconcile human edits. When an Artifact is superseded, retain the readable path for the new current source after checking the declared relationship; preserve prior associations in mapping history rather than cluttering the daily graph with duplicate snapshots.

After all page writes have been read back, conditionally save the mapping. A canonical get_artifact validates provenance; a vault_read of the readable file validates the display layer. Neither check substitutes for the other.

## Links and diagrams

All links in readable pages must target verified Chinese reading paths. Do not link back to ID-named canonical notes in the visible graph merely to preserve provenance; retain those IDs as metadata or plain text in a collapsed audit record. Escape table delimiters or use alias-free wikilinks inside Markdown tables.

Wikilinks create native Obsidian graph edges. Relation tables preserve meaning such as 来源于、修正、扩展、主题相关; the native graph itself does not show typed semantic edge labels. An optional Canvas can give those relationships a stable labeled layout using verified Chinese note links.

The daily graph filter is `path:"03_Knowledge/Wiki"`. Hide unresolved targets and link only to verified Chinese Wiki paths. Keep canonical IDs and complete version archives for traceability.

## Acceptance

- Real file names, H1s and graph node labels are meaningful Chinese.
- No raw artifact/message/annotation IDs dominate reader-facing prose.
- Every readable target exists and the network is reachable from the Chinese home.
- Canonical IDs, versions, hashes and authorship are preserved and still retrievable by MCP.
- Current pages and their historical snapshots are clearly distinguished.
- Report whether the graph/UI was actually inspected.
