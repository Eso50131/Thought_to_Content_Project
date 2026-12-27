import { BridgeError, joinPath } from "./util";

export interface VaultAdapter {
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  remove(path: string): Promise<void>;
}

export class VaultStore {
  constructor(readonly adapter: VaultAdapter) {}

  async ensureDir(path: string): Promise<void> {
    const parts = path.split("/").filter(Boolean);
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!(await this.adapter.exists(current))) await this.adapter.mkdir(current);
    }
  }

  async readText(path: string): Promise<string | null> {
    if (!(await this.adapter.exists(path))) return null;
    return this.adapter.read(path);
  }

  async readJson<T = any>(path: string): Promise<T | null> {
    const raw = await this.readText(path);
    if (raw === null) return null;
    try { return JSON.parse(raw) as T; }
    catch { throw new BridgeError("VAULT_DATA_CORRUPT", `Stored JSON is invalid at a managed data location: ${path.split("/").slice(-2).join("/")}.`, 500, true); }
  }

  async writeText(path: string, content: string, createOnly = false): Promise<void> {
    const parent = path.split("/").slice(0, -1).join("/");
    await this.ensureDir(parent);
    if (createOnly && await this.adapter.exists(path)) throw new BridgeError("REVISION_EXISTS", "Immutable revision already exists.", 409);
    await this.adapter.write(path, content);
  }

  async writeJson(path: string, value: unknown, createOnly = false): Promise<void> {
    await this.writeText(path, JSON.stringify(value, null, 2), createOnly);
  }

  async list(path: string): Promise<{ files: string[]; folders: string[] }> {
    if (!(await this.adapter.exists(path))) return { files: [], folders: [] };
    return this.adapter.list(path);
  }

  child(parent: string, item: string): string {
    if (item.startsWith(`${parent}/`)) return item;
    return joinPath(parent, item);
  }

  async walkFiles(path: string, suffix?: string, max = 20000): Promise<string[]> {
    const output: string[] = [];
    const queue = [path];
    while (queue.length && output.length < max) {
      const dir = queue.shift()!;
      const listing = await this.list(dir);
      for (const file of listing.files) {
        const full = this.child(dir, file);
        if (!suffix || full.endsWith(suffix)) output.push(full);
      }
      for (const folder of listing.folders) queue.push(this.child(dir, folder));
    }
    return output;
  }

  async walkDirs(path: string, max = 20000): Promise<string[]> {
    const output: string[] = [];
    const queue = [path];
    while (queue.length && output.length < max) {
      const dir = queue.shift()!;
      const listing = await this.list(dir);
      for (const folder of listing.folders) {
        const full = this.child(dir, folder);
        output.push(full);
        queue.push(full);
      }
    }
    return output;
  }
}

export class KeyedQueue {
  private tails = new Map<string, Promise<void>>();
  async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => gate);
    this.tails.set(key, tail);
    await previous;
    try { return await operation(); }
    finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
