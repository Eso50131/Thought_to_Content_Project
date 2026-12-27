import { BridgeError, isObject, requiredString, safeId, stripSecrets } from "./util";

export const PLATFORMS = ["chatgpt", "claude", "gemini", "deepseek", "doubao", "other"] as const;
export const CAPTURE_STATUSES = ["complete_as_visible", "partial", "failed"] as const;
export const COVERAGE_STATUSES = ["complete", "partial", "not_supported", "failed"] as const;
export const ANNOTATION_TYPES = ["must_keep", "agree", "disagree", "follow_up", "note", "exclude", "tag"] as const;
export const ARTIFACT_TYPES = [
  "conversation_summary", "thinking_dossier", "knowledge_context", "knowledge_item", "analysis_report",
  "content_plan", "content_draft", "visual_asset", "content_package", "audit_report", "publishing_record"
] as const;

function enumValue<T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== "string" || !values.includes(value)) throw new BridgeError("INVALID_PAYLOAD", `${field} must be one of: ${values.join(", ")}.`);
  return value as T[number];
}

function validateMessage(message: any, index: number): any {
  if (!isObject(message)) throw new BridgeError("INVALID_PAYLOAD", `messages[${index}] must be an object.`);
  safeId(message.message_id, "msg", `messages[${index}].message_id`);
  enumValue(message.role, ["system", "user", "assistant", "tool", "unknown"] as const, `messages[${index}].role`);
  if (!Number.isInteger(message.sequence) || message.sequence < 0) throw new BridgeError("INVALID_PAYLOAD", `messages[${index}].sequence must be a non-negative integer.`);
  if (!Array.isArray(message.content_blocks)) throw new BridgeError("INVALID_PAYLOAD", `messages[${index}].content_blocks must be an array.`);
  if (message.content_blocks.length > 1000) throw new BridgeError("PAYLOAD_TOO_LARGE", `messages[${index}] contains too many content blocks.`, 413);
  for (const [j, block] of message.content_blocks.entries()) {
    if (!isObject(block) || typeof block.type !== "string") throw new BridgeError("INVALID_PAYLOAD", `messages[${index}].content_blocks[${j}] is invalid.`);
    if (typeof block.text === "string" && block.text.length > 1000000) throw new BridgeError("PAYLOAD_TOO_LARGE", "A content block is too large.", 413);
  }
  return {
    ...message,
    provider_raw: isObject(message.provider_raw) ? stripSecrets(message.provider_raw) : message.provider_raw ?? null,
    raw_text: typeof message.raw_text === "string" ? message.raw_text : message.content_blocks.map((b: any) => b.text || "").join("\n")
  };
}

export function validateConversation(input: any): any {
  if (!isObject(input)) throw new BridgeError("INVALID_PAYLOAD", "Conversation payload must be a JSON object.");
  if (input.schema_version !== "1.0.0") throw new BridgeError("SCHEMA_VERSION_UNSUPPORTED", "Only schema_version 1.0.0 is supported.");
  const conversationId = safeId(input.conversation_id, "conv", "conversation_id");
  const captureKey = safeId(input.capture_key, "cap", "capture_key");
  const platform = enumValue(input.platform, PLATFORMS, "platform");
  const title = requiredString(input.title, "title", 500);
  const capturedAt = requiredString(input.captured_at, "captured_at", 100);
  if (Number.isNaN(Date.parse(capturedAt))) throw new BridgeError("INVALID_PAYLOAD", "captured_at must be a valid ISO date.");
  const adapterVersion = requiredString(input.adapter_version, "adapter_version", 100);
  const captureStatus = enumValue(input.capture_status, CAPTURE_STATUSES, "capture_status");
  if (!isObject(input.coverage)) throw new BridgeError("INVALID_PAYLOAD", "coverage must be an object.");
  const coverage: Record<string, string> = {};
  for (const field of ["messages", "branches", "attachments", "citations", "tool_events"]) {
    coverage[field] = enumValue(input.coverage[field] ?? "not_supported", COVERAGE_STATUSES, `coverage.${field}`);
  }
  if (!Array.isArray(input.messages) || input.messages.length > 500) throw new BridgeError("INVALID_PAYLOAD", "messages must be an array with at most 500 entries.");
  const messages = input.messages.map(validateMessage);
  const messageIds = new Set<string>();
  for (const m of messages) {
    if (messageIds.has(m.message_id)) throw new BridgeError("INVALID_PAYLOAD", `Duplicate message_id: ${m.message_id}`);
    messageIds.add(m.message_id);
  }
  const events = Array.isArray(input.events) ? input.events.slice(0, 2000).map((e: any) => isObject(e) ? stripSecrets(e) : { value: String(e) }) : [];
  const attachments = Array.isArray(input.attachments) ? input.attachments.slice(0, 200).map((a: any, i: number) => {
    if (!isObject(a)) throw new BridgeError("INVALID_PAYLOAD", `attachments[${i}] must be an object.`);
    return stripSecrets(a);
  }) : [];
  return {
    schema_version: "1.0.0",
    conversation_id: conversationId,
    capture_key: captureKey,
    platform,
    provider_conversation_id: typeof input.provider_conversation_id === "string" ? input.provider_conversation_id : null,
    title,
    url: typeof input.url === "string" ? input.url : null,
    captured_at: new Date(capturedAt).toISOString(),
    adapter_version: adapterVersion,
    capture_status: captureStatus,
    coverage,
    messages,
    events,
    attachments,
    provider_metadata: isObject(input.provider_metadata) ? stripSecrets(input.provider_metadata) : {},
    tags: Array.isArray(input.tags) ? input.tags.filter((t: any) => typeof t === "string").slice(0, 50) : []
  };
}

export function validateAnnotation(input: any): any {
  if (!isObject(input) || input.schema_version !== "1.0.0") throw new BridgeError("INVALID_PAYLOAD", "Annotation payload must use schema_version 1.0.0.");
  const targetType = enumValue(input.target_type, ["message", "text_range"] as const, "target_type");
  const annotationType = enumValue(input.annotation_type, ANNOTATION_TYPES, "annotation_type");
  const createdAt = requiredString(input.created_at, "created_at", 100);
  if (Number.isNaN(Date.parse(createdAt))) throw new BridgeError("INVALID_PAYLOAD", "created_at must be a valid date.");
  if (targetType === "text_range" && typeof input.selected_text !== "string") throw new BridgeError("INVALID_PAYLOAD", "selected_text is required for text_range annotations.");
  return {
    schema_version: "1.0.0",
    annotation_id: safeId(input.annotation_id, "ann", "annotation_id"),
    conversation_id: safeId(input.conversation_id, "conv", "conversation_id"),
    target_type: targetType,
    message_id: safeId(input.message_id, "msg", "message_id"),
    annotation_type: annotationType,
    selected_text: typeof input.selected_text === "string" ? input.selected_text.slice(0, 100000) : null,
    prefix_text: typeof input.prefix_text === "string" ? input.prefix_text.slice(-500) : null,
    suffix_text: typeof input.suffix_text === "string" ? input.suffix_text.slice(0, 500) : null,
    start_offset: Number.isInteger(input.start_offset) ? input.start_offset : null,
    end_offset: Number.isInteger(input.end_offset) ? input.end_offset : null,
    quote_hash: typeof input.quote_hash === "string" ? input.quote_hash : null,
    note: typeof input.note === "string" ? input.note.slice(0, 20000) : null,
    tags: Array.isArray(input.tags) ? input.tags.filter((t: any) => typeof t === "string").slice(0, 50) : [],
    created_at: new Date(createdAt).toISOString(),
    updated_at: new Date().toISOString(),
    status: input.status === "retracted" ? "retracted" : "active"
  };
}

export function validateArtifactInput(input: any): any {
  if (!isObject(input)) throw new BridgeError("INVALID_PAYLOAD", "Artifact input must be an object.");
  const artifactType = enumValue(input.artifact_type, ARTIFACT_TYPES, "artifact_type");
  const format = enumValue(input.format, ["markdown", "json"] as const, "format");
  const sourceIds = Array.isArray(input.source_ids) ? input.source_ids.map((id: any, i: number) => requiredString(id, `source_ids[${i}]`, 300)) : null;
  if (!sourceIds || sourceIds.length > 100) throw new BridgeError("INVALID_PAYLOAD", "source_ids must be an array of at most 100 identifiers.");
  if (!Array.isArray(input.source_attribution) || input.source_attribution.length > 200) throw new BridgeError("INVALID_PAYLOAD", "source_attribution must be an array of at most 200 entries.");
  for (const [i, item] of input.source_attribution.entries()) {
    if (!isObject(item) || typeof item.source_id !== "string" || !sourceIds.includes(item.source_id)) throw new BridgeError("INVALID_PAYLOAD", `source_attribution[${i}] must reference one of source_ids.`);
  }
  return {
    artifact_type: artifactType,
    title: requiredString(input.title, "title", 500),
    task_id: safeId(input.task_id, "task", "task_id"),
    source_ids: Array.from(new Set(sourceIds)),
    source_attribution: input.source_attribution.slice(0, 200),
    content: requiredString(input.content, "content", 2_000_000),
    format,
    project_id: typeof input.project_id === "string" ? input.project_id : null,
    tags: Array.isArray(input.tags) ? input.tags.filter((t: any) => typeof t === "string").slice(0, 50) : []
  };
}

// Small Zod-v3-compatible schema nodes. Local REST API v3 wraps extension shapes in its
// own ZodObject and feeds these nodes to zod-to-json-schema; _def/typeName and _parse
// intentionally match the public Zod v3 surface used by that bridge. Manual service
// validators remain authoritative. Keep this isolated and covered by host smoke tests.
class MiniSchema {
  _def: any;
  constructor(def: any, readonly parseValue: (input: any) => { status: string; value?: any }) { this._def = def; }
  _parse(input: any): any {
    const result = this.parseValue(input.data);
    if (result.status === "aborted") {
      const common = input.parent?.common;
      if (common?.issues) common.issues.push({ code: "invalid_type", expected: this._def.typeName, received: typeof input.data, path: input.path || [], message: "Invalid input type." });
      return { status: "aborted" };
    }
    return { status: "valid", value: result.value };
  }
  optional(): MiniSchema {
    const inner = this;
    return new MiniSchema({ typeName: "ZodOptional", innerType: inner }, (v) => v === undefined ? { status: "valid", value: undefined } : inner.parseValue(v));
  }
  describe(description: string): this { this._def.description = description; return this; }
  isOptional(): boolean { return this._def.typeName === "ZodOptional"; }
}

export const mz = {
  string: () => new MiniSchema({ typeName: "ZodString", checks: [], coerce: false }, (v) => typeof v === "string" ? { status: "valid", value: v } : { status: "aborted" }),
  number: () => new MiniSchema({ typeName: "ZodNumber", checks: [], coerce: false }, (v) => typeof v === "number" && Number.isFinite(v) ? { status: "valid", value: v } : { status: "aborted" }),
  boolean: () => new MiniSchema({ typeName: "ZodBoolean", coerce: false }, (v) => typeof v === "boolean" ? { status: "valid", value: v } : { status: "aborted" }),
  any: () => new MiniSchema({ typeName: "ZodAny" }, (v) => ({ status: "valid", value: v })),
  // Advertise object items to MCP clients while retaining optional provenance fields.
  attribution: (): MiniSchema => {
    const fields = {
      source_id: mz.string(),
      source_type: mz.string().optional(),
      attribution: mz.string().optional(),
      user_stance: mz.string().optional(),
      claim_id: mz.string().optional(),
      claim: mz.string().optional()
    };
    return new MiniSchema({
      typeName: "ZodObject", shape: () => fields, unknownKeys: "passthrough",
      catchall: { _def: { typeName: "ZodNever" } }
    }, (entry) => {
      if (!isObject(entry) || typeof entry.source_id !== "string" || !entry.source_id.trim())
        return { status: "aborted" };
      for (const key of Object.keys(fields)) {
        if (entry[key] !== undefined && typeof entry[key] !== "string") return { status: "aborted" };
      }
      return { status: "valid", value: entry };
    });
  },
  array: (item: MiniSchema) => new MiniSchema({ typeName: "ZodArray", type: item, minLength: null, maxLength: null, exactLength: null }, (v) => {
    if (!Array.isArray(v)) return { status: "aborted" };
    const out: any[] = [];
    for (const itemValue of v) { const parsed = item.parseValue(itemValue); if (parsed.status === "aborted") return { status: "aborted" }; out.push(parsed.value); }
    return { status: "valid", value: out };
  }),
  enum: (values: string[]) => new MiniSchema({ typeName: "ZodEnum", values }, (v) => typeof v === "string" && values.includes(v) ? { status: "valid", value: v } : { status: "aborted" })
};
