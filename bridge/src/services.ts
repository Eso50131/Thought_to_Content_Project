import { VaultStore, KeyedQueue } from "./store";
import { BridgeError, canonicalHash, clampInt, isoNow, isObject, joinPath, newId, parseCursor, safeId, safeYaml, snippet } from "./util";
import { ARTIFACT_TYPES, validateAnnotation, validateArtifactInput, validateConversation } from "./schemas";

const CONV_ROOT = "00_Inbox/Conversations";
const ANNOTATION_ROOT = "01_Annotations";
const ARTIFACT_ROOT = "99_System/artifact-revisions";
const INDEX_ROOT = "99_System/indexes";
const ARTIFACT_INDEX_PATH = `${INDEX_ROOT}/artifact-index.json`;
const CONVERSATION_INDEX_PATH = `${INDEX_ROOT}/conversation-index.json`;
const CAPTURE_INDEX_PATH = `${INDEX_ROOT}/capture-index.json`;
const ANNOTATION_INDEX_PATH = `${INDEX_ROOT}/annotation-index.json`;
const REVISION_ONLY_ARTIFACT_TYPES = new Set(["thinking_dossier", "knowledge_item", "knowledge_context"]);

function relativeMonth(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function revisionName(n: number): string { return `${String(n).padStart(4, "0")}.json`; }
function versionName(n: number): string { return `v${String(n).padStart(4, "0")}.json`; }
function cursorSlice<T>(items: T[], cursor: unknown, limit: number): { items: T[]; next_cursor: string | null } {
  const offset = parseCursor(cursor);
  const page = items.slice(offset, offset + limit);
  return { items: page, next_cursor: offset + limit < items.length ? String(offset + limit) : null };
}
function yamlList(values: string[]): string { return values.map((v) => `  - ${safeYaml(v)}`).join("\n"); }
function markdownFence(text: string): string {
  const runs = text.match(/`+/g) || [];
  return "`".repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
}
function blockToMarkdown(block: any): string {
  switch (block.type) {
    case "code": {
      const code = String(block.text || "");
      const fence = markdownFence(code);
      const language = String(block.language || "").replace(/[^A-Za-z0-9_+-]/g, "");
      return `\n${fence}${language}\n${code}\n${fence}\n`;
    }
    case "image": return `\n[Image: ${block.alt || block.filename || "attachment"}]\n`;
    case "file": return `\n[File: ${block.filename || "attachment"}]\n`;
    case "tool_call": { const json = JSON.stringify(block, null, 2); const fence = markdownFence(json); return `\n> Tool call\n\n${fence}json\n${json}\n${fence}\n`; }
    case "tool_result": return `\n> Tool result\n\n${block.text || JSON.stringify(block)}\n`;
    default: return block.text || block.markdown || (block.value ? JSON.stringify(block.value) : "");
  }
}

export class ThoughtHubServices {
  private queue = new KeyedQueue();
  conversationIndex: Record<string, any> = {};
  captureIndex: Record<string, string> = {};
  annotationIndex: Record<string, string> = {};
  artifactIndex: Record<string, any> = {};

  constructor(readonly store: VaultStore) {}

  async initialize(): Promise<void> {
    for (const dir of ["00_Inbox/Conversations", "01_Annotations", "02_Thinking_Dossiers", "03_Knowledge/Topics", "03_Knowledge/Projects", "03_Knowledge/Wiki", "04_Content_Packages", "90_Assets", "99_System/indexes", "99_System/schemas", "99_System/artifact-revisions", "99_System/logs"]) {
      await this.store.ensureDir(dir);
    }
    await this.rebuildIndexesAndRecover();
  }

  private async saveIndexes(): Promise<void> {
    await this.store.writeJson(CONVERSATION_INDEX_PATH, this.conversationIndex);
    await this.store.writeJson(CAPTURE_INDEX_PATH, this.captureIndex);
    await this.store.writeJson(ANNOTATION_INDEX_PATH, this.annotationIndex);
    await this.store.writeJson(ARTIFACT_INDEX_PATH, this.artifactIndex);
  }

  async rebuildIndexesAndRecover(): Promise<void> {
    this.conversationIndex = {};
    this.captureIndex = {};
    this.annotationIndex = {};
    this.artifactIndex = {};

    const manifestFiles = await this.store.walkFiles(CONV_ROOT, "/manifest.json", 20000);
    for (const manifestPath of manifestFiles) {
      const folder = manifestPath.slice(0, -"/manifest.json".length);
      let manifest: any = null;
      try { manifest = await this.store.readJson<any>(manifestPath); } catch { manifest = null; }
      const revisionsDir = `${folder}/revisions`;
      const revisionFiles = (await this.store.list(revisionsDir)).files
        .map((f) => this.store.child(revisionsDir, f))
        .filter((f) => /\d{4}\.json$/.test(f))
        .sort();
      if (revisionFiles.length) {
        let latest: any = null;
        let latestFile = "";
        for (const candidate of [...revisionFiles].reverse()) {
          try { latest = await this.store.readJson<any>(candidate); latestFile = candidate; if (latest) break; } catch { /* try an earlier immutable revision */ }
        }
        if (latest) {
          const rev = latest.revision ?? Number(latestFile.match(/(\d{4})\.json$/)?.[1] || 1);
          const pointerMissing = !manifest?.latest_revision || !await this.store.adapter.exists(`${revisionsDir}/${revisionName(manifest.latest_revision)}`);
          const manifestMismatch = manifest?.conversation_id !== latest.conversation_id || manifest?.capture_key !== latest.capture_key;
          if (!manifest || pointerMissing || manifestMismatch || manifest.latest_revision !== rev) {
            manifest = this.manifestFromSnapshot(latest, folder, revisionFiles.filter((f) => Number(f.match(/(\d{4})\.json$/)?.[1] || 0) <= rev), rev, manifest?.created_at);
            await this.store.writeJson(manifestPath, manifest);
          }
          const projectionPath = `${folder}/conversation.md`;
          let projectionCurrent = false;
          try {
            const projection = await this.store.readText(projectionPath);
            projectionCurrent = !!projection && projection.includes(`latest_revision: ${manifest.latest_revision}`);
          } catch { projectionCurrent = false; }
          if (!projectionCurrent) {
            try { await this.store.writeText(projectionPath, this.projectConversation(latest, rev)); } catch { /* raw revision remains authoritative */ }
          }
        }
      }
      if (manifest?.conversation_id && manifest?.latest_revision && await this.store.adapter.exists(`${folder}/revisions/${revisionName(manifest.latest_revision)}`)) this.addConversationManifest(manifest, manifestPath);
    }

    // Recover orphaned conversation folders where revision write succeeded but the manifest write did not.
    for (const folder of await this.store.walkDirs(CONV_ROOT, 20000)) {
      const revisionsDir = `${folder}/revisions`;
      if (!(await this.store.adapter.exists(revisionsDir))) continue;
      const revisionFiles = (await this.store.list(revisionsDir)).files
        .map((f) => this.store.child(revisionsDir, f))
        .filter((f) => /\d{4}\.json$/.test(f)).sort();
      if (!revisionFiles.length) continue;
      const manifestPath = `${folder}/manifest.json`;
      if (await this.store.adapter.exists(manifestPath)) continue;
      let latest: any = null;
      let latestPath = "";
      for (const candidate of [...revisionFiles].reverse()) {
        try { latest = await this.store.readJson<any>(candidate); latestPath = candidate; if (latest) break; } catch { /* skip corrupted revision and try earlier immutable source */ }
      }
      if (!latest?.conversation_id || !latest?.capture_key) continue;
      const revision = latest.revision || Number(latestPath.match(/(\d{4})\.json$/)?.[1] || 1);
      const recovered = this.manifestFromSnapshot(latest, folder, revisionFiles, revision);
      await this.store.writeJson(manifestPath, recovered);
      this.addConversationManifest(recovered, manifestPath);
      try { await this.store.writeText(`${folder}/conversation.md`, this.projectConversation(latest, revision)); } catch { /* projection is rebuildable */ }
    }

    for (const annotationPath of await this.store.walkFiles(ANNOTATION_ROOT, ".json", 20000)) {
      if (annotationPath.includes(".revisions/")) continue;
      try {
        const annotation = await this.store.readJson<any>(annotationPath);
        if (annotation?.annotation_id) this.annotationIndex[annotation.annotation_id] = annotationPath;
      } catch { /* malformed individual annotation does not block the rest of the Vault */ }
    }

    const artifactRecords = await this.store.walkFiles("99_System/artifact-revisions", ".json", 20000);
    for (const path of artifactRecords) {
      let record: any = null;
      try { record = await this.store.readJson<any>(path); } catch { continue; }
      if (!record?.artifact_id || !record?.version || !ARTIFACT_TYPES.includes(record.artifact_type)) continue;
      try { safeId(record.artifact_id, "art", "artifact_id"); safeId(record.task_id, "task", "task_id"); } catch { continue; }
      const existing = this.artifactIndex[record.artifact_id];
      if (!existing || record.version > existing.version) this.artifactIndex[record.artifact_id] = this.artifactIndexEntry(record);
    }
    // Markdown Artifact frontmatter is also a rebuild source, as defined by the P1 design.
    const artifactMarkdownFiles: string[] = [];
    for (const dir of ["02_Thinking_Dossiers", "03_Knowledge", "04_Content_Packages"]) {
      artifactMarkdownFiles.push(...await this.store.walkFiles(dir, ".md", 20000));
    }
    for (const path of artifactMarkdownFiles) {
      try {
        const markdown = await this.store.readText(path);
        if (!markdown) continue;
        const record = this.parseArtifactProjection(path, markdown);
        if (!record) continue;
        const existing = this.artifactIndex[record.artifact_id];
        if (!existing || record.version > existing.version) {
          const revDir = `${ARTIFACT_ROOT}/${record.artifact_id}`;
          const revisionPath = `${revDir}/${versionName(record.version)}`;
          await this.store.ensureDir(revDir);
          if (!await this.store.adapter.exists(revisionPath)) await this.store.writeJson(revisionPath, record, true);
          this.artifactIndex[record.artifact_id] = this.artifactIndexEntry(record);
        }
      } catch { /* ignore one malformed or manually edited Artifact projection */ }
    }
    for (const entry of Object.values(this.artifactIndex) as any[]) {
      try {
        const record = await this.store.readJson<any>(`${ARTIFACT_ROOT}/${entry.artifact_id}/${versionName(entry.version)}`);
        if (!record?.content_path || !ARTIFACT_TYPES.includes(record.artifact_type)) continue;
        if (REVISION_ONLY_ARTIFACT_TYPES.has(record.artifact_type)) continue;
        record.content_path = this.expectedArtifactPath(record);
        const existingProjection = await this.store.readText(record.content_path);
        const projectionCurrent = record.format === "json"
          ? existingProjection === record.content
          : !!existingProjection && existingProjection.includes(`version: ${record.version}`);
        if (!projectionCurrent) await this.store.writeText(record.content_path, this.renderArtifact(record));
      } catch { /* an unavailable projection never invalidates its immutable JSON revision */ }
    }
    await this.saveIndexes();
  }

  private manifestFromSnapshot(snapshot: any, folder: string, revisionFiles: string[], revision: number, createdAt?: string): any {
    return {
      schema_version: "1.0.0",
      conversation_id: snapshot.conversation_id,
      capture_key: snapshot.capture_key,
      platform: snapshot.platform,
      title: snapshot.title,
      latest_revision: revision,
      capture_status: snapshot.capture_status,
      captured_at: snapshot.captured_at,
      tags: snapshot.tags || [],
      revision_paths: revisionFiles.map((f) => f.slice(folder.length + 1)),
      created_at: createdAt || snapshot.captured_at || isoNow(),
      updated_at: isoNow()
    };
  }

  private addConversationManifest(manifest: any, manifestPath: string): void {
    this.conversationIndex[manifest.conversation_id] = {
      conversation_id: manifest.conversation_id,
      capture_key: manifest.capture_key,
      platform: manifest.platform,
      title: manifest.title,
      captured_at: manifest.captured_at || manifest.updated_at || manifest.created_at,
      capture_status: manifest.capture_status,
      latest_revision: manifest.latest_revision,
      manifest_path: manifestPath,
      markdown_path: manifestPath.replace(/manifest\.json$/, "conversation.md"),
      tags: manifest.tags || []
    };
    this.captureIndex[manifest.capture_key] = manifest.conversation_id;
  }

  private conversationFolder(snapshot: any): string {
    return joinPath(CONV_ROOT, relativeMonth(snapshot.captured_at), safeId(snapshot.conversation_id, "conv", "conversation_id"));
  }

  private projectConversation(snapshot: any, revision: number): string {
    const lines: string[] = [
      "---", "kind: conversation", `conversation_id: ${safeYaml(snapshot.conversation_id)}`,
      `platform: ${safeYaml(snapshot.platform)}`, `capture_status: ${safeYaml(snapshot.capture_status)}`,
      `latest_revision: ${revision}`, `created_at: ${safeYaml(snapshot.captured_at)}`,
      "tags:", "  - conversation", ...((snapshot.tags || []).map((t: string) => `  - ${safeYaml(t)}`)), "---", "",
      `# ${String(snapshot.title).replace(/[\r\n]+/g, " ")}`, "", `- Platform: ${snapshot.platform}`, `- Captured: ${snapshot.captured_at}`,
      `- Capture status: **${snapshot.capture_status}**`, `- Revision: ${revision}`, ""
    ];
    for (const message of snapshot.messages || []) {
      lines.push(`## ${String(message.role || "unknown").toUpperCase()} · ${message.message_id}`, "");
      for (const block of message.content_blocks || []) lines.push(blockToMarkdown(block), "");
      lines.push("");
    }
    if (snapshot.events?.length) {
      const json = JSON.stringify(snapshot.events, null, 2); const fence = markdownFence(json);
      lines.push("## Visible events", "", `${fence}json`, json, fence, "");
    }
    if (snapshot.attachments?.length) {
      const json = JSON.stringify(snapshot.attachments, null, 2); const fence = markdownFence(json);
      lines.push("## Attachments", "", `${fence}json`, json, fence, "");
    }
    return lines.join("\n");
  }

  async finalizeCapture(raw: any): Promise<any> {
    const snapshot = validateConversation(raw);
    const key = snapshot.capture_key;
    return this.queue.run(key, async () => {
      const canonical = { ...snapshot };
      delete (canonical as any).revision;
      const hash = await canonicalHash(canonical);
      const existingId = this.captureIndex[key];
      if (existingId && existingId !== snapshot.conversation_id) throw new BridgeError("IDEMPOTENCY_CONFLICT", "capture_key is already bound to another conversation_id.", 409);
      if (existingId) {
        const existing = this.conversationIndex[existingId];
        const folder = existing.manifest_path.replace(/\/manifest\.json$/, "");
        const manifest = await this.store.readJson<any>(existing.manifest_path);
        const currentPath = `${folder}/revisions/${revisionName(manifest.latest_revision)}`;
        const current = await this.store.readJson<any>(currentPath);
        if (current?.content_hash === hash) {
          return { conversation_id: existingId, revision: manifest.latest_revision, content_hash: hash, capture_status: manifest.capture_status, idempotent_replay: true, manifest_path: existing.manifest_path, markdown_path: existing.markdown_path };
        }
        return this.writeNewRevision(snapshot, hash, folder, manifest);
      }
      if (this.conversationIndex[snapshot.conversation_id]) throw new BridgeError("IDEMPOTENCY_CONFLICT", "conversation_id already exists under a different capture_key.", 409);
      return this.writeNewRevision(snapshot, hash, this.conversationFolder(snapshot), null);
    });
  }

  private async writeNewRevision(snapshot: any, hash: string, folder: string, previousManifest: any): Promise<any> {
    const revisionsDir = `${folder}/revisions`;
    await this.store.ensureDir(revisionsDir);
    const revision = (previousManifest?.latest_revision || 0) + 1;
    const revisionPath = `${revisionsDir}/${revisionName(revision)}`;
    const stored = { ...snapshot, revision, content_hash: hash, saved_at: isoNow() };
    await this.store.writeJson(revisionPath, stored, true);
    const revisionPaths = [...(previousManifest?.revision_paths || []), `revisions/${revisionName(revision)}`];
    const manifest = this.manifestFromSnapshot(snapshot, folder, revisionPaths.map((p) => `${folder}/${p}`), revision, previousManifest?.created_at);
    manifest.revision_paths = revisionPaths;
    manifest.updated_at = isoNow();
    const manifestPath = `${folder}/manifest.json`;
    try { await this.store.writeJson(manifestPath, manifest); }
    catch (error) {
      try { await this.rebuildIndexesAndRecover(); } catch { /* keep original write error */ }
      throw new BridgeError("VAULT_WRITE_FAILED", "The immutable revision was written, but the manifest update failed; Bridge recovery will retry on next load.", 500, true);
    }
    this.addConversationManifest(manifest, manifestPath);
    await this.saveIndexes();
    let projectionStatus = "written";
    try { await this.store.writeText(`${folder}/conversation.md`, this.projectConversation(stored, revision)); }
    catch { projectionStatus = "pending_recovery"; }
    return { conversation_id: snapshot.conversation_id, revision, content_hash: hash, capture_status: snapshot.capture_status, idempotent_replay: false, manifest_path: manifestPath, markdown_path: `${folder}/conversation.md`, projection_status: projectionStatus };
  }

  async getCaptureStatus(input: { conversation_id?: string; capture_key?: string }): Promise<any> {
    if (!!input.conversation_id === !!input.capture_key) throw new BridgeError("INVALID_PAYLOAD", "Provide exactly one of conversation_id or capture_key.");
    const id = input.conversation_id || (input.capture_key ? this.captureIndex[input.capture_key] : undefined);
    if (!id || !this.conversationIndex[id]) throw new BridgeError("CONVERSATION_NOT_FOUND", "Conversation not found.", 404);
    const item = this.conversationIndex[id];
    const manifest = await this.store.readJson<any>(item.manifest_path);
    const folder = item.manifest_path.replace(/\/manifest\.json$/, "");
    const latest = await this.store.readJson<any>(`${folder}/revisions/${revisionName(manifest.latest_revision)}`);
    return { capture_id: id, conversation_id: id, capture_key: item.capture_key, capture_status: manifest?.capture_status, revision: manifest?.latest_revision, content_hash: latest?.content_hash || null, updated_at: manifest?.updated_at, error_code: null };
  }

  async getConversation(input: any): Promise<any> {
    const id = safeId(input.conversation_id, "conv", "conversation_id");
    const index = this.conversationIndex[id];
    if (!index) throw new BridgeError("CONVERSATION_NOT_FOUND", "Conversation not found.", 404);
    const manifest = await this.store.readJson<any>(index.manifest_path);
    const revision = input.revision === undefined ? manifest.latest_revision : clampInt(input.revision, manifest.latest_revision, 1, manifest.latest_revision);
    const folder = index.manifest_path.replace(/\/manifest\.json$/, "");
    const record = await this.store.readJson<any>(`${folder}/revisions/${revisionName(revision)}`);
    if (!record) throw new BridgeError("CONVERSATION_NOT_FOUND", "Requested conversation revision not found.", 404);
    const pageSize = clampInt(input.page_size, 100, 1, 100);
    const page = cursorSlice(record.messages || [], input.cursor, pageSize);
    const messages = page.items.map((m: any) => {
      if (input.include_raw_provider_fields) return m;
      const { provider_raw, ...rest } = m;
      return rest;
    });
    return { conversation: { ...record, messages: undefined }, messages, revision, meta: { next_cursor: page.next_cursor, total_messages: record.messages?.length || 0 } };
  }

  async getConversationMaterials(input: any): Promise<any> {
    const id = safeId(input.conversation_id, "conv", "conversation_id");
    const index = this.conversationIndex[id];
    if (!index) throw new BridgeError("CONVERSATION_NOT_FOUND", "Conversation not found.", 404);
    const manifest = await this.store.readJson<any>(index.manifest_path);
    const folder = index.manifest_path.replace(/\/manifest\.json$/, "");
    const record = await this.store.readJson<any>(`${folder}/revisions/${revisionName(manifest.latest_revision)}`);
    const annotations: any[] = [];
    if (input.include_annotations !== false) {
      for (const path of await this.store.walkFiles(`${ANNOTATION_ROOT}/${id}`, ".json", 5000)) {
        if (path.includes(".revisions/")) continue;
        const a = await this.store.readJson<any>(path);
        if (a) annotations.push(a);
      }
    }
    const messageLimit = clampInt(input.message_limit, 100, 1, 500);
    const attachmentMetadata: any[] = [];
    if (input.include_attachment_metadata !== false) {
      for (const path of await this.store.walkFiles(`90_Assets/${id}`, ".metadata.json", 1000)) {
        try { const metadata = await this.store.readJson<any>(path); if (metadata) attachmentMetadata.push(metadata); } catch { /* ignore one corrupt sidecar */ }
      }
    }
    return {
      conversation: { conversation_id: id, title: record.title, platform: record.platform, captured_at: record.captured_at, capture_status: record.capture_status, coverage: record.coverage, revision: record.revision },
      messages: (record.messages || []).slice(0, messageLimit).map((m: any) => {
        if (input.include_raw_provider_fields) return m;
        const { provider_raw, ...rest } = m;
        return rest;
      }),
      annotations,
      events: input.include_events === false ? [] : (record.events || []),
      attachments: input.include_attachment_metadata === false ? [] : [...(record.attachments || []), ...attachmentMetadata],
      related_artifacts: Object.values(this.artifactIndex).filter((a: any) => (a.source_ids || []).includes(id)).map((a: any) => a.artifact_id),
      truncated: (record.messages || []).length > messageLimit
    };
  }

  async saveAnnotation(raw: any): Promise<any> {
    const annotation = validateAnnotation(raw);
    const conv = this.conversationIndex[annotation.conversation_id];
    if (!conv) throw new BridgeError("CONVERSATION_NOT_FOUND", "Conversation not found.", 404);
    const folder = conv.manifest_path.replace(/\/manifest\.json$/, "");
    const manifest = await this.store.readJson<any>(conv.manifest_path);
    const latest = await this.store.readJson<any>(`${folder}/revisions/${revisionName(manifest.latest_revision)}`);
    if (!(latest.messages || []).some((m: any) => m.message_id === annotation.message_id)) throw new BridgeError("SOURCE_REFERENCE_INVALID", "message_id does not exist in the referenced conversation.", 422);
    const dir = `${ANNOTATION_ROOT}/${annotation.conversation_id}`;
    await this.store.ensureDir(dir);
    const path = `${dir}/${annotation.annotation_id}.json`;
    const existing = await this.store.readJson<any>(path);
    const revision = (existing?.revision || 0) + 1;
    if (existing?.created_at) annotation.created_at = existing.created_at;
    annotation.revision = revision;
    if (existing) {
      const historyDir = `${dir}/${annotation.annotation_id}.revisions`;
      await this.store.ensureDir(historyDir);
      await this.store.writeJson(`${historyDir}/${revisionName(revision)}`, existing, true);
    }
    await this.store.writeJson(path, annotation);
    this.annotationIndex[annotation.annotation_id] = path;
    await this.store.writeJson(ANNOTATION_INDEX_PATH, this.annotationIndex);
    return { annotation_id: annotation.annotation_id, conversation_id: annotation.conversation_id, status: "saved", revision, vault_path: path };
  }

  async saveAttachmentMetadata(attachmentIdRaw: string, raw: any): Promise<any> {
    const attachmentId = safeId(attachmentIdRaw, "att", "attachment_id");
    if (!isObject(raw)) throw new BridgeError("INVALID_PAYLOAD", "Attachment metadata must be an object.");
    const conversationId = safeId(raw.conversation_id, "conv", "conversation_id");
    const conv = this.conversationIndex[conversationId];
    if (!conv) throw new BridgeError("CONVERSATION_NOT_FOUND", "Conversation not found.", 404);
    if (raw.message_id) {
      const folder = conv.manifest_path.replace(/\/manifest\.json$/, "");
      const manifest = await this.store.readJson<any>(conv.manifest_path);
      const latest = await this.store.readJson<any>(`${folder}/revisions/${revisionName(manifest.latest_revision)}`);
      if (!(latest.messages || []).some((m: any) => m.message_id === raw.message_id)) throw new BridgeError("SOURCE_REFERENCE_INVALID", "message_id does not exist in the referenced conversation.", 422);
    }
    const metadata = {
      attachment_id: attachmentId,
      conversation_id: conversationId,
      message_id: raw.message_id ? safeId(raw.message_id, "msg", "message_id") : null,
      filename: typeof raw.filename === "string" ? raw.filename.slice(0, 300) : "attachment",
      mime_type: typeof raw.mime_type === "string" ? raw.mime_type.slice(0, 150) : "application/octet-stream",
      size_bytes: Number.isFinite(raw.size_bytes) ? Math.max(0, Number(raw.size_bytes)) : null,
      sha256: typeof raw.sha256 === "string" ? raw.sha256 : null,
      vault_relative_path: null,
      metadata_path: `90_Assets/${conversationId}/${attachmentId}.metadata.json`,
      source_url: typeof raw.source_url === "string" ? raw.source_url : null,
      download_status: "metadata_only_p1",
      failure_reason: "Binary attachment transfer is deferred to P2.",
      created_at: isoNow()
    };
    const path = `90_Assets/${conversationId}/${attachmentId}.metadata.json`;
    await this.store.writeJson(path, metadata);
    return { attachment_id: attachmentId, conversation_id: conversationId, status: "metadata_saved_binary_upload_deferred", vault_path: path };
  }

  private async validateSources(sourceIds: string[], attribution: any[]): Promise<void> {
    const external = new Set(attribution.filter((a) => isObject(a) && (a.source_type === "external" || a.attribution === "external")).map((a) => a.source_id));
    for (const id of sourceIds) {
      if (id.startsWith("external:")) { if (!external.has(id)) throw new BridgeError("SOURCE_REFERENCE_INVALID", `External source ${id} must be explicitly marked external.`, 422); continue; }
      if (id.startsWith("conv_") && this.conversationIndex[id]) continue;
      if (id.startsWith("ann_") && this.annotationIndex[id]) continue;
      if (id.startsWith("art_") && this.artifactIndex[id]) continue;
      throw new BridgeError("SOURCE_REFERENCE_INVALID", `Unknown source reference: ${id}`, 422);
    }
  }

  private artifactFolder(type: string, id: string, taskId: string): string {
    if (type === "thinking_dossier") return "02_Thinking_Dossiers";
    if (type === "knowledge_item") return "03_Knowledge/Topics";
    if (type === "content_package") return `04_Content_Packages/${taskId}/writing`;
    if (type === "knowledge_context") return "03_Knowledge/Projects";
    return `04_Content_Packages/${taskId}/${type}`;
  }

  private expectedArtifactPath(record: any): string {
    const artifactId = safeId(record.artifact_id, "art", "artifact_id");
    const taskId = safeId(record.task_id, "task", "task_id");
    if (!ARTIFACT_TYPES.includes(record.artifact_type)) throw new BridgeError("INVALID_PAYLOAD", "Unknown artifact_type.");
    const ext = record.format === "json" ? "json" : "md";
    return `${this.artifactFolder(record.artifact_type, artifactId, taskId)}/${artifactId}.${ext}`;
  }

  private artifactIndexEntry(record: any): any {
    return { artifact_id: record.artifact_id, artifact_type: record.artifact_type, title: record.title, task_id: record.task_id, source_ids: record.source_ids, project_id: record.project_id, tags: record.tags, version: record.version, ...this.artifactLocations(record), content_hash: record.content_hash, updated_at: record.updated_at, snippet: snippet(record.content || "") };
  }

  private artifactLocations(record: any): { revision_path: string; content_path: string | null } {
    return {
      revision_path: `${ARTIFACT_ROOT}/${record.artifact_id}/${versionName(record.version)}`,
      content_path: REVISION_ONLY_ARTIFACT_TYPES.has(record.artifact_type) ? null : this.expectedArtifactPath(record)
    };
  }

  private parseArtifactProjection(path: string, markdown: string): any | null {
    if (!markdown.startsWith("---\n")) return null;
    const end = markdown.indexOf("\n---\n", 4);
    if (end < 0) return null;
    const frontmatter = markdown.slice(4, end).split(/\r?\n/);
    const scalar: Record<string, any> = {};
    const arrays: Record<string, string[]> = { source_ids: [], tags: [] };
    let activeArray: string | null = null;
    for (const line of frontmatter) {
      const listItem = /^  - (.+)$/.exec(line);
      if (listItem && activeArray) {
        try { arrays[activeArray].push(JSON.parse(listItem[1])); } catch { arrays[activeArray].push(listItem[1].replace(/^['"]|['"]$/g, "")); }
        continue;
      }
      const match = /^([A-Za-z0-9_]+):(?:\s(.*))?$/.exec(line);
      if (!match) { activeArray = null; continue; }
      const key = match[1]; const raw = match[2] ?? "";
      if (key === "source_ids" || key === "tags") { activeArray = key; continue; }
      activeArray = null;
      try { scalar[key] = JSON.parse(raw); } catch { scalar[key] = raw; }
    }
    if (scalar.kind !== "artifact" || typeof scalar.artifact_id !== "string" || typeof scalar.artifact_type !== "string" || typeof scalar.task_id !== "string") return null;
    if (!(ARTIFACT_TYPES as readonly string[]).includes(scalar.artifact_type)) return null;
    safeId(scalar.artifact_id, "art", "artifact_id"); safeId(scalar.task_id, "task", "task_id");
    const expectedPath = this.expectedArtifactPath({ artifact_id: scalar.artifact_id, artifact_type: scalar.artifact_type, task_id: scalar.task_id, format: "markdown" });
    if (path !== expectedPath) return null;
    const body = markdown.slice(end + 5).replace(/^\r?\n/, "");
    const content = body.replace(/^# [^\r\n]*\r?\n\r?\n/, "");
    return {
      artifact_id: scalar.artifact_id, artifact_type: scalar.artifact_type, title: scalar.title || "Untitled", task_id: scalar.task_id,
      source_ids: arrays.source_ids, source_attribution: Array.isArray(scalar.source_attribution) ? scalar.source_attribution : [],
      project_id: scalar.project_id ?? null, tags: arrays.tags, version: Number(scalar.version || 1), status: scalar.status || "draft",
      format: "markdown", content_path: expectedPath, content_hash: scalar.content_hash || "", content,
      created_by: scalar.created_by || "frontmatter_recovery", created_at: scalar.created_at || isoNow(), updated_at: scalar.updated_at || scalar.created_at || isoNow()
    };
  }

  private renderArtifact(record: any): string {
    if (record.format === "json") return record.content;
    return [
      "---", "kind: artifact", `artifact_id: ${safeYaml(record.artifact_id)}`, `artifact_type: ${safeYaml(record.artifact_type)}`,
      `title: ${safeYaml(record.title)}`, `task_id: ${safeYaml(record.task_id)}`, `version: ${record.version}`,
      `status: ${safeYaml(record.status || "draft")}`, `format: ${safeYaml(record.format)}`,
      `content_hash: ${safeYaml(record.content_hash)}`, `project_id: ${safeYaml(record.project_id)}`,
      `source_attribution: ${safeYaml(record.source_attribution || [])}`, `created_by: ${safeYaml(record.created_by || "codex_or_local_mcp")}`,
      `created_at: ${safeYaml(record.created_at)}`, `updated_at: ${safeYaml(record.updated_at || record.created_at)}`,
      "source_ids:", yamlList(record.source_ids || []), "tags:", yamlList(record.tags || []), "---", "",
      `# ${String(record.title || "Untitled").replace(/[\r\n]+/g, " ")}`, "", record.content
    ].join("\n");
  }

  private async persistArtifact(record: any): Promise<any> {
    // Preserve the on-disk revision schema and legacy path for older readers.
    record.content_path = this.expectedArtifactPath(record);
    const revDir = `${ARTIFACT_ROOT}/${record.artifact_id}`;
    await this.store.ensureDir(revDir);
    const locations = this.artifactLocations(record);
    await this.store.writeJson(locations.revision_path, record, true);
    this.artifactIndex[record.artifact_id] = this.artifactIndexEntry(record);
    await this.store.writeJson(ARTIFACT_INDEX_PATH, this.artifactIndex);
    let projectionStatus = "disabled";
    if (locations.content_path) {
      try {
        await this.store.writeText(locations.content_path, this.renderArtifact(record));
        projectionStatus = "written";
      } catch { projectionStatus = "pending_recovery"; }
    }
    return { artifact_id: record.artifact_id, version: record.version, ...locations, content_hash: record.content_hash, source_ids: record.source_ids, created_at: record.created_at, projection_status: projectionStatus };
  }

  async saveArtifact(raw: any): Promise<any> {
    const input = validateArtifactInput(raw);
    await this.validateSources(input.source_ids, input.source_attribution);
    const id = newId("art");
    const createdAt = isoNow();
    const folder = this.artifactFolder(input.artifact_type, id, input.task_id);
    const ext = input.format === "json" ? "json" : "md";
    const contentPath = `${folder}/${id}.${ext}`;
    const record = {
      artifact_id: id, artifact_type: input.artifact_type, title: input.title, task_id: input.task_id,
      source_ids: input.source_ids, source_attribution: input.source_attribution, project_id: input.project_id,
      tags: input.tags, version: 1, status: "draft", format: input.format, content_path: contentPath,
      content_hash: await canonicalHash(input.content), content: input.content, created_by: "codex_or_local_mcp", created_at: createdAt, updated_at: createdAt
    };
    return this.persistArtifact(record);
  }

  private async readArtifactRecord(id: string, requestedVersion?: unknown): Promise<any> {
    const index = this.artifactIndex[id];
    if (!index) throw new BridgeError("ARTIFACT_NOT_FOUND", "Artifact not found.", 404);
    const version = clampInt(requestedVersion, index.version, 1, index.version);
    const record = await this.store.readJson<any>(`${ARTIFACT_ROOT}/${id}/${versionName(version)}`);
    if (!record) throw new BridgeError("ARTIFACT_NOT_FOUND", "Artifact version not found.", 404);
    return record;
  }

  async getArtifact(input: any): Promise<any> {
    const record = await this.readArtifactRecord(safeId(input.artifact_id, "art", "artifact_id"), input.version);
    const { content, ...metadata } = record;
    const maxChars = clampInt(input.max_chars, 50000, 1000, 200000);
    const contentText = String(content || "");
    return { ...metadata, ...this.artifactLocations(record), content: contentText.slice(0, maxChars), content_truncated: contentText.length > maxChars, total_content_chars: contentText.length };
  }

  async linkArtifactSources(input: any): Promise<any> {
    const id = safeId(input.artifact_id, "art", "artifact_id");
    const sourceIds = Array.isArray(input.source_ids) ? input.source_ids.map((x: any) => String(x)) : [];
    if (!Array.isArray(input.source_attribution)) throw new BridgeError("INVALID_PAYLOAD", "source_attribution must be an array.");
    const attribution = input.source_attribution;
    for (const item of attribution) {
      if (!isObject(item) || typeof item.source_id !== "string" || !sourceIds.includes(item.source_id)) throw new BridgeError("INVALID_PAYLOAD", "Each source_attribution entry must reference a supplied source_id.");
    }
    await this.validateSources(sourceIds, attribution);
    return this.queue.run(id, async () => {
      const current = await this.readArtifactRecord(id);
      const merged = Array.from(new Set([...(current.source_ids || []), ...sourceIds]));
      const record = { ...current, source_ids: merged, source_attribution: [...(current.source_attribution || []), ...attribution], version: current.version + 1, updated_at: isoNow() };
      record.content_hash = await canonicalHash({ content: record.content, source_ids: record.source_ids, source_attribution: record.source_attribution });
      return this.persistArtifact(record);
    });
  }

  async searchConversations(input: any): Promise<any> {
    const query = String(input.query || "").toLowerCase();
    let items = Object.values(this.conversationIndex).filter((item: any) => {
      if (input.platform && item.platform !== input.platform) return false;
      if (input.capture_status && item.capture_status !== input.capture_status) return false;
      if (input.from && item.captured_at < input.from) return false;
      if (input.to && item.captured_at > input.to) return false;
      if (Array.isArray(input.tags) && input.tags.length && !input.tags.every((t: string) => (item.tags || []).includes(t))) return false;
      return !query || `${item.title} ${item.platform} ${item.conversation_id}`.toLowerCase().includes(query);
    }).sort((a: any, b: any) => String(b.captured_at).localeCompare(String(a.captured_at)));
    const page = cursorSlice(items, input.cursor, clampInt(input.limit, 10, 1, 20));
    const enriched = await Promise.all(page.items.map(async (item: any) => {
      const manifest = await this.store.readJson<any>(item.manifest_path);
      const folder = item.manifest_path.replace(/\/manifest\.json$/, "");
      const revision = await this.store.readJson<any>(`${folder}/revisions/${revisionName(manifest.latest_revision)}`);
      return { conversation_id: item.conversation_id, title: item.title, platform: item.platform, captured_at: item.captured_at, capture_status: item.capture_status, message_count: revision?.messages?.length || 0, annotation_count: Object.keys(this.annotationIndex).filter((id) => this.annotationIndex[id].includes(`/${item.conversation_id}/`)).length, snippet: snippet((revision?.messages || []).map((m: any) => m.raw_text || "").join(" "), query) };
    }));
    return { items: enriched, next_cursor: page.next_cursor };
  }

  async searchKnowledge(input: any): Promise<any> {
    const query = String(input.query || "").toLowerCase();
    const items = Object.values(this.artifactIndex).filter((item: any) => {
      if (input.artifact_type && item.artifact_type !== input.artifact_type) return false;
      if (input.project_id && item.project_id !== input.project_id) return false;
      if (Array.isArray(input.tags) && input.tags.length && !input.tags.every((t: string) => (item.tags || []).includes(t))) return false;
      return !query || `${item.title} ${item.snippet} ${item.artifact_type}`.toLowerCase().includes(query);
    }).sort((a: any, b: any) => String(b.updated_at).localeCompare(String(a.updated_at)));
    const page = cursorSlice(items, input.cursor, clampInt(input.limit, 10, 1, 20));
    return { items: page.items, next_cursor: page.next_cursor };
  }
}
