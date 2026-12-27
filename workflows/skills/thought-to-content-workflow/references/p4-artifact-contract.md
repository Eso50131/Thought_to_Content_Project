# P4 Artifact and file contract

P4 uses existing P1 artifact types:
- `content_plan`: shortlist, selected Content Brief, editorial strategy;
- `content_draft`: copy and storyboard;
- `visual_asset`: metadata / source manifest for rendered assets (Markdown or JSON only);
- `content_package`: final package manifest, copy, and Obsidian image embeds;
- `audit_report`: independent audit;
- `publishing_record`: only after a user reports publication or requests a record.

P1 accepts Markdown or JSON, not arbitrary binary content through `thought_hub_save_artifact`. The P4 renderer writes PNG/HTML/SVG to a local task output folder. Optional Vault asset synchronization uses `scripts/sync_assets_to_vault.ps1`, which copies files under a user-configured Vault root into `90_Artifacts/ContentAssets/<task_id>/`. It does not overwrite existing assets.

After assets are copied, the final `content_package` Artifact can embed them with Obsidian syntax:
`![[90_Artifacts/ContentAssets/<task_id>/slides/slide_01.png]]`

The package Markdown is saved via P1; the binary assets are synced via the local helper. If no Vault path is configured, assets remain in the local output directory and the package must state that they are local-only.

P1 `save_artifact` is append-only. A revised content package gets a new Artifact ID and should reference the prior package ID. Do not claim in-place updates.
