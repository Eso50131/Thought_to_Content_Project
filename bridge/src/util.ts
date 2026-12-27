export type JsonObject = Record<string, any>;

export class BridgeError extends Error {
  constructor(public code: string, message: string, public status = 400, public retryable = false) {
    super(message);
    this.name = "BridgeError";
  }
}

export function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function requiredString(value: unknown, field: string, max = 20000): string {
  if (typeof value !== "string" || !value.trim()) throw new BridgeError("INVALID_PAYLOAD", `${field} must be a non-empty string.`);
  if (value.length > max) throw new BridgeError("PAYLOAD_TOO_LARGE", `${field} exceeds the allowed length.`, 413);
  return value;
}

export function safeId(value: unknown, prefix: string, field: string): string {
  const text = requiredString(value, field, 160);
  if (!new RegExp(`^${prefix}_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`).test(text)) {
    throw new BridgeError("INVALID_PAYLOAD", `${field} has an invalid identifier format.`);
  }
  return text;
}

export function safeSegment(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value) || value === "." || value === "..") {
    throw new BridgeError("INVALID_PATH", "Unsafe path segment.", 400);
  }
  return value;
}

export function joinPath(...parts: string[]): string {
  const segments: string[] = [];
  for (const part of parts) {
    for (const raw of part.split("/")) {
      if (!raw || raw === ".") continue;
      if (raw === ".." || raw.includes("\\") || raw.includes("\0")) throw new BridgeError("INVALID_PATH", "Path traversal is not allowed.", 400);
      segments.push(raw);
    }
  }
  return segments.join("/");
}

export function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
  return out;
}

export async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function canonicalHash(value: any): Promise<string> {
  return `sha256:${await sha256(JSON.stringify(canonicalize(value)))}`;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function isoNow(): string {
  return new Date().toISOString();
}

export function safeYaml(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

export function snippet(text: string, query = "", max = 240): string {
  const normalized = (text || "").replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  const q = query.trim().toLowerCase();
  const index = q ? normalized.toLowerCase().indexOf(q) : -1;
  const start = index > 60 ? index - 60 : 0;
  return normalized.slice(start, start + max) + (normalized.length > start + max ? "…" : "");
}

const SECRET_KEY = /(cookie|authorization|bearer|token|api[_-]?key|password|secret|session[_-]?id)/i;
export function stripSecrets(value: any, depth = 0): any {
  if (depth > 12) return "[depth-limited]";
  if (Array.isArray(value)) return value.slice(0, 1000).map((v) => stripSecrets(v, depth + 1));
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = stripSecrets(item, depth + 1);
  }
  return out;
}

export function parseCursor(cursor: unknown): number {
  if (cursor === undefined || cursor === null || cursor === "") return 0;
  const n = Number(cursor);
  if (!Number.isInteger(n) || n < 0 || n > 1000000) throw new BridgeError("INVALID_PAYLOAD", "cursor must be a non-negative integer string.");
  return n;
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = value === undefined || value === null ? fallback : Number(value);
  if (!Number.isInteger(n)) throw new BridgeError("INVALID_PAYLOAD", "Expected an integer value.");
  return Math.max(min, Math.min(max, n));
}
