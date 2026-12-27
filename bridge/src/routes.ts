import type { BridgeSettings } from "./security";
import { authorizeOrigin, bearerToken, RateLimiter, validateBodySize, verifyCaptureToken } from "./security";
import { BridgeError, isObject } from "./util";
import { ThoughtHubServices } from "./services";

export interface ExpressResponseLike { status(code: number): ExpressResponseLike; json(body: any): void; }
export interface ExpressRequestLike { body?: any; headers?: Record<string, any>; params?: Record<string, string>; ip?: string; method?: string; }
export interface RouteLike { get(handler: (req: ExpressRequestLike, res: ExpressResponseLike) => any): any; post(handler: (req: ExpressRequestLike, res: ExpressResponseLike) => any): any; put(handler: (req: ExpressRequestLike, res: ExpressResponseLike) => any): any; }
export interface RouteApi { addPublicRoute(path: string): RouteLike; }

function requestId(): string { return `req_${crypto.randomUUID().replace(/-/g, "")}`; }
function header(req: ExpressRequestLike, name: string): any { return req.headers?.[name.toLowerCase()] ?? req.headers?.[name]; }
function sendError(res: ExpressResponseLike, id: string, error: unknown): void {
  const e = error instanceof BridgeError ? error : new BridgeError("INTERNAL_ERROR", "The request could not be completed.", 500, true);
  res.status(e.status).json({ ok: false, request_id: id, error: { error_code: e.code, message: e.message, retryable: e.retryable } });
}
function sendOk(res: ExpressResponseLike, id: string, data: any, status = 200): void {
  res.status(status).json({ ok: true, request_id: id, data });
}

/**
 * Local REST API mounts API Extension public routes before its own express.json()
 * middleware. Consequently req.body is undefined inside addPublicRoute handlers,
 * even when the caller sends application/json. Read and parse that request stream
 * here, before validating the payload. Authenticated addRoute handlers are mounted
 * after the host parser, so already-parsed objects continue to pass through unchanged.
 */
export async function readExtensionJsonBody(req: ExpressRequestLike, maxMb: number): Promise<any> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body !== "string") return req.body;
    try { return JSON.parse(req.body); }
    catch { throw new BridgeError("INVALID_PAYLOAD", "Request body contains invalid JSON."); }
  }
  if (req.method === "GET" || req.method === "HEAD") return undefined;

  const contentLength = header(req, "content-length");
  const transferEncoding = header(req, "transfer-encoding");
  const hasBody = (contentLength !== undefined && String(contentLength) !== "0") || transferEncoding !== undefined;
  if (!hasBody) return undefined;

  const contentType = String(header(req, "content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new BridgeError("UNSUPPORTED_MEDIA_TYPE", "This endpoint requires Content-Type: application/json.", 415);
  }

  const maxBytes = Math.max(1, Math.min(maxMb || 10, 25)) * 1024 * 1024;
  const stream = req as any;
  if (typeof stream.on !== "function") {
    throw new BridgeError("INVALID_PAYLOAD", "The request body was not parsed and the request stream is unavailable.");
  }

  const text = await new Promise<string>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    stream.on("data", (chunk: any) => {
      if (settled) return;
      const bytes = typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk);
      total += bytes.byteLength;
      if (total > maxBytes) {
        fail(new BridgeError("PAYLOAD_TOO_LARGE", "Request body exceeds the configured size limit.", 413));
        if (typeof stream.resume === "function") stream.resume();
        return;
      }
      chunks.push(bytes);
    });
    stream.on("end", () => {
      if (settled) return;
      settled = true;
      const joined = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
      resolve(new TextDecoder("utf-8", { fatal: true }).decode(joined));
    });
    stream.on("error", fail);
    stream.on("aborted", () => fail(new BridgeError("INVALID_PAYLOAD", "Request body transmission was aborted.")));
  });

  if (!text.trim()) return undefined;
  try { return JSON.parse(text); }
  catch { throw new BridgeError("INVALID_PAYLOAD", "Request body contains invalid JSON."); }
}

export function registerRoutes(api: RouteApi, services: ThoughtHubServices, getSettings: () => BridgeSettings, pluginVersion: string): void {
  const limiter = new RateLimiter(60, 60000);
  const health = api.addPublicRoute("/thought-hub/v1/health/");
  health.get((_req, res) => sendOk(res, requestId(), { service: "thought-hub-bridge", version: pluginVersion, status: getSettings().hostState === "ready" ? "ready" : getSettings().hostState, api_extension_version: 3 }));

  const guarded = (operation: (req: ExpressRequestLike, res: ExpressResponseLike, id: string) => Promise<void>) => async (req: ExpressRequestLike, res: ExpressResponseLike) => {
    const id = requestId();
    try {
      const settings = getSettings();
      authorizeOrigin(typeof header(req, "origin") === "string" ? header(req, "origin") : undefined, settings.allowedOrigins || []);
      limiter.check(String(req.ip || header(req, "origin") || "local"));
      // Reject an oversized declared body before doing token work or reading the stream.
      validateBodySize(undefined, header(req, "content-length"), settings.maxPayloadMb || 10);
      const token = bearerToken(header(req, "authorization"));
      if (!(await verifyCaptureToken(token, settings.captureTokenHash))) throw new BridgeError("CAPTURE_TOKEN_INVALID", "Capture token is missing or invalid.", 401);
      req.body = await readExtensionJsonBody(req, settings.maxPayloadMb || 10);
      validateBodySize(req.body, undefined, settings.maxPayloadMb || 10);
      await operation(req, res, id);
    } catch (error) { sendError(res, id, error); }
  };

  api.addPublicRoute("/thought-hub/v1/captures/finalize/").post(guarded(async (req, res, id) => {
    const data = await services.finalizeCapture(req.body);
    sendOk(res, id, data, data.projection_status === "pending_recovery" ? 202 : 200);
  }));

  api.addPublicRoute("/thought-hub/v1/annotations/").post(guarded(async (req, res, id) => {
    const data = await services.saveAnnotation(req.body);
    sendOk(res, id, data, 201);
  }));

  api.addPublicRoute("/thought-hub/v1/captures/:captureId/status/").get(guarded(async (req, res, id) => {
    const captureId = req.params?.captureId || "";
    const data = await services.getCaptureStatus(captureId.startsWith("cap_") ? { capture_key: captureId } : { conversation_id: captureId });
    sendOk(res, id, data);
  }));

  api.addPublicRoute("/thought-hub/v1/attachments/:attachmentId/").put(guarded(async (req, res, id) => {
    if (!isObject(req.body)) throw new BridgeError("INVALID_PAYLOAD", "P1 attachment endpoint accepts JSON metadata only.");
    const data = await services.saveAttachmentMetadata(req.params?.attachmentId || "", req.body);
    sendOk(res, id, data, 202);
  }));
}
