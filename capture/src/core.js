export const PLATFORM = "chatgpt";
export const ADAPTER_VERSION = "chatgpt-adapter/0.1.2";
export const SCHEMA_VERSION = "1.0.0";
export const ANNOTATION_TYPES = Object.freeze(["must_keep", "agree", "disagree", "follow_up", "note", "exclude", "tag"]);

export function uuid(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export async function stableId(prefix, seed) {
  const bytes = new TextEncoder().encode(String(seed));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex.slice(0, 32)}`;
}

export function normalizeBaseUrl(value) {
  const url = new URL(String(value || "https://127.0.0.1:27124").trim());
  if (url.protocol !== "https:") throw new Error("Bridge 地址必须使用 HTTPS。");
  if (!(url.hostname === "127.0.0.1" || url.hostname === "localhost")) {
    throw new Error("本阶段仅允许连接本机 localhost / 127.0.0.1 Bridge。");
  }
  if (url.pathname !== "/") throw new Error("Bridge 地址只填写协议、主机和端口，不要附加 API 路径。");
  if (url.username || url.password || url.search || url.hash) throw new Error("Bridge 地址不能包含用户名、密码、查询参数或片段。");
  return url.toString().replace(/\/$/, "");
}

export function sanitizeUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (!(["http:", "https:"].includes(url.protocol))) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (/(cookie|authorization|token|api[_-]?key|password|secret|session)/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

export function detectChatGPTConversation(urlValue) {
  try {
    const url = new URL(urlValue);
    if (!(["chatgpt.com", "chat.openai.com"].includes(url.hostname))) return null;
    const match = url.pathname.match(/\/c\/([^/?#]+)/);
    if (!match) return { platform: PLATFORM, providerConversationId: null, url: url.href, ready: false };
    return { platform: PLATFORM, providerConversationId: decodeURIComponent(match[1]), url: url.href, ready: true };
  } catch { return null; }
}

export function providerKeyFor(meta) {
  const providerId = meta.providerConversationId || meta.url;
  if (!providerId) throw new Error("无法识别当前会话标识。");
  return `${meta.platform}:${providerId}`;
}

export function makeConversationRecord(meta, now = new Date().toISOString()) {
  const providerKey = providerKeyFor(meta);
  return {
    conversationId: uuid("conv"),
    captureKey: uuid("cap"),
    providerKey,
    platform: meta.platform,
    providerConversationId: meta.providerConversationId || null,
    title: String(meta.title || "未命名 ChatGPT 会话").slice(0, 500),
    url: sanitizeUrl(meta.url),
    createdAt: now,
    lastSeenAt: now,
    lastArchivedAt: null,
    lastArchivedRevision: 0,
    lastArchivedMessageIds: [],
    archiveStatus: "local_only"
  };
}

export async function makeMessageId(conversationId, providerMessageId, role, sequence, text) {
  const identity = providerMessageId
    ? `provider:${providerMessageId}`
    : `fallback:${conversationId}:${role}:${sequence}:${String(text || "").slice(0, 120)}`;
  return stableId("msg", `${conversationId}:${identity}`);
}

export async function quoteHash(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createAnnotation(input, now = new Date().toISOString()) {
  if (!ANNOTATION_TYPES.includes(input.annotationType)) throw new Error("不支持的标记类型。");
  if (!input.conversationId || !input.messageId) throw new Error("标记必须关联会话和消息。");
  const selectedText = input.selectedText == null ? null : String(input.selectedText);
  const targetType = selectedText ? "text_range" : "message";
  return {
    schema_version: SCHEMA_VERSION,
    annotation_id: uuid("ann"),
    conversation_id: input.conversationId,
    target_type: targetType,
    message_id: input.messageId,
    annotation_type: input.annotationType,
    selected_text: selectedText,
    prefix_text: input.prefixText ? String(input.prefixText).slice(-500) : null,
    suffix_text: input.suffixText ? String(input.suffixText).slice(0, 500) : null,
    start_offset: Number.isInteger(input.startOffset) ? input.startOffset : null,
    end_offset: Number.isInteger(input.endOffset) ? input.endOffset : null,
    quote_hash: selectedText ? await quoteHash(selectedText) : null,
    note: input.note ? String(input.note).slice(0, 20000) : null,
    tags: Array.isArray(input.tags) ? input.tags.filter((x) => typeof x === "string").slice(0, 50) : [],
    created_at: now,
    updated_at: now,
    status: input.status === "retracted" ? "retracted" : "active",
    local_sync: { state: "pending", hubRevision: null, payloadHash: null, lastError: null }
  };
}

export function updateAnnotationRecord(current, patch = {}, now = new Date().toISOString()) {
  if (!current) throw new Error("找不到这条本地标记。");
  if (current.status === "retracted") throw new Error("这条标记已经取消，不能直接编辑；如需恢复，请重新标记原文。");
  const requestedType = patch.annotationType ?? patch.annotation_type;
  if (requestedType !== undefined && !ANNOTATION_TYPES.includes(requestedType)) throw new Error("不支持的标记类型。");
  if (patch.tags !== undefined && !Array.isArray(patch.tags)) throw new Error("标签必须是数组。");
  const tags = patch.tags === undefined
    ? current.tags
    : [...new Set(patch.tags.filter((value) => typeof value === "string").map((value) => value.trim()).filter(Boolean))].slice(0, 50);
  return {
    ...current,
    annotation_type: requestedType === undefined ? current.annotation_type : requestedType,
    note: patch.note === undefined ? current.note : String(patch.note).slice(0, 20000),
    tags,
    updated_at: now,
    local_sync: { ...(current.local_sync || {}), state: "pending", lastError: null }
  };
}

export function retractAnnotationRecord(current, now = new Date().toISOString()) {
  if (!current) throw new Error("找不到这条本地标记。");
  if (current.status === "retracted") return current;
  return {
    ...current,
    status: "retracted",
    updated_at: now,
    local_sync: { ...(current.local_sync || {}), state: "pending", lastError: null }
  };
}

export function toP1Annotation(annotation) {
  const { local_sync, ...payload } = annotation;
  return payload;
}

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

export async function canonicalHash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canonicalize(value))));
  return `sha256:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}


export function fitSnapshotToLimit(input, maxBytes = 8 * 1024 * 1024) {
  const snapshot = structuredClone(input);
  const encoder = new TextEncoder();
  const sizeOf = () => encoder.encode(JSON.stringify(snapshot)).length;
  const originalBytes = sizeOf();
  if (originalBytes <= maxBytes) return { snapshot, truncated: false, originalBytes, finalBytes: originalBytes };

  let eventsRemoved = 0;
  while (sizeOf() > maxBytes && snapshot.events?.length) {
    const removeCount = Math.max(1, Math.ceil(snapshot.events.length * 0.25));
    snapshot.events.splice(Math.max(0, snapshot.events.length - removeCount), removeCount);
    eventsRemoved += removeCount;
  }

  const blocks = [];
  let textBlocksTruncated = false;
  for (const message of snapshot.messages || []) {
    for (const block of message.content_blocks || []) {
      if (typeof block.text === "string" && block.text.length > 400) blocks.push({ block, field: "text", bytes: encoder.encode(block.text).length });
      else if (typeof block.markdown === "string" && block.markdown.length > 400) blocks.push({ block, field: "markdown", bytes: encoder.encode(block.markdown).length });
    }
  }
  blocks.sort((a, b) => b.bytes - a.bytes);

  let passes = 0;
  while (sizeOf() > maxBytes && passes < 12) {
    const currentBytes = sizeOf();
    const ratio = Math.max(0.08, Math.min(0.72, (maxBytes / currentBytes) * 0.78));
    let changed = false;
    for (const item of blocks) {
      const current = item.block[item.field];
      if (typeof current !== "string" || current.length <= 240) continue;
      const targetLength = Math.max(240, Math.floor(current.length * ratio));
      if (targetLength >= current.length) continue;
      const marker = "\n[…内容因超过本地归档大小保护阈值而截断…]\n";
      const headLength = Math.floor(targetLength * 0.78);
      const tailLength = Math.max(0, targetLength - headLength - marker.length);
      item.block[item.field] = `${current.slice(0, headLength)}${marker}${tailLength ? current.slice(-tailLength) : ""}`;
      textBlocksTruncated = true;
      changed = true;
      if (sizeOf() <= maxBytes) break;
    }
    if (!changed) break;
    passes += 1;
  }

  let messagesRemoved = 0;
  const omittedMessageIds = [];
  while (sizeOf() > maxBytes && (snapshot.messages || []).length > 2) {
    const [omitted] = snapshot.messages.splice(Math.floor(snapshot.messages.length / 2), 1);
    if (omitted?.message_id) omittedMessageIds.push(omitted.message_id);
    messagesRemoved += 1;
  }
  if (sizeOf() > maxBytes) throw new Error(`会话快照仍超过 ${Math.floor(maxBytes / 1024 / 1024)} MB 安全上限；未发送归档，请缩短超长内容后重试。`);

  snapshot.capture_status = "partial";
  snapshot.coverage = {
    ...snapshot.coverage,
    ...(textBlocksTruncated || messagesRemoved ? { messages: "partial" } : {}),
    ...(eventsRemoved ? { tool_events: "partial" } : {})
  };
  snapshot.provider_metadata = {
    ...(snapshot.provider_metadata || {}), payload_truncated: true, payload_limit_bytes: maxBytes,
    original_payload_bytes: originalBytes, final_payload_bytes: 0,
    events_removed_for_size: eventsRemoved, text_blocks_truncated: textBlocksTruncated,
    messages_removed_for_size: messagesRemoved, omitted_message_ids_for_size: omittedMessageIds
  };
  for (let i = 0; i < 8; i++) {
    const actualBytes = sizeOf();
    if (snapshot.provider_metadata.final_payload_bytes === actualBytes) break;
    snapshot.provider_metadata.final_payload_bytes = actualBytes;
  }
  const finalBytes = sizeOf();
  if (finalBytes > maxBytes) throw new Error(`会话快照仍超过 ${Math.floor(maxBytes / 1024 / 1024)} MB 安全上限；未发送归档，请缩短超长内容后重试。`);
  return { snapshot, truncated: true, originalBytes, finalBytes, eventsRemoved, messagesRemoved };
}

export function buildP1Snapshot(conversation, extracted) {
  const messages = (extracted.messages || []).map((message, index) => ({
    message_id: message.message_id,
    role: message.role || "unknown",
    sequence: Number.isInteger(message.sequence) ? message.sequence : index,
    content_blocks: Array.isArray(message.content_blocks) ? message.content_blocks : [{ type: "text", text: String(message.raw_text || "") }],
    provider_message_id: message.provider_message_id || null
  }));
  const attachments = Array.isArray(extracted.attachments) ? extracted.attachments : [];
  return {
    schema_version: SCHEMA_VERSION,
    conversation_id: conversation.conversationId,
    capture_key: conversation.captureKey,
    platform: conversation.platform,
    provider_conversation_id: conversation.providerConversationId,
    title: String(extracted.title || conversation.title || "未命名 ChatGPT 会话").slice(0, 500),
    url: sanitizeUrl(extracted.url || conversation.url),
    // Stable across repeated archive clicks. P1 uses this field in its canonical hash.
    captured_at: conversation.createdAt,
    adapter_version: ADAPTER_VERSION,
    capture_status: extracted.capture_status || "partial",
    coverage: {
      messages: extracted.coverage?.messages || "partial",
      branches: extracted.coverage?.branches || "not_supported",
      attachments: extracted.coverage?.attachments || "not_supported",
      citations: extracted.coverage?.citations || "not_supported",
      tool_events: extracted.coverage?.tool_events || "not_supported"
    },
    messages,
    events: Array.isArray(extracted.events) ? extracted.events : [],
    attachments,
    provider_metadata: { adapter: "chatgpt", capture_mode: "visible_dom", ...(extracted.provider_metadata || {}) },
    tags: ["thought-capture", "chatgpt"]
  };
}

export function attachmentMetadataForP1(attachment, conversationId) {
  return {
    conversation_id: conversationId,
    message_id: attachment.message_id || null,
    filename: attachment.filename || attachment.alt || "attachment",
    mime_type: attachment.mime_type || "application/octet-stream",
    size_bytes: Number.isFinite(attachment.size_bytes) ? attachment.size_bytes : null,
    sha256: attachment.sha256 || null,
    source_url: sanitizeUrl(attachment.source_url || attachment.url)
  };
}

export function annotationPayloadHash(annotation) {
  const payload = toP1Annotation(annotation);
  delete payload.updated_at;
  return canonicalHash(payload);
}
