const $ = (id) => document.getElementById(id);
const TYPE_LABELS = { must_keep: "重点保留", agree: "赞同", disagree: "反对", follow_up: "追问", note: "批注", exclude: "排除", tag: "标签" };
let currentConversation = null;

function showMessage(text) { const el = $("message"); el.textContent = text; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 3500); }
async function activeTab() { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return tab; }
async function pageContext() {
  const tab = await activeTab();
  if (!tab?.id) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const page = await chrome.tabs.sendMessage(tab.id, { type: "GET_PAGE_CONTEXT" });
      if (page?.conversation || !page?.detected?.ready) return page;
    } catch { return null; }
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  return null;
}
async function load() {
  const info = await chrome.runtime.sendMessage({ type: "GET_EXTENSION_INFO" });
  $("version").textContent = `v${info?.version || "0.1.5"}`;
  const page = await pageContext();
  if (page?.diagnostics) {
    const d = page.diagnostics;
    const overlay = d.annotationOverlay || {};
    const overlayText = overlay.supported === false
      ? "高亮 API：当前浏览器不支持"
      : `批注高亮：${overlay.rendered || 0}/${overlay.total || 0} · 重叠区间：${overlay.overlapSegments || 0} · 未定位：${overlay.unresolved || 0}`;
    $("diagnosticText").textContent = `页面脚本：已连接 · 会话上下文：${d.conversationReady ? "就绪" : "等待中"}\n消息节点：${d.detectedMessageNodes} · 新版 shell：${d.shellTurnNodes || 0} · search-unit：${(d.chatgptSearchUnits || 0) + (d.contentSearchUnits || 0)}\nuser-bubble：${d.userBubbles || 0} · assistant-markdown：${d.assistantMarkdown || 0}\n${overlayText}\n旧版 role：${d.roleNodes} · turn：${d.turnNodes} · message-id：${d.messageIdNodes} · article：${d.articleNodes}`;
  } else {
    $("diagnosticText").textContent = "未收到页面脚本诊断信息。请刷新 ChatGPT 页面后再试。";
  }
  if (page?.detected?.ready && page.conversation) {
    const latest = await chrome.runtime.sendMessage({ type: "GET_CONVERSATION", conversationId: page.conversation.conversationId });
    currentConversation = latest?.conversation || page.conversation;
    $("platform").textContent = "ChatGPT"; $("platform").className = "pill good";
    $("title").textContent = currentConversation.title || "ChatGPT 会话";
    $("conversationId").textContent = currentConversation.conversationId;
    $("archive").disabled = false;
    $("revision").textContent = currentConversation.lastArchivedRevision || "—";
    const response = await chrome.runtime.sendMessage({ type: "GET_ANNOTATIONS", conversationId: currentConversation.conversationId });
    const annotations = response?.annotations || [];
    $("annotationCount").textContent = annotations.filter((a) => a.status !== "retracted").length;
    renderAnnotations(annotations);
  } else {
    currentConversation = null;
    $("platform").textContent = "未识别"; $("platform").className = "pill muted";
    $("title").textContent = "请打开一个 ChatGPT 会话";
    $("conversationId").textContent = "支持 chatgpt.com 与 chat.openai.com";
    $("archive").disabled = true;
    $("annotationCount").textContent = "0";
    $("revision").textContent = "—";
    $("annotations").innerHTML = '<p class="hint">当前页面尚未识别为受支持的会话。</p>';
  }
  const summary = await chrome.runtime.sendMessage({ type: "GET_SUMMARY" });
  $("pendingCount").textContent = (summary?.summary?.pendingJobs || 0) + (summary?.summary?.failedJobs || 0);
}
function renderAnnotations(items) {
  const root = $("annotations"); root.replaceChildren();
  const visible = items.filter((a) => a.status !== "retracted").sort((a,b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,8);
  if (!visible.length) { root.innerHTML = '<p class="hint">当前会话还没有标记。选中文本或将鼠标移到消息上即可标记。</p>'; return; }
  for (const item of visible) {
    const row = document.createElement("div"); row.className = "annotation";
    const type = document.createElement("div"); type.className = "type"; type.textContent = TYPE_LABELS[item.annotation_type] || item.annotation_type;
    const quote = document.createElement("div"); quote.className = "quote"; quote.textContent = item.selected_text || "整条消息";
    row.append(type, quote);
    if (item.note || item.tags?.length) { const note = document.createElement("div"); note.className = "note"; note.textContent = [item.note, ...(item.tags || [])].filter(Boolean).join(" · "); row.append(note); }
    const sync = document.createElement("div"); sync.className = "note"; sync.textContent = item.local_sync?.state === "synced" ? `已同步 · Annotation Revision ${item.local_sync.hubRevision || "—"}` : "仅本地保存 / 等待归档同步"; row.append(sync);
    const controls = document.createElement("div"); controls.className = "annotation-controls";
    const edit = document.createElement("button"); edit.className = "text-button"; edit.textContent = "编辑";
    edit.addEventListener("click", async () => {
      const note = window.prompt("编辑个人批注（留空表示不修改原文片段）", item.note || "");
      if (note === null) return;
      const tagsText = window.prompt("标签（逗号分隔）", (item.tags || []).join(", "));
      if (tagsText === null) return;
      const result = await chrome.runtime.sendMessage({ type: "UPDATE_ANNOTATION", annotationId: item.annotation_id, patch: { note, tags: tagsText.split(/[,，]/).map((x) => x.trim()).filter(Boolean) } });
      showMessage(result?.ok ? "批注已更新并保存在本地。" : result?.error || "更新失败。");
      if (result?.ok) await refreshCurrentPageAnnotations();
      await load();
    });
    const retract = document.createElement("button"); retract.className = "text-button"; retract.textContent = "撤销";
    retract.addEventListener("click", async () => {
      if (!window.confirm("撤销这条标记？原始记录会保留，知识库同步状态将更新为已撤销。")) return;
      const result = await chrome.runtime.sendMessage({ type: "RETRACT_ANNOTATION", annotationId: item.annotation_id });
      showMessage(result?.ok ? "标记已撤销。" : result?.error || "撤销失败。");
      if (result?.ok) await refreshCurrentPageAnnotations();
      await load();
    });
    controls.append(edit, retract); row.append(controls);
    root.append(row);
  }
}

async function refreshCurrentPageAnnotations() {
  const tab = await activeTab();
  if (!tab?.id || !currentConversation?.conversationId) return;
  await chrome.tabs.sendMessage(tab.id, { type: "REFRESH_ANNOTATIONS", conversationId: currentConversation.conversationId }).catch(() => undefined);
}

$("archive").addEventListener("click", async () => {
  const tab = await activeTab(); if (!tab?.id) return;
  $("archive").disabled = true; $("archive").textContent = "正在采集并归档…";
  try {
    const result = await chrome.tabs.sendMessage(tab.id, { type: "CAPTURE_AND_ARCHIVE" });
    if (!result?.ok) showMessage(result?.error || "归档任务未能启动。");
    else {
      const job = result.archive;
      const revision = job?.result?.revision;
      const label = job?.status === "complete" && !job?.payloadTruncated ? `归档完成（Revision ${revision ?? "已确认"}）。` : job?.status === "complete" && job?.payloadTruncated ? `归档完成，但超长内容已按安全上限截断（Revision ${revision ?? "已确认"}）。` : job?.status === "retry" ? "归档已进入本地待重试队列。" : `归档部分完成（${job?.status || "状态未知"}），请检查同步状态。`;
      showMessage(label);
    }
  } catch (error) { showMessage(`无法启动归档：${error.message}`); }
  setTimeout(() => { $("archive").disabled = !currentConversation; $("archive").textContent = "结束讨论并归档"; void load(); }, 1200);
});
$("testBridge").addEventListener("click", async () => {
  $("bridgeStatus").textContent = "检测中";
  try {
    const result = await chrome.runtime.sendMessage({ type: "TEST_BRIDGE" });
    if (!result?.ok) {
      $("bridgeStatus").textContent = "连接失败"; $("bridgeStatus").className = "pill bad";
      $("bridgeMessage").textContent = [result?.error, result?.code, result?.status ? `HTTP ${result.status}` : "", result?.details].filter(Boolean).join("\n");
      return;
    }
    $("bridgeStatus").textContent = result.authenticated ? "已连接" : "未配对";
    $("bridgeStatus").className = `pill ${result.authenticated ? "good" : "muted"}`;
    $("bridgeMessage").textContent = result.message || `Bridge 状态：${result.health?.status || "unknown"}`;
  } catch (error) {
    $("bridgeStatus").textContent = "连接失败"; $("bridgeStatus").className = "pill bad"; $("bridgeMessage").textContent = error.message;
  }
});
$("diagnose").addEventListener("click", load);
$("testUi").addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    if (!tab?.id) throw new Error("没有找到当前标签页。");
    const result = await chrome.tabs.sendMessage(tab.id, { type: "TEST_FLOATING_UI" });
    if (!result?.ok) throw new Error(result?.error || "页面脚本未响应。");
    const d = result.diagnostics || {};
    showMessage(`浮窗测试已触发；消息节点 ${d.detectedMessageNodes ?? "未知"} 个。请查看 ChatGPT 页面右上角。`);
  } catch (error) { showMessage(`浮窗测试失败：${error.message}`); }
});
$("retry").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({ type: "RETRY_PENDING" });
  showMessage(`已检查待同步队列：${result?.results?.length || 0} 项任务。`);
  await refreshCurrentPageAnnotations();
  await load();
});
$("refresh").addEventListener("click", load);
$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
void load();
