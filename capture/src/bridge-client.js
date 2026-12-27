import { normalizeBaseUrl } from "./core.js";

export class BridgeRequestError extends Error {
  constructor(message, { status = 0, code = "NETWORK_ERROR", retryable = true, details = null } = {}) {
    super(message);
    this.name = "BridgeRequestError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }
}

export class BridgeClient {
  constructor({ baseUrl, token, fetchImpl = null }) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.token = String(token || "");
    // WorkerGlobalScope.fetch is a Web IDL method and must be invoked with the
    // WorkerGlobalScope as `this`. Storing the bare function and later calling
    // this.fetchImpl(...) changes its receiver to BridgeClient, which throws
    // "Illegal invocation" in Chromium MV3 service workers.
    this.fetchImpl = typeof fetchImpl === "function"
      ? fetchImpl
      : globalThis.fetch.bind(globalThis);
  }

  async request(path, { method = "GET", body, auth = true } = {}) {
    const headers = { Accept: "application/json" };
    if (auth && this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8";
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        redirect: "error"
      });
    } catch (error) {
      const message = /certificate|cert|ssl|tls/i.test(String(error))
        ? "无法验证本地 HTTPS 证书。请先在 Windows/Edge 信任 Local REST API 证书；扩展不会绕过 TLS 校验。"
        : "无法连接 Thought Hub Bridge。请确认 Obsidian、Local REST API 和 Thought Hub Bridge 均已运行。";
      throw new BridgeRequestError(message, { code: "BRIDGE_UNREACHABLE", retryable: true, details: String(error) });
    }
    let payload;
    try { payload = await response.json(); }
    catch { throw new BridgeRequestError(`Bridge 返回了非 JSON 响应（HTTP ${response.status}）。`, { status: response.status, code: "INVALID_BRIDGE_RESPONSE", retryable: response.status >= 500 }); }
    if (!response.ok || payload?.ok !== true) {
      const error = payload?.error || {};
      throw new BridgeRequestError(error.message || `Bridge 请求失败（HTTP ${response.status}）。`, {
        status: response.status,
        code: error.error_code || "BRIDGE_ERROR",
        retryable: error.retryable ?? response.status >= 500,
        details: payload
      });
    }
    return payload.data;
  }

  health() {
    return this.request("/thought-hub/v1/health/", { auth: false });
  }

  finalize(snapshot) {
    return this.request("/thought-hub/v1/captures/finalize/", { method: "POST", body: snapshot });
  }

  saveAnnotation(annotation) {
    return this.request("/thought-hub/v1/annotations/", { method: "POST", body: annotation });
  }

  saveAttachmentMetadata(attachmentId, metadata) {
    return this.request(`/thought-hub/v1/attachments/${encodeURIComponent(attachmentId)}/`, { method: "PUT", body: metadata });
  }

  status(conversationId) {
    return this.request(`/thought-hub/v1/captures/${encodeURIComponent(conversationId)}/status/`);
  }
}
