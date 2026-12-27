import { BridgeError, isoNow, sha256 } from "./util";

export interface BridgeSettings {
  captureTokenHash: string | null;
  tokenCreatedAt: string | null;
  allowedOrigins: string[];
  maxPayloadMb: number;
  hostState: string;
}

export async function createCaptureToken(): Promise<{ token: string; hash: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = `thb_${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  return { token, hash: await sha256(token) };
}

export async function verifyCaptureToken(token: string, expectedHash: string | null): Promise<boolean> {
  if (!expectedHash || !token) return false;
  const actual = await sha256(token);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  return diff === 0;
}

export function authorizeOrigin(origin: string | undefined, allowedOrigins: string[]): void {
  if (!origin) return; // PowerShell and local CLI smoke tests do not send Origin.
  if (!allowedOrigins.includes(origin)) throw new BridgeError("ORIGIN_NOT_ALLOWED", "Request Origin is not paired with this Bridge.", 403);
}

export function bearerToken(header: unknown): string {
  if (typeof header !== "string") return "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] || "";
}

export class RateLimiter {
  private buckets = new Map<string, { started: number; count: number }>();
  constructor(private readonly limit = 60, private readonly windowMs = 60000) {}
  check(key: string): void {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket || now - bucket.started >= this.windowMs) {
      this.buckets.set(key, { started: now, count: 1 });
      return;
    }
    bucket.count += 1;
    if (bucket.count > this.limit) throw new BridgeError("RATE_LIMITED", "Too many requests. Retry after a short delay.", 429, true);
  }
}

export function validateBodySize(body: any, contentLength: unknown, maxMb: number): void {
  const maxBytes = Math.max(1, Math.min(maxMb || 10, 25)) * 1024 * 1024;
  const declared = Number(contentLength);
  if (Number.isFinite(declared) && declared > maxBytes) throw new BridgeError("PAYLOAD_TOO_LARGE", "Request body exceeds the configured size limit.", 413);
  const actual = new TextEncoder().encode(JSON.stringify(body ?? {})).length;
  if (actual > maxBytes) throw new BridgeError("PAYLOAD_TOO_LARGE", "Request body exceeds the configured size limit.", 413);
}

export function tokenStatus(settings: BridgeSettings): any {
  return { paired: !!settings.captureTokenHash, created_at: settings.tokenCreatedAt, last_rotated_at: settings.tokenCreatedAt };
}
