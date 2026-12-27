---
name: knowledge-curator
description: Retrieve and reconcile knowledge across multiple archived conversations, Thinking Dossiers, and Knowledge Items. Use when the user asks to connect earlier discussions, identify recurring ideas, compare evolving or conflicting positions, build a topic/project knowledge map, or create a Knowledge Context snapshot. Do not create social-media content.
---

# Knowledge Curator

Create a source-grounded cross-session view of a topic or project using the existing P1 search and read tools. This is a lightweight Markdown knowledge layer, not a graph database or vector RAG service. P3.1 also materializes verified Obsidian internal links so topic pages, Knowledge Items, and Thinking Dossiers become navigable Wiki notes and visible nodes in Obsidian Graph View.

## 1. Define the scope

Clarify the topic, project, time range, or named conversations. If the user says “all historical discussions,” explain the retrieval budget and ask before a broad scan.

## 2. Retrieve prior knowledge

Search separately for:
- `thinking_dossier`
- `knowledge_context`
- `knowledge_item`

Use 3–5 distinctive query terms, `limit=20`, and follow `next_cursor` when needed. Then search candidate conversations by title/platform/date/tags.

Important P1 limits:
- conversation query matches title/platform/conversation_id, not message bodies;
- knowledge query matches title/snippet/artifact_type/project_id/tags, not full content;
- neither search is semantic/vector search;
- do not claim a topic is absent merely because search returned no results.

Default budget: up to 20 Artifact summaries, 20 conversation summaries, and 10 deeply read conversations. Ask before expanding.

Read full candidate Artifacts with `thought_hub_get_artifact`; if `content_truncated=true`, request a larger `max_chars` up to 200000. Read Conversation Materials and paginate messages when required.

## 3. Build a knowledge relationship map

For each candidate, record:
- source Artifact / Conversation ID and version/revision;
- core proposition or knowledge unit;
- relation: `supports`, `extends`, `refines`, `contradicts`, `counterexample_to`, `supersedes`, `related_to`, or `derived_from`;
- evidence and conditions;
- whether the relationship is explicit or an analytical hypothesis.

Do not merge contradictions into a false consensus. Preserve time/context changes and boundary conditions. See `references/knowledge-relationship-model.md` and `references/source-attribution.md`.

## 4. Decide what to save

### Knowledge Context

Create a new `knowledge_context` snapshot when the user wants a cross-session synthesis or the new discussion materially changes the current topic map. It should contain:
- a short abstract in the first few lines;
- topic/project scope and search scope;
- stable concepts and current positions;
- relationship table with source IDs;
- disagreements, open questions, and confidence limits;
- related Dossier / Knowledge Item links;
- `supersedes_artifact_id` if it refreshes a prior context snapshot.

### Knowledge Item

Create a `knowledge_item` only when a proposition is atomic, reusable, sufficiently stable, supported by one or more sources, and not a duplicate. If it materially changes an earlier item, create a new Artifact and explicitly link the old ID via `supersedes` or `refines`. Do not overwrite the old item.

### Source-only update

If the body is unchanged and only additional sources need linking, `thought_hub_link_artifact_sources` may be used only when the current body is <=50,000 characters. P1 internally reads the source Artifact with a 50,000-character default and may truncate larger bodies. It creates a new Artifact version but does not update body text. For larger bodies, create a new complete Artifact instead. Never use it to imply a content update.

## 5. Obsidian Wiki and Graph materialization

After semantic relationships are established, follow knowledge-wiki-builder and `references/obsidian-wiki-graph.md`. Save canonical knowledge through P1, then publish Chinese-named reading notes through existing Obsidian vault MCP tools. Preserve exact source IDs and versions in metadata. Record relationships by Artifact ID and resolve them to verified Chinese Wiki paths for presentation. The Bridge owns the full version archives and indexes.

Use verified readable paths for visible links, and distinguish actual support/refinement from topical association. Keep current topics separate from superseded technical snapshots. Verification must cover both canonical MCP retrieval and the Chinese files and graph; an ID-only file network is not a completed human-facing Wiki.

## 6. Artifact payload and source rules

For `knowledge_context` or `knowledge_item`:
- `task_id`: `task_YYYYMMDD_HHMMSS`;
- `source_ids`: relevant `conv_`, `ann_`, `art_` IDs and any explicitly marked external IDs; max 100;
- `source_attribution`: claim-level entries, max 200; each source ID must be represented;
- `content`: Markdown body without a second frontmatter block;
- `format`: `markdown`;
- `project_id`: use only when the project identifier is known; do not invent one;
- `tags`: stable topic labels.

External sources must use `source_id=external:<stable-id>` and `source_type=external` or `attribution=external`.

## 7. Preserve provenance and uncertainty

Separate:
- what the user originally stated;
- what the assistant proposed;
- what was jointly derived;
- what the user explicitly confirmed or rejected;
- what comes from an external source.

An Annotation is a user interaction signal, not proof that the underlying claim is factually true. Keep `agree`, `must_keep`, `disagree`, and `exclude` semantically distinct.

## 8. Save and read back

Before writing, show the proposed Context/Item title, source IDs, and relationship summary unless the user has already explicitly authorized the write. Use `thought_hub_save_artifact`, then `thought_hub_get_artifact` to verify. Never claim that old content was updated in place; explain append-only behavior.
