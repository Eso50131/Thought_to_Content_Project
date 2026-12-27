import { makeConversationRecord } from "./core.js";

const DB_NAME = "thought-capture-local";
const DB_VERSION = 1;
let dbPromise;

function requestPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
  });
}

export function openDatabase(factory) {
  if (dbPromise) return dbPromise;
  factory = factory || globalThis.indexedDB;
  if (!factory) return Promise.reject(new Error("IndexedDB is not available in this extension context."));
  dbPromise = new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("conversations")) {
        const store = db.createObjectStore("conversations", { keyPath: "conversationId" });
        store.createIndex("providerKey", "providerKey", { unique: true });
        store.createIndex("lastSeenAt", "lastSeenAt", { unique: false });
      }
      if (!db.objectStoreNames.contains("annotations")) {
        const store = db.createObjectStore("annotations", { keyPath: "annotation_id" });
        store.createIndex("conversation_id", "conversation_id", { unique: false });
        store.createIndex("updated_at", "updated_at", { unique: false });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        const store = db.createObjectStore("outbox", { keyPath: "jobId" });
        store.createIndex("status", "status", { unique: false });
        store.createIndex("conversationId", "conversationId", { unique: false });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      resolve(db);
    };
    request.onerror = () => { dbPromise = undefined; reject(request.error || new Error("Unable to open local capture database.")); };
    request.onblocked = () => reject(new Error("Thought Capture database upgrade is blocked by another open extension page."));
  });
  return dbPromise;
}

async function transaction(storeNames, mode, operation) {
  const db = await openDatabase();
  const tx = db.transaction(storeNames, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted."));
  });
  let result;
  try {
    result = await operation(tx);
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* transaction may already be inactive */ }
    throw error;
  }
}

export async function ensureConversation(meta) {
  return transaction(["conversations"], "readwrite", async (tx) => {
    const store = tx.objectStore("conversations");
    const existing = await requestPromise(store.index("providerKey").get(`${meta.platform}:${meta.providerConversationId || meta.url}`));
    const now = new Date().toISOString();
    if (existing) {
      existing.title = String(meta.title || existing.title || "未命名 ChatGPT 会话").slice(0, 500);
      existing.url = meta.url || existing.url;
      existing.lastSeenAt = now;
      await requestPromise(store.put(existing));
      return existing;
    }
    const created = makeConversationRecord(meta, now);
    await requestPromise(store.add(created));
    return created;
  });
}

export async function getConversation(conversationId) {
  return transaction(["conversations"], "readonly", (tx) => requestPromise(tx.objectStore("conversations").get(conversationId)));
}

export async function updateConversation(conversationId, patch) {
  return transaction(["conversations"], "readwrite", async (tx) => {
    const store = tx.objectStore("conversations");
    const current = await requestPromise(store.get(conversationId));
    if (!current) throw new Error("本地会话记录不存在。");
    const next = { ...current, ...patch, conversationId: current.conversationId, providerKey: current.providerKey };
    await requestPromise(store.put(next));
    return next;
  });
}

export async function saveAnnotation(annotation) {
  return transaction(["annotations"], "readwrite", (tx) => requestPromise(tx.objectStore("annotations").put(annotation)));
}

export async function getAnnotation(annotationId) {
  return transaction(["annotations"], "readonly", (tx) => requestPromise(tx.objectStore("annotations").get(annotationId)));
}

export async function listAnnotations(conversationId) {
  return transaction(["annotations"], "readonly", (tx) => requestPromise(tx.objectStore("annotations").index("conversation_id").getAll(conversationId)));
}

export async function listRecentConversations(limit = 20) {
  return transaction(["conversations"], "readonly", async (tx) => {
    const all = await requestPromise(tx.objectStore("conversations").getAll());
    return all.sort((a, b) => String(b.lastSeenAt).localeCompare(String(a.lastSeenAt))).slice(0, limit);
  });
}

export async function saveOutboxJob(job) {
  return transaction(["outbox"], "readwrite", (tx) => requestPromise(tx.objectStore("outbox").put(job)));
}

export async function enqueueArchiveJob(job) {
  return transaction(["conversations", "outbox"], "readwrite", async (tx) => {
    const conversations = tx.objectStore("conversations");
    const outbox = tx.objectStore("outbox");
    const conversation = await requestPromise(conversations.get(job.conversationId));
    if (!conversation) throw new Error("本地会话记录不存在，无法加入归档队列。");
    const allJobs = await requestPromise(outbox.getAll());
    for (const oldJob of allJobs) {
      if (oldJob.type === "archive" && oldJob.conversationId === job.conversationId && ["pending", "retry", "partial"].includes(oldJob.status)) {
        await requestPromise(outbox.put({ ...oldJob, snapshot: null, status: "superseded", lastError: "A newer local archive snapshot superseded this job.", updatedAt: new Date().toISOString() }));
      }
    }
    await requestPromise(outbox.put(job));
    const nextConversation = { ...conversation, latestArchiveJobId: job.jobId, archiveStatus: "pending", lastArchiveError: null };
    await requestPromise(conversations.put(nextConversation));
    return nextConversation;
  });
}

export async function getOutboxJob(jobId) {
  return transaction(["outbox"], "readonly", (tx) => requestPromise(tx.objectStore("outbox").get(jobId)));
}

export async function listOutboxJobs(limit = 100) {
  return transaction(["outbox"], "readonly", async (tx) => {
    const all = await requestPromise(tx.objectStore("outbox").getAll());
    return all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, limit);
  });
}

export async function listDueJobs(now = Date.now()) {
  return transaction(["outbox"], "readonly", async (tx) => {
    const all = await requestPromise(tx.objectStore("outbox").getAll());
    return all.filter((job) => ["pending", "retry"].includes(job.status) && (!job.nextRetryAt || Date.parse(job.nextRetryAt) <= now));
  });
}

export async function countPendingAnnotations(conversationId) {
  const items = await listAnnotations(conversationId);
  return items.filter((item) => item.local_sync?.state !== "synced").length;
}

export async function resetInterruptedJobs() {
  return transaction(["outbox"], "readwrite", async (tx) => {
    const store = tx.objectStore("outbox");
    const all = await requestPromise(store.getAll());
    let count = 0;
    for (const job of all) {
      if (job.status === "running") {
        await requestPromise(store.put({ ...job, status: "retry", nextRetryAt: new Date().toISOString(), lastError: "Service worker restarted during sync; safe retry scheduled." }));
        count += 1;
      }
    }
    return count;
  });
}

export async function getDatabaseSummary() {
  return transaction(["conversations", "annotations", "outbox"], "readonly", async (tx) => {
    const [conversations, annotations, jobs] = await Promise.all([
      requestPromise(tx.objectStore("conversations").count()),
      requestPromise(tx.objectStore("annotations").count()),
      requestPromise(tx.objectStore("outbox").getAll())
    ]);
    return { conversations, annotations, pendingJobs: jobs.filter((x) => ["pending", "retry", "running"].includes(x.status)).length, failedJobs: jobs.filter((x) => x.status === "failed" || x.status === "partial").length };
  });
}
