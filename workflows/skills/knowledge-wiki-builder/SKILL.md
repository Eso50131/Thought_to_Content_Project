---
name: knowledge-wiki-builder
description: Build navigable Obsidian Wiki pages, Chinese human-readable filenames, native graph links and optional Canvas maps from verified Thought Hub knowledge, while preserving canonical Artifact IDs and provenance.
---

# Knowledge Wiki Builder

Publish a Wiki people can browse by meaning. File names, graph labels, headings and visible links should describe the subject. Stable machine IDs belong in source metadata and traceability records.

## Source and reading layers

Use Thought Hub MCP to search, save and read canonical Artifacts. Thinking dossiers, knowledge items and knowledge contexts are stored as full revisions under `99_System/artifact-revisions/`. Expect `revision_path` and a null `content_path`. Publish readable notes only under `03_Knowledge/Wiki/`. Leave Bridge indexes and immutable revisions to the Bridge.

Publish a separate managed reading layer under `03_Knowledge/Wiki/` through the existing Obsidian MCP `vault_list`, `vault_read` and `vault_write` tools. These tools are authorized for the reading layer and `99_System/wiki/readable-note-map.json`; they are not a replacement for canonical Artifact operations. Do not access the Vault through the local filesystem or expose credentials. Read `references/obsidian-wiki-graph.md` for the mapping and update contract.

## Prepare a readable network

1. Read current Dossiers, Knowledge Items and Contexts using `thought_hub_get_artifact`; reject truncated content. Preserve authorship, user stance, annotation status, exact versions and source IDs. Materialize only relationships already supported by the analysis.
2. Read the managed mapping if it exists. Select current snapshots rather than publishing every historical Artifact with the same title. Stable readable paths can be retained when a newer Artifact supersedes an older one; preserve the old machine ID in mapping history.
3. Choose Chinese names that explain the subject. Use `知识主页.md`, `主题/<主题>.md`, `概念/<命题>.md`, and `会话档案/<对话标题>.md`. Do not use `art_…`, truncated IDs or IDs with a token Chinese prefix as ordinary filenames. Handle collisions with meaningful scope or an ordinal, not an unreadable identifier.
4. Collect MCP read-back records, relevant conversation metadata and an optional explicit topic grouping in a scratch manifest. Use `scripts/build_readable_wiki.py manifest.json --output plan.json`. It builds a write plan only and never accesses the Vault. Topic summaries and relationships must come from the current task, not a fixed example.
5. Relate canonical records by Artifact ID. Use the current readable-note mapping for Chinese wiki links. The builder can resolve legacy numbered wikilinks from known IDs. Keep machine identifiers in the canonical records and source metadata. Convert reader-facing references into descriptive names. Do not change what a quoted position means, interpret must_keep as agreement, or treat retracted annotations as active endorsement. Collapse lengthy source-audit sections while keeping them accessible.

## Write, update and verify

The user requesting a Wiki creation/update authorizes the necessary reading-page writes. Do not add another approval gate when saving is already requested.

- Before writing, list the target namespace and read existing target files. For a new page use `vault_write` with `ifNoneMatch: "*"`. For an existing managed page compare it with the prior projection hash, then use the `version` returned by `vault_read` as `ifMatch`. Preserve or reconcile manual edits rather than silently overwriting them.
- Write all planned Chinese pages, then read them back. Link only to paths confirmed by those reads. Use `[[verified/path|Chinese title]]` so prose shows the subject rather than a full folder path. Wikilinks create native graph edges; aliases alone do not rename file-explorer entries or graph nodes.
- Update `99_System/wiki/readable-note-map.json` conditionally after successful page read-back. Record canonical ID, revision path, version and hash, plus the readable path, title and rendered-file hash. Do not edit `99_System/indexes` or immutable Artifact records.
- If generating a Canvas, use verified readable paths and explicit topic/relation input. Visible cards and edge labels must be Chinese and meaningful; Canvas is an additional reading aid, not a substitute for native note links.
- Focus the daily graph on `path:"03_Knowledge/Wiki"`. Keep unresolved targets hidden so the view shows actual Chinese reading notes and their links.
- Verify filenames, H1s, visible IDs, target existence, metadata mapping, graph reachability and the actual UI when available. File creation alone is not human-readability acceptance.

## Completion

Give the user the Chinese entry name/path, a short description of the network, verification results and the distinction between readable pages and preserved machine sources. If the UI has not been inspected, say so. When possible, leave Obsidian on the Chinese entry or readable graph rather than telling the user to search for a hash.
