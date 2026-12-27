import * as db from "./src/db.js";
import { BridgeClient } from "./src/bridge-client.js";
import { normalizeBaseUrl, createAnnotation, toP1Annotation, annotationPayloadHash, attachmentMetadataForP1, buildP1Snapshot, fitSnapshotToLimit, uuid, updateAnnotationRecord, retractAnnotationRecord } from "./src/core.js";

const DEFAULTS = { baseUrl: "https://127.0.0.1:27124", captureToken: "" };
const ALARM_NAME = "thought-capture-outbox-retry";
const archiveLocks = new Map();
const annotationLocks = new Map();
let recoveryPromise = Promise.resolve();

async function settings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored, baseUrl: normalizeBaseUrl(stored.baseUrl || DEFAULTS.baseUrl) };
}

async function client() {
  const config = await settings();
  if (!config.captureToken) { const error = new Error("尚未配置 Thought Hub Capture Token。请打开扩展设置完成配对。"); error.retryable = false; throw error; }
  return new BridgeClient({ baseUrl: config.baseUrl, token: config.captureToken });
}

async function updateAnnotationSync(annotationId, patch) {
  const current = await db.getAnnotation(annotationId);
  if (!current) return null;
  const next = { ...current, ...patch, local_sync: { ...(current.local_sync || {}), ...(patch.local_sync || {}) } };
  await db.saveAnnotation(next);
  return next;
}

async function syncAnnotation(annotation, conversation) {
  if (!conversation?.lastArchivedMessageIds?.includes(annotation.message_id)) {
    return { skipped: true, reason: "message_not_in_latest_archived_revision" };
  }
  const hash = await annotationPayloadHash(annotation);
  if (annotation.local_sync?.state === "synced" && annotation.local_sync?.payloadHash === hash) {
    return { skipped: true, reason: "already_synced" };
  }
  try {
    const result = await (await client()).saveAnnotation(toP1Annotation(annotation));
    await updateAnnotationSync(annotation.annotation_id, {
      local_sync: { state: "synced", hubRevision: result.revision || null, payloadHash: hash, lastError: null }
    });
    return { synced: true, revision: result.revision || null };
  } catch (error) {
    await updateAnnotationSync(annotation.annotation_id, {
      local_sync: { state: "pending", lastError: `${error.code || "ERROR"}: ${error.message}` }
    });
    throw error;
  }
}

async function scheduleRetry(job, error) {
  const attempts = (job.attempts || 0) + 1;
  const delaySeconds = Math.min(60 * 60, 15 * (2 ** Math.min(attempts - 1, 8)));
  const next = {
    ...job,
    status: "retry",
    attempts,
    nextRetryAt: new Date(Date.now() + delaySeconds * 1000).toISOString(),
    lastError: `${error.code || "ERROR"}: ${error.message}`,
    updatedAt: new Date().toISOString()
  };
  await db.saveOutboxJob(next);
  if (job.type === "archive") await db.updateConversation(job.conversationId, { archiveStatus: "retry", lastArchiveError: next.lastError }).catch(() => undefined);
  return next;
}

async function processArchiveJob(job, force = false) {
  const previous = archiveLocks.get(job.conversationId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => gate);
  archiveLocks.set(job.conversationId, tail);
  await previous;
  try { return await processArchiveJobUnlocked(job, force); }
  finally { release(); if (archiveLocks.get(job.conversationId) === tail) archiveLocks.delete(job.conversationId); }
}

async function processArchiveJobUnlocked(job, force = false) {
  const persistedJob = await db.getOutboxJob(job.jobId);
  if (!persistedJob || ["complete", "superseded", "failed"].includes(persistedJob.status)) return persistedJob || job;
  if (!force && persistedJob.status === "retry" && persistedJob.nextRetryAt && Date.parse(persistedJob.nextRetryAt) > Date.now()) return persistedJob;
  job = persistedJob;
  const currentConversation = await db.getConversation(job.conversationId);
  if (currentConversation?.latestArchiveJobId && currentConversation.latestArchiveJobId !== job.jobId) {
    const superseded = { ...job, snapshot: null, status: "superseded", lastError: "A newer local archive snapshot superseded this job.", updatedAt: new Date().toISOString() };
    await db.saveOutboxJob(superseded);
    return superseded;
  }
  const running = { ...job, status: "running", updatedAt: new Date().toISOString() };
  await db.saveOutboxJob(running);
  try {
    const bridge = await client();
    const health = await bridge.health();
    if (health.status !== "ready") throw new Error(`Thought Hub Bridge 当前状态为 ${health.status}。`);
    const latestConversation = await db.getConversation(job.conversationId);
    if (latestConversation?.latestArchiveJobId && latestConversation.latestArchiveJobId !== job.jobId) {
      const superseded = { ...running, snapshot: null, status: "superseded", lastError: "A newer local archive snapshot superseded this job before Bridge submission.", updatedAt: new Date().toISOString() };
      await db.saveOutboxJob(superseded);
      return superseded;
    }
    const archived = await bridge.finalize(job.snapshot);
    const messageIds = job.snapshot.messages.map((m) => m.message_id);
    const conversation = await db.updateConversation(job.conversationId, {
      lastArchivedAt: new Date().toISOString(),
      lastArchivedRevision: archived.revision,
      lastArchivedMessageIds: messageIds,
      archiveStatus: archived.projection_status === "pending_recovery" ? "archived_projection_pending" : "archived",
      lastContentHash: archived.content_hash || null,
      lastArchiveError: null
    });

    const annotations = await db.listAnnotations(job.conversationId);
    const annotationResults = [];
    for (const annotation of annotations) {
      try {
        const result = await syncAnnotation(annotation, conversation);
        annotationResults.push(result);
      } catch (error) {
        annotationResults.push({ synced: false, annotationId: annotation.annotation_id, error: error.message, retryable: error.retryable !== false });
      }
    }

    const attachmentResults = [];
    for (const attachment of (job.snapshot.attachments || [])) {
      try {
        const metadata = attachmentMetadataForP1(attachment, job.conversationId);
        const attachmentId = attachment.attachment_id || uuid("att");
        await bridge.saveAttachmentMetadata(attachmentId, metadata);
        attachmentResults.push({ saved: true, attachmentId });
      } catch (error) {
        attachmentResults.push({ saved: false, error: error.message, retryable: error.retryable !== false });
      }
    }

    const unsynced = annotationResults.filter((x) => x.synced === false).length;
    const failedAttachments = attachmentResults.filter((x) => x.saved === false).length;
    const complete = unsynced === 0 && failedAttachments === 0;
    const combinedResult = { ...archived, annotations: annotationResults, attachments: attachmentResults };
    const retryableFailures = [...annotationResults, ...attachmentResults].filter((x) => x.retryable === true && (x.synced === false || x.saved === false)).length;
    if (retryableFailures > 0) {
      return scheduleRetry({ ...running, result: combinedResult }, Object.assign(new Error(`${retryableFailures} item(s) need retry.`), { code: "PARTIAL_SYNC", retryable: true }));
    }
    const finalJob = {
      ...running,
      status: complete ? "complete" : "partial",
      snapshot: complete ? null : running.snapshot,
      attempts: job.attempts || 0,
      result: combinedResult,
      lastError: complete ? null : `${unsynced} annotation(s), ${failedAttachments} attachment metadata item(s) need attention.`,
      updatedAt: new Date().toISOString()
    };
    await db.saveOutboxJob(finalJob);
    return finalJob;
  } catch (error) {
    if (error.retryable === false) {
      const failed = { ...running, status: "partial", lastError: `${error.code || "ERROR"}: ${error.message}`, updatedAt: new Date().toISOString() };
      await db.saveOutboxJob(failed);
      await db.updateConversation(job.conversationId, { archiveStatus: "partial", lastArchiveError: failed.lastError }).catch(() => undefined);
      return failed;
    }
    return scheduleRetry(running, error);
  }
}

async function processAnnotationJob(job, force = false) {
  const previous = annotationLocks.get(job.annotationId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => gate);
  annotationLocks.set(job.annotationId, tail);
  await previous;
  try { return await processAnnotationJobUnlocked(job, force); }
  finally { release(); if (annotationLocks.get(job.annotationId) === tail) annotationLocks.delete(job.annotationId); }
}

async function processAnnotationJobUnlocked(job, force = false) {
  const persistedJob = await db.getOutboxJob(job.jobId);
  if (!persistedJob || ["complete", "superseded", "failed"].includes(persistedJob.status)) return persistedJob || job;
  if (!force && persistedJob.status === "retry" && persistedJob.nextRetryAt && Date.parse(persistedJob.nextRetryAt) > Date.now()) return persistedJob;
  job = persistedJob;
  const annotation = await db.getAnnotation(job.annotationId);
  const conversation = await db.getConversation(job.conversationId);
  if (!annotation || !conversation) {
    const failed = { ...job, status: "failed", lastError: "本地标记或会话不存在。", updatedAt: new Date().toISOString() };
    await db.saveOutboxJob(failed);
    return failed;
  }
  try {
    const result = await syncAnnotation(annotation, conversation);
    const finalJob = { ...job, status: "complete", result, updatedAt: new Date().toISOString(), lastError: null };
    await db.saveOutboxJob(finalJob);
    return finalJob;
  } catch (error) {
    if (error.retryable === false) {
      const partial = { ...job, status: "partial", lastError: `${error.code || "ERROR"}: ${error.message}`, updatedAt: new Date().toISOString() };
      await db.saveOutboxJob(partial);
      return partial;
    }
    return scheduleRetry(job, error);
  }
}

async function processJob(job, force = false) {
  if (job.type === "archive") return processArchiveJob(job, force);
  if (job.type === "annotation") return processAnnotationJob(job, force);
  const failed = { ...job, status: "failed", lastError: "未知 outbox job 类型。" };
  await db.saveOutboxJob(failed);
  return failed;
}

async function runPendingJobs(force = false) {
  const jobs = force
    ? (await db.listOutboxJobs(1000)).filter((job) => ["pending", "retry", "partial"].includes(job.status))
    : await db.listDueJobs();
  const results = [];
  for (const job of jobs) results.push(await processJob(job, force));
  return results;
}

async function enqueueArchive(conversationId, extracted) {
  const existingConversation = await db.getConversation(conversationId);
  if (!existingConversation) throw new Error("当前会话尚未初始化，请刷新 ChatGPT 页面后重试。");
  const conversation = await db.updateConversation(conversationId, {
    title: String(extracted.title || existingConversation.title).slice(0, 500),
    url: extracted.url || existingConversation.url,
    lastSeenAt: new Date().toISOString()
  });
  const fitted = fitSnapshotToLimit(buildP1Snapshot(conversation, extracted));
  const snapshot = fitted.snapshot;
  const job = {
    jobId: uuid("job"), type: "archive", conversationId, snapshot, status: "pending", attempts: 0,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), nextRetryAt: null, lastError: null,
    payloadBytes: fitted.finalBytes, payloadTruncated: fitted.truncated
  };
  await db.enqueueArchiveJob(job);
  return processArchiveJob(job);
}

async function createLocalAnnotation(input) {
  const annotation = await createAnnotation(input);
  await db.saveAnnotation(annotation); // Durable local write happens before any network request.
  const conversation = await db.getConversation(annotation.conversation_id);
  if (conversation?.lastArchivedMessageIds?.includes(annotation.message_id)) {
    const job = {
      jobId: uuid("job"), type: "annotation", conversationId: annotation.conversation_id,
      annotationId: annotation.annotation_id, status: "pending", attempts: 0,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), nextRetryAt: null
    };
    await db.saveOutboxJob(job);
    await processAnnotationJob(job);
  }
  return annotation;
}

async function updateLocalAnnotation(annotationId, patch) {
  const current = await db.getAnnotation(annotationId);
  const next = updateAnnotationRecord(current, patch);
  await db.saveAnnotation(next);
  const conversation = await db.getConversation(next.conversation_id);
  if (conversation?.lastArchivedMessageIds?.includes(next.message_id)) {
    const job = { jobId: uuid("job"), type: "annotation", conversationId: next.conversation_id, annotationId, status: "pending", attempts: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await db.saveOutboxJob(job);
    await processAnnotationJob(job);
  }
  return next;
}

async function retractLocalAnnotation(annotationId) {
  const current = await db.getAnnotation(annotationId);
  const next = retractAnnotationRecord(current);
  await db.saveAnnotation(next);
  const conversation = await db.getConversation(next.conversation_id);
  if (conversation?.lastArchivedMessageIds?.includes(next.message_id)) {
    const job = { jobId: uuid("job"), type: "annotation", conversationId: next.conversation_id, annotationId, status: "pending", attempts: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await db.saveOutboxJob(job);
    await processAnnotationJob(job);
  }
  return next;
}

async function handleMessage(message) {
  await recoveryPromise;
  switch (message?.type) {
    case "REGISTER_CONTEXT": {
      const conversation = await db.ensureConversation(message.meta);
      return { ok: true, conversation };
    }
    case "SAVE_ANNOTATION": {
      const annotation = await createLocalAnnotation(message.input);
      return { ok: true, annotation };
    }
    case "UPDATE_ANNOTATION": {
      const annotation = await updateLocalAnnotation(message.annotationId, message.patch || {});
      return { ok: true, annotation };
    }
    case "RETRACT_ANNOTATION": {
      const annotation = await retractLocalAnnotation(message.annotationId);
      return { ok: true, annotation };
    }
    case "GET_ANNOTATIONS": {
      return { ok: true, annotations: await db.listAnnotations(message.conversationId) };
    }
    case "GET_CONVERSATION": {
      return { ok: true, conversation: await db.getConversation(message.conversationId) };
    }
    case "ARCHIVE_SNAPSHOT": {
      const result = await enqueueArchive(message.conversationId, message.extracted);
      return { ok: true, result };
    }
    case "GET_SETTINGS": {
      const value = await settings();
      return { ok: true, settings: { baseUrl: value.baseUrl, tokenConfigured: !!value.captureToken }, extensionId: chrome.runtime.id, extensionOrigin: `chrome-extension://${chrome.runtime.id}` };
    }
    case "SAVE_SETTINGS": {
      const current = await settings();
      const next = { ...current, baseUrl: normalizeBaseUrl(message.settings?.baseUrl || current.baseUrl) };
      if (typeof message.settings?.captureToken === "string" && message.settings.captureToken.trim()) next.captureToken = message.settings.captureToken.trim();
      await chrome.storage.local.set(next);
      return { ok: true, settings: { ...next, captureToken: next.captureToken ? "••••••••（已保存）" : "" } };
    }
    case "TEST_BRIDGE": {
      const config = await settings();
      const bridge = new BridgeClient({ baseUrl: config.baseUrl, token: config.captureToken });
      const health = await bridge.health();
      if (health.status !== "ready") return { ok: true, health, authenticated: false, message: `Bridge 当前状态为 ${health.status}，请先在 Obsidian 检查插件状态。` };
      if (!config.captureToken) return { ok: true, health, authenticated: false, message: "Health 正常，但尚未配置 Capture Token。" };
      try {
        await bridge.status("conv_thought_capture_auth_probe");
        return { ok: true, health, authenticated: true, message: "连接成功。" };
      } catch (error) {
        if (error.status === 404 || error.code === "CONVERSATION_NOT_FOUND") return { ok: true, health, authenticated: true, message: "连接成功，Capture Token 已通过验证。" };
        throw error;
      }
    }
    case "RETRY_PENDING": {
      const results = await runPendingJobs(true);
      return { ok: true, results, summary: await db.getDatabaseSummary() };
    }
    case "GET_SUMMARY": {
      return { ok: true, summary: await db.getDatabaseSummary(), jobs: await db.listOutboxJobs(10) };
    }
    case "GET_EXTENSION_INFO": {
      return { ok: true, extensionId: chrome.runtime.id, version: chrome.runtime.getManifest().version };
    }
    default:
      return { ok: false, error: "Unsupported message type." };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse).catch((error) => sendResponse({
    ok: false,
    error: error.message || "未知错误",
    code: error.code || "ERROR",
    status: Number.isFinite(error.status) ? error.status : 0,
    details: error.details ? String(error.details) : String(error)
  }));
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) return;
  if (command === "end-discussion") {
    try { await chrome.tabs.sendMessage(tab.id, { type: "CAPTURE_AND_ARCHIVE" }); } catch { /* not an enabled AI page */ }
  }
  if (command === "toggle-annotation-toolbar") {
    try { await chrome.tabs.sendMessage(tab.id, { type: "SHOW_ANNOTATION_MANAGER" }); } catch { /* not an enabled AI page */ }
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) void recoveryPromise.then(() => runPendingJobs());
});

chrome.runtime.onInstalled.addListener(async () => {
  try { await chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }); } catch { /* older Chromium */ }
  await chrome.storage.local.get(DEFAULTS).then((stored) => chrome.storage.local.set({ ...DEFAULTS, ...stored }));
  await recoveryPromise;
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

chrome.runtime.onStartup?.addListener(async () => {
  await recoveryPromise;
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});

// MV3 service workers can be restarted without a browser startup event. Recover
// interrupted jobs before handling messages or retry alarms in this worker instance.
recoveryPromise = db.resetInterruptedJobs()
  .then(() => chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 }))
  .catch(() => undefined);
