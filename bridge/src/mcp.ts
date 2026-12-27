import { ThoughtHubServices } from "./services";
import { mz, ARTIFACT_TYPES, PLATFORMS, CAPTURE_STATUSES } from "./schemas";
import { BridgeError } from "./util";

export interface McpResult { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean; }
export interface McpApi { addMcpTool(definition: any): void; }

function result(data: any): McpResult {
  const payload = { ok: true, data, meta: { request_id: `req_${crypto.randomUUID().replace(/-/g, "")}`, truncated: !!data?.truncated || !!data?.content_truncated || !!data?.meta?.next_cursor, next_cursor: data?.next_cursor ?? data?.meta?.next_cursor ?? null } };
  return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload };
}
function errorResult(error: unknown): McpResult {
  const e = error instanceof BridgeError ? error : new BridgeError("INTERNAL_ERROR", "The MCP operation failed.", 500, true);
  const payload = { ok: false, data: null, meta: { error_code: e.code, message: e.message, retryable: e.retryable } };
  return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload, isError: true };
}
function register(api: McpApi, services: ThoughtHubServices, name: string, description: string, shape: Record<string, any>, callback: (args: any) => Promise<any>, readOnly = true): void {
  api.addMcpTool({
    name, title: name.replace(/^thought_hub_/, "Thought Hub ").replace(/_/g, " "), description,
    inputSchema: shape,
    outputSchema: { ok: mz.boolean(), data: mz.any(), meta: mz.any() },
    annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: false },
    callback: async (args: any) => { try { return result(await callback(args || {})); } catch (error) { return errorResult(error); } }
  });
}

export function registerMcpTools(api: McpApi, services: ThoughtHubServices): void {
  const s = mz.string(); const n = mz.number(); const b = mz.boolean(); const attribution = mz.attribution();
  const optional = (schema: any) => schema.optional();
  const arr = (item: any) => mz.array(item);

  register(api, services, "thought_hub_search_conversations", "Search archived conversations by keyword, platform, date, capture status and tags. Returns at most 20 summaries; use conversation_id to fetch full source.", {
    query: optional(s), platform: optional(mz.enum([...PLATFORMS])), from: optional(s), to: optional(s), capture_status: optional(mz.enum([...CAPTURE_STATUSES])), tags: optional(arr(s)), limit: optional(n), cursor: optional(s)
  }, (args) => services.searchConversations(args));

  register(api, services, "thought_hub_get_conversation", "Read one archived conversation revision with message pagination. Raw provider fields are excluded unless explicitly requested. Preserve capture_status and coverage when summarizing.", {
    conversation_id: s, revision: optional(n), include_raw_provider_fields: optional(b), page_size: optional(n), cursor: optional(s)
  }, (args) => services.getConversation(args));

  register(api, services, "thought_hub_get_conversation_materials", "Fetch a conversation, annotations, visible events and attachment metadata as a source package. Partial capture must remain explicitly marked partial.", {
    conversation_id: s, include_annotations: optional(b), include_events: optional(b), include_attachment_metadata: optional(b), include_raw_provider_fields: optional(b), message_limit: optional(n)
  }, (args) => services.getConversationMaterials(args));

  register(api, services, "thought_hub_get_capture_status", "Get the current archive state by conversation_id or capture_key. Does not return conversation text.", {
    conversation_id: optional(s), capture_key: optional(s)
  }, (args) => services.getCaptureStatus(args));

  register(api, services, "thought_hub_search_knowledge", "Search saved Thinking Dossiers, knowledge items and other Artifacts. Returns summaries with source_ids for traceability.", {
    query: s, artifact_type: optional(mz.enum([...ARTIFACT_TYPES])), project_id: optional(s), tags: optional(arr(s)), limit: optional(n), cursor: optional(s)
  }, (args) => services.searchKnowledge(args));

  register(api, services, "thought_hub_save_artifact", "Save a new Markdown or JSON Artifact revision. Each source_attribution object needs a source_id from source_ids. Thinking dossiers, knowledge items and knowledge contexts return revision_path and a null content_path. Never provide a filesystem path.", {
    artifact_type: mz.enum([...ARTIFACT_TYPES]), title: s, task_id: s, source_ids: arr(s), source_attribution: arr(attribution), content: s, format: mz.enum(["markdown", "json"]), project_id: optional(s), tags: optional(arr(s))
  }, (args) => services.saveArtifact(args), false);

  register(api, services, "thought_hub_get_artifact", "Read an Artifact and a specific immutable version. Returns content and source attribution.", {
    artifact_id: s, version: optional(n), max_chars: optional(n)
  }, (args) => services.getArtifact(args));

  register(api, services, "thought_hub_link_artifact_sources", "Add source_attribution objects with source_id from the supplied source_ids. Creates a new Artifact revision; it never deletes prior sources.", {
    artifact_id: s, source_ids: arr(s), source_attribution: arr(attribution)
  }, (args) => services.linkArtifactSources(args), false);
}
