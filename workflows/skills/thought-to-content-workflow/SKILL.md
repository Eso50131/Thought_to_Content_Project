---
name: thought-to-content-workflow
description: Orchestrate an approved, source-grounded workflow that reuses P3 knowledge, researches Xiaohongshu audience needs, creates mobile-first Chinese copy and image carousels, audits the package, and saves verified outputs. Do not auto-publish or invent user opinions.
---


# Thought-to-Content Workflow

The main P4 entry point. Turn P3 knowledge into a user-approved, mobile-first social content package. The account identity is **personal-thinking-led**; the outward presentation is **clear, useful knowledge and argument content**. The AI conversation is source material, not the account's subject.

## 1. Hard constraints

- Reuse P3 `conversation-analyst`, `knowledge-curator`, `thinking-dossier-auditor`, and `knowledge-wiki-builder`; do not replace them.
- Use only the existing P1 Thought Hub MCP tools. Do not create a new MCP server or access P2 IndexedDB.
- Preserve claim attribution and user stance. `must_keep` does not mean `agree`.
- Do not fabricate personal experiences, emotions, comments, platform statistics, search volume, or engagement metrics.
- Do not copy creator wording, full slide layouts, illustrations, or brand identity.
- Do not write public-facing first-person beliefs unless the user authored or explicitly approved them.
- Do not auto-publish. P4 ends at a user-approved export/manual-publishing package.
- Keep local task state free of credentials, API keys, cookies, and browser session data.

## 2. Workflow state machine

`INIT → MCP_PREFLIGHT → SOURCE_DISCOVERY → TOPIC_RESEARCH → SHORTLIST → USER_TOPIC_APPROVAL → CONTENT_BRIEF → STORYBOARD → COPY_DRAFT → VISUAL_RENDER → CONTENT_AUDIT → USER_FINAL_APPROVAL → EXPORT_AND_ARCHIVE → MANUAL_PUBLISH_READY → COMPLETE`

Important gates:
- If the user has not selected a topic, stop after `SHORTLIST`.
- If the user changes the title or angle, update the Content Brief before writing.
- If source coverage is incomplete, disclose the limitation and narrow the claims.
- Do not render final assets before the user approves the Content Brief / direction.
- Do not export a public-ready package until Content Auditor passes and the user approves.

## 3. MCP preflight and source reuse

Verify the eight existing P1 tools listed in `references/p1-contract.md`.
Search `thinking_dossier`, `knowledge_context`, and `knowledge_item` separately. Read relevant Artifacts fully (up to P1's 200,000 character maximum) and record:
- artifact_id / type / title / version / revision_path; use the readable-note mapping for Wiki paths;
- source_ids and source_attribution;
- original conversation_id / revision / annotation_ids;
- capture_status and coverage limits;
- existing Obsidian wikilinks and Knowledge Context relationships.

Use P3 Skills for any missing Dossier, cross-session synthesis, or independent Dossier audit. If the user asks to refresh Wiki/Graph, use `knowledge-wiki-builder`. Do not infer missing historical content from a title or memory summary.

## 4. Topic research and shortlist

Follow `references/topic-selection-method.md` and `references/xiaohongshu-research-protocol.md`.
Default output: 5–8 decision-ready topic cards. Include:
- working title and alternative title / hook;
- real-life entry point;
- why this topic is worth selecting;
- target reader and reader promise;
- content angle and deeper question;
- current platform observations (only if directly observed);
- public web / research / policy signals with dates and citations;
- source Dossier / Knowledge Context IDs;
- evidence gaps and claims requiring verification;
- possible opening, narrative structure, and mobile visual potential;
- risks and weighted score.

Clearly separate platform observations, public web signals, and editorial hypotheses. If the platform cannot be directly inspected, say so and provide search terms for later in-app validation. Do not claim a topic is currently trending based only on third-party reports.

After showing the shortlist, ask the user to choose, revise, combine, or submit a topic. Do not proceed to a full draft without this decision unless explicitly instructed.

## 5. Content brief and narrative

After topic approval:
- invoke `content-strategist` to finalize audience, reader problem, promise, angle, and evidence plan;
- invoke `story-architect` to design a story spine and carousel storyboard;
- preserve the user's A-style identity (personal inquiry / reflection) while using B-style delivery (clear explanation / diagrams / useful takeaway).
Read `references/storytelling-playbook.md`.

## 6. Copy

Invoke `social-copy-editor`.
The draft should include:
- 2–3 title options and one recommended title;
- cover line and subhead;
- full post caption;
- per-slide text;
- optional pinned-comment prompt;
- source list / attribution notes;
- AI disclosure reminder when required by current platform rules.
Use the user's authored messages to learn voice. Do not imitate assistant answer style.

## 7. Visual production

Invoke `visual-producer`.
Use the JSON schema in `references/visual-deck-schema.md`. Default export is 1080×1440 (3:4) and must be checked at 360px / 390px phone preview widths.
The renderer produces editable HTML/CSS and SVG-capable diagrams, PNG slides, preview HTML, and a QA report. If Playwright/Chromium is unavailable, stop at source generation and state that PNG rendering is pending; do not claim it rendered.

## 8. Independent audit

Invoke `content-auditor` using the original P3 sources, not only the generated copy.
Check attribution, facts, logic, audience fit, mobile readability, privacy, copyright, AI disclosure, and platform requirements. `fail` blocks export. `pass_with_warnings` must list warnings.

## 9. User approval and write-back

Before final export, present the complete preview and ask for approval unless the user explicitly approved the exact version.
- Save `content_plan`, `content_draft`, `visual_asset` metadata, `audit_report`, and `content_package` via `thought_hub_save_artifact` only when authorized.
- Read each saved Artifact back with `thought_hub_get_artifact`.
- Use the local asset sync script only after the Vault path is configured. Do not store API keys in package files.
- For final package Markdown, embed Vault-synced assets using verified paths. If not synced, label them local-only.
- Record previous Artifact IDs when revising; P1 is append-only.

## 10. Manual publishing and feedback

P4 prepares title, caption, image order, tags suggestions, AI disclosure checklist, and a blank metrics record. The user manually publishes.
Do not assume an official publishing API exists. Platform API automation is P5 and requires separate verification and authorization.
After publication, the user may provide metrics or screenshots. Create a `publishing_record` only from actual supplied data. Feed verified feedback into future topic selection; do not overfit one post.
