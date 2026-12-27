(() => {
  if (window.__thoughtCaptureInstalled) return;
  window.__thoughtCaptureInstalled = true;

  const PLATFORM = "chatgpt";
  const ADAPTER_VERSION = "chatgpt-adapter/0.1.3";
  const ACTIONS = [
    ["must_keep", "重点保留"], ["agree", "赞同"], ["disagree", "反对"],
    ["follow_up", "追问"], ["note", "批注"], ["exclude", "排除"], ["tag", "标签"]
  ];
  let conversation = null;
  let contextPromise = null;
  let currentTarget = null;
  let hoveredMessage = null;
  let toolbarHost = null;
  let shadow = null;
  let actionBar = null;
  let toastTimer = null;
  let lastUrl = location.href;
  let annotationOverlay = null;
  let localAnnotations = [];
  let annotationRenderTimer = null;
  let activeDetailCard = null;

  function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
  function safeUrl(value) {
    try {
      const url = new URL(value, location.href);
      if (!(["https:", "http:"].includes(url.protocol))) return null;
      for (const key of [...url.searchParams.keys()]) if (/(token|key|secret|password|session|cookie|authorization)/i.test(key)) url.searchParams.delete(key);
      url.hash = "";
      return url.toString();
    } catch { return null; }
  }
  function detectPage() {
    const url = new URL(location.href);
    if (!(["chatgpt.com", "chat.openai.com"].includes(url.hostname))) return null;
    const match = url.pathname.match(/\/c\/([^/?#]+)/);
    return { platform: PLATFORM, providerConversationId: match ? decodeURIComponent(match[1]) : null, url: safeUrl(location.href), ready: !!match };
  }
  function ensureToolbar() {
    if (toolbarHost?.isConnected) return;
    toolbarHost = document.createElement("div");
    toolbarHost.id = "thought-capture-shadow-host";
    toolbarHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;inset:0;width:100vw;height:100vh;pointer-events:none;";
    document.documentElement.appendChild(toolbarHost);
    shadow = toolbarHost.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      :host{all:initial;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f7f7f7}
      .bar{position:fixed;display:flex;flex-wrap:wrap;gap:5px;max-width:min(420px,calc(100vw - 24px));max-height:min(55vh,420px);overflow:auto;padding:8px;background:#202124;border:1px solid #555;border-radius:11px;box-shadow:0 8px 28px #0005;pointer-events:auto}
      button{border:0;border-radius:7px;padding:7px 9px;background:#383a3f;color:#fff;font-size:12px;cursor:pointer;white-space:nowrap}
      button:hover{background:#50535a} button:disabled{opacity:.55;cursor:wait} button.primary{background:#2563eb} button.close{background:transparent;color:#bbb}
      .drag-handle{cursor:grab;user-select:none;touch-action:none}.drag-handle:active{cursor:grabbing}
      .editor{display:flex;gap:6px;width:100%;align-items:flex-start}.editor textarea{width:min(260px,58vw);min-height:58px;resize:vertical;border:1px solid #666;border-radius:7px;background:#111;color:#fff;padding:7px;font:12px/1.45 inherit}
      .toast{position:fixed;right:20px;bottom:20px;background:#202124;color:white;padding:10px 14px;border-radius:9px;box-shadow:0 5px 22px #0005;font-size:13px;pointer-events:none;max-width:340px}
      .hint{font-size:11px;color:#bbb;padding:3px 5px;width:100%}
      .annotation-detail-card{position:fixed;display:flex;flex-direction:column;gap:9px;width:min(360px,calc(100vw - 24px));max-height:min(62vh,460px);overflow:auto;padding:12px;background:#202124;color:#f7f7f7;border:1px solid #60636a;border-radius:12px;box-shadow:0 10px 34px #0007;pointer-events:auto;z-index:2147483647;font-size:13px;line-height:1.5}
      .annotation-detail-head{display:flex;align-items:center;gap:8px;font-weight:650}
      .annotation-color-dot{width:10px;height:10px;border-radius:50%;flex:none}
      .annotation-detail-head .spacer{flex:1}
      .annotation-detail-card button{border:0;border-radius:7px;padding:5px 9px;background:#383a3f;color:#fff;cursor:pointer}
      .annotation-detail-quote{padding:9px 10px;border-left:3px solid #d9ad38;background:#ffffff0b;border-radius:4px;white-space:pre-wrap;overflow-wrap:anywhere}
      .annotation-detail-note{white-space:pre-wrap;overflow-wrap:anywhere;color:#e2e2e2}
      .annotation-detail-label{font-size:11px;color:#aeb3bc}
      .annotation-detail-tags{display:flex;flex-wrap:wrap;gap:5px}
      .annotation-detail-tag{border-radius:99px;padding:2px 8px;background:#ffffff16;color:#e6e6e6;font-size:11px}
      .annotation-detail-foot{font-size:11px;color:#9ca3af;border-top:1px solid #ffffff1c;padding-top:7px}
      .annotation-overlap-tabs{display:flex;gap:5px;flex-wrap:wrap}
      .annotation-overlap-tabs button{font-size:11px;padding:5px 8px;background:#30333a;border:1px solid #4a4e57}
      .annotation-overlap-tabs button[aria-pressed="true"]{background:#3e4d70;border-color:#7197e8}
      .annotation-detail-actions{display:flex;gap:7px;flex-wrap:wrap}
      .annotation-detail-actions button.primary,.annotation-edit-actions button.primary{background:#2563eb}
      .annotation-detail-actions button.danger,.annotation-edit-actions button.danger{background:#8f3434}
      .annotation-edit-form{display:flex;flex-direction:column;gap:7px}
      .annotation-edit-form label{font-size:11px;color:#aeb3bc}
      .annotation-edit-form select,.annotation-edit-form textarea,.annotation-edit-form input{box-sizing:border-box;width:100%;border:1px solid #555b66;border-radius:7px;background:#111318;color:#f7f7f7;padding:8px;font:12px/1.45 inherit}
      .annotation-edit-form textarea{min-height:76px;resize:vertical}
      .annotation-edit-actions{display:flex;gap:7px;flex-wrap:wrap}
      .annotation-retract-confirm{display:flex;flex-direction:column;gap:8px;padding:9px;border:1px solid #8f3434;border-radius:8px;background:#6d252522}
      .annotation-retract-confirm .hint{padding:0;white-space:normal}
    `;
    shadow.appendChild(style);
  }
  function toast(message) {
    ensureToolbar();
    shadow.querySelector(".toast")?.remove();
    const el = document.createElement("div"); el.className = "toast"; el.textContent = message; shadow.appendChild(el);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 2600);
  }
  const ANNOTATION_LABELS = {
    must_keep: { label: "重点保留", color: "#f5c84c" },
    agree: { label: "赞同", color: "#5bc78b" },
    disagree: { label: "反对", color: "#ef7777" },
    follow_up: { label: "追问", color: "#75b7ff" },
    note: { label: "批注", color: "#b99afb" },
    exclude: { label: "排除", color: "#9ca3af" },
    tag: { label: "标签", color: "#f5a45d" }
  };

  function closeAnnotationDetail() {
    activeDetailCard?.remove();
    activeDetailCard = null;
  }

  function showAnnotationDetail(annotation, rect, overlappingAnnotations = []) {
    ensureToolbar();
    closeAnnotationDetail();
    const initialItems = [...new Map(
      [annotation, ...(Array.isArray(overlappingAnnotations) ? overlappingAnnotations : [])]
        .filter((item) => item && item.status !== "retracted" && item.annotation_id)
        .map((item) => [item.annotation_id, item])
    ).values()];
    if (!initialItems.length) return;

    let selectedId = annotation.annotation_id;
    const card = document.createElement("div");
    card.className = "annotation-detail-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "标记详情");

    const head = document.createElement("div");
    head.className = "annotation-detail-head";
    const dot = document.createElement("span");
    dot.className = "annotation-color-dot";
    const label = document.createElement("span");
    const spacer = document.createElement("span"); spacer.className = "spacer";
    const close = document.createElement("button"); close.type = "button"; close.textContent = "关闭";
    close.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); closeAnnotationDetail(); });
    head.append(dot, label, spacer, close);
    card.appendChild(head);

    const overlapTabs = document.createElement("div");
    overlapTabs.className = "annotation-overlap-tabs";
    if (initialItems.length > 1) {
      const hint = document.createElement("div");
      hint.className = "annotation-detail-label";
      hint.textContent = `此处有 ${initialItems.length} 条重叠标记，可切换查看：`;
      card.appendChild(hint);
      card.appendChild(overlapTabs);
    }
    const body = document.createElement("div");
    body.className = "annotation-detail-body";
    body.style.cssText = "display:flex;flex-direction:column;gap:9px;";
    card.appendChild(body);
    shadow.appendChild(card);
    activeDetailCard = card;

    const currentItems = () => initialItems
      .map((item) => localAnnotations.find((latest) => latest.annotation_id === item.annotation_id) || item)
      .filter((item) => item.status !== "retracted");

    function positionCard() {
      requestAnimationFrame(() => {
        if (!card.isConnected) return;
        const box = card.getBoundingClientRect();
        const gap = 10, padding = 12;
        const anchor = rect || { top: 80, bottom: 100, left: 20, right: 40 };
        let top = anchor.bottom + gap;
        if (top + box.height > window.innerHeight - padding) top = anchor.top - box.height - gap;
        top = clamp(top, padding, Math.max(padding, window.innerHeight - box.height - padding));
        let left = clamp(anchor.left, padding, Math.max(padding, window.innerWidth - box.width - padding));
        card.style.top = `${top}px`;
        card.style.left = `${left}px`;
      });
    }

    function fieldLabel(text) {
      const el = document.createElement("label");
      el.textContent = text;
      return el;
    }

    function renderBody(current) {
      body.replaceChildren();
      const meta = ANNOTATION_LABELS[current.annotation_type] || ANNOTATION_LABELS.note;
      dot.style.background = meta.color;
      label.textContent = `Thought Capture · ${meta.label}`;

      if (initialItems.length > 1) {
        overlapTabs.replaceChildren();
        for (const item of currentItems()) {
          const itemMeta = ANNOTATION_LABELS[item.annotation_type] || ANNOTATION_LABELS.note;
          const tab = document.createElement("button");
          tab.type = "button";
          const quotePreview = String(item.selected_text || "整条消息").slice(0, 12);
          tab.textContent = `${itemMeta.label} · ${quotePreview}${String(item.selected_text || "").length > 12 ? "…" : ""}`;
          tab.title = `${itemMeta.label}：${item.selected_text || "整条消息"}`;
          tab.setAttribute("aria-pressed", item.annotation_id === current.annotation_id ? "true" : "false");
          tab.addEventListener("click", (event) => {
            event.preventDefault(); event.stopPropagation();
            selectedId = item.annotation_id;
            renderBody(item);
          });
          overlapTabs.appendChild(tab);
        }
      }

      const quoteLabel = document.createElement("div");
      quoteLabel.className = "annotation-detail-label";
      quoteLabel.textContent = "标记原文";
      const quote = document.createElement("div");
      quote.className = "annotation-detail-quote";
      quote.style.borderLeftColor = meta.color;
      quote.textContent = current.selected_text || "整条消息标记";
      body.append(quoteLabel, quote);

      if (current.note) {
        const noteLabel = document.createElement("div");
        noteLabel.className = "annotation-detail-label";
        noteLabel.textContent = current.annotation_type === "follow_up" ? "后续追问" : current.annotation_type === "note" ? "我的批注" : "附加说明";
        const note = document.createElement("div");
        note.className = "annotation-detail-note";
        note.textContent = current.note;
        body.append(noteLabel, note);
      }
      if (Array.isArray(current.tags) && current.tags.length) {
        const tagLabel = document.createElement("div");
        tagLabel.className = "annotation-detail-label";
        tagLabel.textContent = "标签";
        const tags = document.createElement("div");
        tags.className = "annotation-detail-tags";
        for (const value of current.tags) {
          const tag = document.createElement("span");
          tag.className = "annotation-detail-tag";
          tag.textContent = value;
          tags.appendChild(tag);
        }
        body.append(tagLabel, tags);
      }

      const foot = document.createElement("div");
      foot.className = "annotation-detail-foot";
      const syncState = current.local_sync?.state === "synced"
        ? `已同步至 Obsidian · Annotation Revision ${current.local_sync.hubRevision || "—"}`
        : current.local_sync?.lastError
          ? "本地已保存 · 等待同步重试"
          : "已保存在浏览器本地";
      const date = current.updated_at || current.created_at;
      foot.textContent = [syncState, date ? new Date(date).toLocaleString() : ""].filter(Boolean).join(" · ");
      body.appendChild(foot);

      const actions = document.createElement("div");
      actions.className = "annotation-detail-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "primary";
      edit.textContent = "编辑附加信息";
      edit.addEventListener("click", (event) => {
        event.preventDefault(); event.stopPropagation();
        renderEditor(current);
      });
      const retract = document.createElement("button");
      retract.type = "button";
      retract.className = "danger";
      retract.textContent = "取消标记";
      retract.addEventListener("click", (event) => {
        event.preventDefault(); event.stopPropagation();
        renderRetractConfirmation(current);
      });
      actions.append(edit, retract);
      body.appendChild(actions);
      positionCard();
    }

    function renderEditor(current) {
      body.replaceChildren();
      const form = document.createElement("div");
      form.className = "annotation-edit-form";

      const typeLabel = fieldLabel("标记类型");
      const typeSelect = document.createElement("select");
      typeSelect.setAttribute("aria-label", "标记类型");
      for (const [value, title] of ACTIONS) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = title;
        option.selected = value === current.annotation_type;
        typeSelect.appendChild(option);
      }
      form.append(typeLabel, typeSelect);

      const noteLabel = fieldLabel("批注 / 追问 / 附加说明");
      const noteInput = document.createElement("textarea");
      noteInput.setAttribute("aria-label", "批注或追问内容");
      noteInput.value = current.note || "";
      noteInput.placeholder = typeSelect.value === "follow_up" ? "编辑后续追问…" : "编辑个人批注或补充说明…";
      typeSelect.addEventListener("change", () => {
        noteInput.placeholder = typeSelect.value === "follow_up" ? "编辑后续追问…" : "编辑个人批注或补充说明…";
      });
      form.append(noteLabel, noteInput);

      const tagsLabel = fieldLabel("标签（多个标签用逗号分隔）");
      const tagsInput = document.createElement("input");
      tagsInput.type = "text";
      tagsInput.setAttribute("aria-label", "标签");
      tagsInput.value = (current.tags || []).join(", ");
      tagsInput.placeholder = "核心观点, 待展开";
      form.append(tagsLabel, tagsInput);

      const actions = document.createElement("div");
      actions.className = "annotation-edit-actions";
      const save = document.createElement("button");
      save.type = "button";
      save.className = "primary";
      save.textContent = "保存修改";
      save.addEventListener("click", async (event) => {
        event.preventDefault(); event.stopPropagation();
        save.disabled = true;
        save.textContent = "保存中…";
        const tags = [...new Set(tagsInput.value.split(/[,，;；]/).map((value) => value.trim()).filter(Boolean))].slice(0, 50);
        try {
          const response = await chrome.runtime.sendMessage({
            type: "UPDATE_ANNOTATION",
            annotationId: current.annotation_id,
            patch: { annotationType: typeSelect.value, note: noteInput.value.trim(), tags }
          });
          if (!response?.ok) throw new Error(response?.error || "更新失败。");
          await refreshLocalAnnotations();
          const updated = localAnnotations.find((item) => item.annotation_id === current.annotation_id);
          if (!updated) throw new Error("更新成功，但未能重新读取本地标记。");
          const latestOverlaps = currentItems().map((item) => localAnnotations.find((x) => x.annotation_id === item.annotation_id) || item).filter((item) => item.status !== "retracted");
          showAnnotationDetail(updated, rect, latestOverlaps);
          toast(updated.local_sync?.state === "synced" ? "标记已修改并同步至 Obsidian。" : "标记已修改并保存在本地，等待同步。");
        } catch (error) {
          toast(`修改失败：${error.message}`);
          save.disabled = false;
          save.textContent = "保存修改";
        }
      });
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = "清空附加信息";
      clear.addEventListener("click", (event) => {
        event.preventDefault(); event.stopPropagation();
        noteInput.value = "";
        tagsInput.value = "";
        noteInput.focus();
      });
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "返回";
      cancel.addEventListener("click", (event) => {
        event.preventDefault(); event.stopPropagation();
        renderBody(current);
      });
      actions.append(save, clear, cancel);
      form.appendChild(actions);
      body.appendChild(form);
      positionCard();
    }

    function renderRetractConfirmation(current) {
      body.replaceChildren();
      const confirmBox = document.createElement("div");
      confirmBox.className = "annotation-retract-confirm";
      const message = document.createElement("div");
      message.className = "hint";
      message.textContent = "取消后，这条高亮会立即从页面消失。Obsidian 会保留撤销状态和历史记录，不会物理删除原始记录。";
      const actions = document.createElement("div");
      actions.className = "annotation-edit-actions";
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "danger";
      confirm.textContent = "确认取消标记";
      confirm.addEventListener("click", async (event) => {
        event.preventDefault(); event.stopPropagation();
        confirm.disabled = true;
        confirm.textContent = "处理中…";
        try {
          const response = await chrome.runtime.sendMessage({ type: "RETRACT_ANNOTATION", annotationId: current.annotation_id });
          if (!response?.ok) throw new Error(response?.error || "撤销失败。");
          await refreshLocalAnnotations();
          const remaining = currentItems().map((item) => localAnnotations.find((x) => x.annotation_id === item.annotation_id) || item).filter((item) => item.status !== "retracted");
          if (remaining.length) showAnnotationDetail(remaining[0], rect, remaining);
          else closeAnnotationDetail();
          toast("标记已取消；历史记录仍保留。");
        } catch (error) {
          toast(`取消标记失败：${error.message}`);
          confirm.disabled = false;
          confirm.textContent = "确认取消标记";
        }
      });
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "返回";
      cancel.addEventListener("click", (event) => {
        event.preventDefault(); event.stopPropagation();
        renderBody(current);
      });
      actions.append(confirm, cancel);
      confirmBox.append(message, actions);
      body.appendChild(confirmBox);
      positionCard();
    }

    renderBody(currentItems().find((item) => item.annotation_id === selectedId) || currentItems()[0]);
  }

  function closeAnnotationDetailOnOutside(event) {
    if (activeDetailCard && !isToolbarTarget(event.target)) closeAnnotationDetail();
  }

  function scheduleAnnotationRender() {
    if (!annotationOverlay || !localAnnotations.length) return;
    clearTimeout(annotationRenderTimer);
    annotationRenderTimer = setTimeout(() => { void annotationOverlay.render(); }, 260);
  }

  async function refreshLocalAnnotations() {
    if (!conversation) {
      localAnnotations = [];
      await annotationOverlay?.setAnnotations([]);
      closeAnnotationDetail();
      return;
    }
    const conversationId = conversation.conversationId;
    try {
      const response = await chrome.runtime.sendMessage({ type: "GET_ANNOTATIONS", conversationId });
      if (!response?.ok || conversation?.conversationId !== conversationId) return;
      localAnnotations = Array.isArray(response.annotations) ? response.annotations : [];
      await annotationOverlay?.setAnnotations(localAnnotations);
    } catch (error) {
      console.warn("Thought Capture: unable to refresh local annotations", error);
    }
  }

  function findMessageElement(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    if (!element) return null;
    // Current ChatGPT shell/search-unit renderer (2026 rollout). Prefer the
    // role-bearing search unit over its inner bubble/markdown so one target
    // maps to one logical message and the role can be inferred from the unit key.
    const selectors = [
      "[data-message-author-role]",
      "[data-chatgpt-search-unit-key]",
      "[data-content-search-unit-key]",
      "[data-conversation-role]",
      "[data-user-message-bubble]",
      '[data-markdown-text-style="assistant-message"]',
      "[data-message-id]",
      '[data-testid^="conversation-turn-"]',
      "[data-turn-key]",
      "[data-turn-id]"
    ];
    for (const selector of selectors) {
      const match = element.closest(selector);
      if (match) return match;
    }
    const article = element.closest("article");
    if (article && article.querySelector(".markdown, .prose, [data-message-content], .text-message")) return article;
    return null;
  }
  function isToolbarTarget(node) {
    if (!node) return false;
    // Shadow DOM descendants are not ordinary DOM descendants of the host.
    return node === toolbarHost || !!toolbarHost?.contains(node) || !!shadow?.contains(node) || node.getRootNode?.() === shadow;
  }
  function searchUnitRole(node) {
    const key = node?.getAttribute?.("data-chatgpt-search-unit-key") ||
      node?.getAttribute?.("data-content-search-unit-key") || "";
    return /:(user|assistant)$/.exec(key)?.[1] || "";
  }
  function pageDiagnostics() {
    const roleNodes = document.querySelectorAll("[data-message-author-role]").length;
    const turnNodes = document.querySelectorAll('[data-testid^="conversation-turn-"]').length;
    const messageIdNodes = document.querySelectorAll("[data-message-id]").length;
    const articleNodes = [...document.querySelectorAll("article")].filter((node) => node.querySelector(".markdown, .prose, [data-message-content], .text-message")).length;
    const shellTurnNodes = document.querySelectorAll('[data-app-shell-main-surface] [data-thread-find-target="conversation"] [data-turn-key], [data-thread-find-target="conversation"] [data-turn-key]').length;
    const contentSearchUnits = document.querySelectorAll("[data-content-search-unit-key]").length;
    const chatgptSearchUnits = document.querySelectorAll("[data-chatgpt-search-unit-key]").length;
    const conversationRoleNodes = document.querySelectorAll("[data-conversation-role]").length;
    const userBubbles = document.querySelectorAll("[data-user-message-bubble]").length;
    const assistantMarkdown = document.querySelectorAll('[data-markdown-text-style="assistant-message"]').length;
    return {
      contentScriptReady: true,
      conversationReady: !!conversation,
      roleNodes,
      turnNodes,
      messageIdNodes,
      articleNodes,
      shellTurnNodes,
      contentSearchUnits,
      chatgptSearchUnits,
      conversationRoleNodes,
      userBubbles,
      assistantMarkdown,
      detectedMessageNodes: collectMessageNodes().length,
      annotationOverlay: annotationOverlay?.getStats?.() || { supported: !!(window.CSS?.highlights && window.Highlight), total: localAnnotations.length, rendered: 0, unresolved: localAnnotations.length },
      urlHost: location.hostname
    };
  }
  function roleOf(node) {
    const directRole = (element) => {
      if (!element?.getAttribute) return "";
      return element.getAttribute("data-message-author-role") ||
        element.getAttribute("data-conversation-role") ||
        element.getAttribute("data-turn") || "";
    };
    let value = directRole(node);
    if (!value) {
      const roleNode = node?.querySelector?.("[data-message-author-role], [data-conversation-role], [data-turn]");
      value = directRole(roleNode);
    }
    if (!value) value = searchUnitRole(node);
    if (!value) value = searchUnitRole(node?.closest?.("[data-chatgpt-search-unit-key], [data-content-search-unit-key]"));
    if (!value && (node?.matches?.("[data-user-message-bubble]") || node?.querySelector?.("[data-user-message-bubble]"))) value = "user";
    if (!value && (node?.matches?.('[data-markdown-text-style="assistant-message"]') || node?.querySelector?.('[data-markdown-text-style="assistant-message"]'))) value = "assistant";
    if (!value && node?.closest?.(".user-turn")) value = "user";
    if (!value && node?.closest?.(".agent-turn")) value = "assistant";
    if (["user", "assistant", "system", "tool"].includes(value)) return value;
    return "unknown";
  }
  function providerMessageIdOf(node) {
    const direct = node?.getAttribute?.("data-message-id") || node?.closest?.("[data-message-id]")?.getAttribute("data-message-id") || node?.querySelector?.("[data-message-id]")?.getAttribute("data-message-id");
    if (direct) return direct;
    const selected = node?.getAttribute?.("data-chatgpt-selection-message-id") || node?.querySelector?.("[data-chatgpt-selection-message-id]")?.getAttribute("data-chatgpt-selection-message-id");
    if (selected) return selected;
    const listed = node?.getAttribute?.("data-chatgpt-search-message-ids") || node?.querySelector?.("[data-chatgpt-search-message-ids]")?.getAttribute("data-chatgpt-search-message-ids") || "";
    const listedId = listed.trim().split(/\s+/).find(Boolean);
    return listedId || null;
  }
  function turnIdentityOf(node) {
    const turn = node?.closest?.("[data-turn-key]");
    const key = turn?.getAttribute("data-turn-key");
    if (key && !/^fallback-turn-\d+$/.test(key)) return key;
    const contentTurn = node?.closest?.("[data-content-search-turn-key]")?.getAttribute("data-content-search-turn-key");
    if (contentTurn && !/^fallback-turn-\d+$/.test(contentTurn)) return contentTurn;
    return node?.closest?.("[data-turn-id]")?.getAttribute("data-turn-id") || node?.closest?.('[data-testid^="conversation-turn-"]')?.getAttribute("data-testid") || null;
  }
  function contentRootOf(node) {
    if (!node) return null;
    const role = roleOf(node);
    const selectors = role === "user"
      ? '[data-testid="collapsible-user-message-content"], [data-user-message-bubble] .whitespace-pre-wrap, [data-user-message-bubble], .whitespace-pre-wrap, .markdown.prose, .markdown, .prose, [data-message-content], .text-message'
      : role === "assistant"
        ? '[data-markdown-text-style="assistant-message"], .markdown.prose, .markdown, .prose, [data-message-content], .text-message'
        : '.markdown.prose, .markdown, .prose, [data-message-content], .text-message, [data-user-message-bubble]';
    if (node.matches?.(selectors)) return node;
    return node.querySelector?.(selectors) || node;
  }
  function messageTextOf(node) {
    const content = contentRootOf(node);
    return String(content?.innerText || content?.textContent || "").replace(/\u00a0/g, " ").trim();
  }
  function contentBlocksOf(node) {
    const content = node.querySelector(".markdown, .prose, [data-message-content], .text-message") || node;
    const blocks = [];
    let text = "";
    const flush = () => { const value = text.replace(/[ \t]+\n/g, "\n").trim(); if (value) blocks.push({ type: "text", text: value }); text = ""; };
    const walk = (el) => {
      for (const child of [...el.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) { text += child.textContent || ""; continue; }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = child.tagName.toLowerCase();
        if (tag === "pre") {
          flush();
          const code = child.querySelector("code") || child;
          const languageClass = [...(code.classList || [])].find((x) => x.startsWith("language-"));
          blocks.push({ type: "code", language: languageClass ? languageClass.slice(9) : "", text: code.innerText || code.textContent || "" });
          continue;
        }
        if (tag === "table") {
          flush();
          const rows = [...child.querySelectorAll("tr")].map((row) => [...row.querySelectorAll("th,td")].map((cell) =>
            String(cell.innerText || cell.textContent || "").replace(/\s*\n\s*/g, "<br>").replace(/\|/g, "\\|").trim()
          ));
          if (rows.length) {
            const width = Math.max(...rows.map((row) => row.length));
            const normalized = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] || ""));
            const header = normalized[0];
            const markdown = [
              `| ${header.join(" | ")} |`,
              `| ${header.map(() => "---").join(" | ")} |`,
              ...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`)
            ].join("\n");
            blocks.push({ type: "table", markdown, text: markdown });
          }
          continue;
        }
        if (child.matches?.(".katex, mjx-container, [data-latex]")) {
          flush();
          const latex = child.getAttribute("data-latex") || child.querySelector('annotation[encoding="application/x-tex"]')?.textContent || child.getAttribute("aria-label") || child.innerText || child.textContent || "";
          if (latex.trim()) blocks.push({ type: "math", text: `\\(${latex.trim()}\\)` });
          continue;
        }
        if (tag === "img") {
          flush();
          const url = safeUrl(child.currentSrc || child.src);
          if (url) blocks.push({ type: "image", url, alt: child.alt || "image", text: child.alt || "image" });
          continue;
        }
        if (tag === "a") {
          const href = safeUrl(child.href);
          const label = (child.innerText || child.textContent || "").trim();
          const isFile = /\.(pdf|docx?|xlsx?|pptx?|csv|zip|png|jpe?g|webp)(?:$|\?)/i.test(child.href || "") || /download/i.test(child.getAttribute("download") || "");
          const isCitation = !!child.closest('[data-testid*="citation"], [class*="citation"], [class*="source-link"]');
          if (href && (isFile || isCitation)) {
            flush();
            blocks.push(isFile
              ? { type: "file", url: href, filename: child.getAttribute("download") || label || "attachment", text: label || "attachment" }
              : { type: "citation", url: href, title: label || href, text: `[${label || href}](${href})` });
            continue;
          }
        }
        if (["br", "p", "div", "li", "h1", "h2", "h3", "blockquote"].includes(tag)) text += "\n";
        walk(child);
        if (["p", "div", "li", "h1", "h2", "h3", "blockquote"].includes(tag)) text += "\n";
      }
    };
    walk(content);
    flush();
    if (!blocks.length) {
      const fallback = messageTextOf(node);
      if (fallback) blocks.push({ type: "text", text: fallback });
    }
    return blocks;
  }
  async function stableLocalId(prefix, seed) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed));
    return `${prefix}_${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}`;
  }
  const shaId = (seed) => stableLocalId("msg", seed);
  function fallbackMessageIdentity(node, convId, nodes = collectMessageNodes()) {
    const role = roleOf(node);
    const unitKey = node?.getAttribute?.("data-chatgpt-search-unit-key") || node?.getAttribute?.("data-content-search-unit-key");
    const turnKey = turnIdentityOf(node);
    // Prefer stable shell/unit keys over sequence and neighbouring text so
    // virtual scrolling or appended turns cannot re-key existing annotations.
    if (turnKey && role !== "unknown") return `shell:${turnKey}:${unitKey || role}:${role}`;
    if (unitKey && role !== "unknown" && !/^fallback-turn-\d+/.test(unitKey)) return `unit:${unitKey}:${role}`;
    const index = nodes.indexOf(node);
    const rawText = messageTextOf(node);
    const previous = index > 0 ? messageTextOf(nodes[index - 1]).slice(-100) : "";
    return `fallback:${convId}:${role}:${previous}:${rawText.slice(0, 200)}`;
  }
  async function getMessageData(node, sequence, convId, fallbackIdentity) {
    const role = roleOf(node);
    const providerMessageId = providerMessageIdOf(node);
    const rawText = messageTextOf(node);
    const identity = providerMessageId ? `provider:${providerMessageId}` : fallbackIdentity;
    return {
      message_id: await shaId(`${convId}:${identity}`),
      provider_message_id: providerMessageId,
      role,
      sequence,
      raw_text: rawText,
      content_blocks: contentBlocksOf(node)
    };
  }
  function findScrollContainer(lastNode) {
    // Current ChatGPT exposes the transcript scroller by semantic attribute.
    // Prefer it over guessing an arbitrary overflow-y ancestor such as the sidebar.
    const explicit = document.querySelector("[data-scroll-root]");
    if (explicit && explicit.scrollHeight > explicit.clientHeight + 100) return explicit;
    let current = lastNode?.parentElement;
    while (current && current !== document.body && current !== document.documentElement) {
      const style = getComputedStyle(current);
      if (current.scrollHeight > current.clientHeight + 100 && /(auto|scroll)/.test(style.overflowY)) return current;
      current = current.parentElement;
    }
    const root = document.scrollingElement;
    return root && root.scrollHeight > root.clientHeight + 100 ? root : null;
  }
  function collectMessageNodes() {
    const output = [];
    const seen = new Set();
    const add = (node) => {
      if (!node || seen.has(node)) return;
      const role = roleOf(node);
      if (!["user", "assistant", "system", "tool"].includes(role)) return;
      seen.add(node); output.push(node);
    };
    const unitSelector = "[data-chatgpt-search-unit-key], [data-content-search-unit-key]";
    const shellSelector = '[data-app-shell-main-surface] [data-thread-find-target="conversation"] [data-turn-key], [data-thread-find-target="conversation"] [data-turn-key]';
    let shells = [...document.querySelectorAll(shellSelector)];
    if (!shells.length) {
      shells = [...document.querySelectorAll("[data-turn-key]")]
        .filter((node) => !node.parentElement?.closest("[data-turn-key]"));
    }
    for (const shell of shells) {
      const units = [...shell.querySelectorAll(unitSelector)].filter((unit) => unit.closest("[data-turn-key]") === shell);
      if (units.length) {
        for (const unit of units) add(unit);
        // Some renderer variants mount assistant prose directly under the turn shell.
        const hasAssistantUnit = units.some((unit) => searchUnitRole(unit) === "assistant");
        if (!hasAssistantUnit) {
          for (const markdown of shell.querySelectorAll('[data-markdown-text-style="assistant-message"]')) {
            if (markdown.closest(unitSelector)) continue;
            add(markdown);
          }
        }
        continue;
      }
      for (const roleNode of shell.querySelectorAll('[data-conversation-role="user"], [data-conversation-role="assistant"], [data-user-message-bubble], [data-markdown-text-style="assistant-message"]')) {
        if (roleNode.closest("[data-turn-key]") !== shell) continue;
        add(roleNode);
      }
    }
    // Search units can also appear without the app-shell wrapper.
    if (!output.length) {
      for (const unit of document.querySelectorAll(unitSelector)) add(unit);
    }
    if (output.length) return output;

    // Legacy ChatGPT DOM fallbacks.
    const roleNodes = [...document.querySelectorAll("[data-message-author-role]")];
    const roleRoots = roleNodes.filter((node) => !node.parentElement?.closest("[data-message-author-role]"));
    if (roleRoots.length) return roleRoots;

    const turnRoleNodes = [...document.querySelectorAll('[data-turn="user"], [data-turn="assistant"], [data-conversation-role="user"], [data-conversation-role="assistant"]')];
    if (turnRoleNodes.length) return turnRoleNodes.filter((node) => !node.parentElement?.closest('[data-turn="user"], [data-turn="assistant"], [data-conversation-role="user"], [data-conversation-role="assistant"]'));

    const turnNodes = [...document.querySelectorAll('[data-testid^="conversation-turn-"], section[data-turn-id][data-turn]')];
    if (turnNodes.length) return turnNodes;

    const idNodes = [...document.querySelectorAll("[data-message-id]")];
    const idRoots = idNodes.filter((node) => !node.parentElement?.closest("[data-message-id]") &&
      (node.matches(".markdown, .prose, [data-message-content], .text-message") || node.querySelector(".markdown, .prose, [data-message-content], .text-message")));
    if (idRoots.length) return idRoots;

    const legacyClassNodes = [...document.querySelectorAll(".agent-turn, .user-turn")];
    if (legacyClassNodes.length) return legacyClassNodes;

    return [...document.querySelectorAll("article")].filter((node) =>
      node.querySelector(".markdown, .prose, [data-message-content], .text-message") &&
      !node.parentElement?.closest("article"));
  }
  async function extractAllMessages(convId) {
    const initialNodes = collectMessageNodes();
    if (!initialNodes.length) return { messages: [], complete: false };
    const scroller = findScrollContainer(initialNodes[initialNodes.length - 1]);
    const originalTop = scroller ? scroller.scrollTop : 0;
    const isDocumentScroller = scroller === document.scrollingElement;
    const setTop = (value) => { if (isDocumentScroller) window.scrollTo(0, value); else if (scroller) scroller.scrollTop = value; };
    const getTop = () => isDocumentScroller ? (window.scrollY || document.documentElement.scrollTop) : scroller?.scrollTop || 0;
    const records = new Map();
    let complete = true;
    try {
      if (scroller) setTop(0);
      let idle = 0;
      let previousTop = -1;
      for (let step = 0; step < (scroller ? 100 : 1); step++) {
        const nodes = collectMessageNodes();
        for (const node of nodes) {
          const role = roleOf(node); const providerId = providerMessageIdOf(node); const text = messageTextOf(node);
          const fallbackIdentity = fallbackMessageIdentity(node, convId, nodes);
          const key = providerId ? `${role}:${providerId}` : fallbackIdentity;
          if (!records.has(key)) records.set(key, { node: node.cloneNode(true), role, providerId, text, fallbackIdentity, sequence: records.size });
          else if (text.length > (records.get(key).text || "").length) records.set(key, { ...records.get(key), node: node.cloneNode(true), role, providerId, text, fallbackIdentity });
        }
        if (!scroller) break;
        const top = getTop();
        const atBottom = top + scroller.clientHeight >= scroller.scrollHeight - 8;
        if (atBottom) { idle += 1; if (idle >= 2) break; }
        if (top === previousTop && !atBottom) { idle += 1; if (idle >= 3) { complete = false; break; } }
        else idle = atBottom ? idle : 0;
        previousTop = top;
        setTop(Math.min(scroller.scrollHeight, top + Math.max(280, Math.floor(scroller.clientHeight * 0.78))));
        await delay(160);
        if (step === 99) complete = false;
      }
    } finally {
      if (scroller) { setTop(originalTop); await delay(80); }
    }
    const values = [...records.values()];
    if (values.length > 500) complete = false;
    // Keep the opening context and the newest turns when P1's 500-message cap is reached.
    const selectedValues = values.length > 500 ? [...values.slice(0, 50), ...values.slice(-450)] : values;
    const messages = [];
    for (let i = 0; i < selectedValues.length; i++) messages.push(await getMessageData(selectedValues[i].node, selectedValues[i].sequence, convId, selectedValues[i].fallbackIdentity));
    return { messages, complete, truncatedMessages: values.length > 500, originalMessageCount: values.length };
  }
  function collectVisibleEvents() {
    const selectors = [
      '[data-testid*="search-result"]', '[data-testid*="tool-call"]', '[data-testid*="tool-result"]',
      '[data-testid*="browser-search"]', '[data-testid*="code-interpreter"]'
    ];
    const found = [];
    for (const node of document.querySelectorAll(selectors.join(","))) {
      const text = String(node.innerText || node.textContent || "").trim();
      if (text) found.push({ type: "visible_tool_or_search_event", label: node.getAttribute("data-testid") || node.tagName.toLowerCase(), text: text.slice(0, 12000) });
    }
    return found.slice(0, 500);
  }
  async function collectAttachments(messages) {
    const output = [];
    for (const message of messages) {
      for (const block of message.content_blocks || []) {
        if (block.type === "image" || block.type === "file") {
          const source = block.url;
          output.push({
            attachment_id: await stableLocalId("att", `${message.message_id}:${source}`),
            message_id: message.message_id,
            filename: block.filename || block.alt || "attachment",
            mime_type: block.type === "image" ? "image/*" : "application/octet-stream",
            size_bytes: null,
            source_url: source,
            binary_status: "reference_only_p2"
          });
        }
      }
    }
    return output;
  }
  async function refreshContext() {
    if (contextPromise) return contextPromise;
    contextPromise = (async () => {
      const detected = detectPage();
      if (!detected?.ready) {
        conversation = null;
        await refreshLocalAnnotations();
        return null;
      }
      const response = await chrome.runtime.sendMessage({ type: "REGISTER_CONTEXT", meta: { ...detected, title: document.title } });
      if (response?.ok) {
        const changed = conversation?.conversationId !== response.conversation.conversationId;
        conversation = response.conversation;
        if (changed || !localAnnotations.length) await refreshLocalAnnotations();
      }
      return conversation;
    })();
    try { return await contextPromise; }
    finally { contextPromise = null; }
  }
  function nearestMessageSequence(messageNode) {
    const nodes = collectMessageNodes();
    return Math.max(0, nodes.indexOf(messageNode));
  }
  function rangeOffsets(root, range) {
    try {
      const before = range.cloneRange(); before.selectNodeContents(root); before.setEnd(range.startContainer, range.startOffset);
      const through = range.cloneRange(); through.selectNodeContents(root); through.setEnd(range.endContainer, range.endOffset);
      return { start: before.toString().length, end: through.toString().length };
    } catch { return { start: null, end: null }; }
  }
  function buildTarget(root, selectedText = "", range = null) {
    if (!conversation) return null;
    const role = roleOf(root); const providerId = providerMessageIdOf(root); const text = messageTextOf(root);
    const sequence = nearestMessageSequence(root);
    const identity = providerId ? `provider:${providerId}` : fallbackMessageIdentity(root, conversation.conversationId);
    const messageIdPromise = shaId(`${conversation.conversationId}:${identity}`);
    return messageIdPromise.then((messageId) => {
      let prefix = null, suffix = null, start = null, end = null;
      if (selectedText && range) {
        const contentRoot = contentRootOf(root) || root;
        const offsets = rangeOffsets(contentRoot, range);
        start = offsets.start; end = offsets.end;
        const content = contentRoot.textContent || "";
        const position = Number.isInteger(start) ? start : content.indexOf(selectedText);
        if (position >= 0) { prefix = content.slice(Math.max(0, position - 120), position); suffix = content.slice(position + selectedText.length, position + selectedText.length + 120); }
      }
      return { messageId, role, providerMessageId: providerId, sequence, text, selectedText: selectedText || null, prefix, suffix, start, end };
    });
  }
  function dismissActionBar() {
    if (actionBar?.isConnected) actionBar.remove();
    else shadow?.querySelector(".selection-action-bar")?.remove();
    actionBar = null;
    currentTarget = null;
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function placeFloatingBar(bar, anchorRect) {
    const padding = 12, gap = 12;
    const box = bar.getBoundingClientRect();
    const width = Math.min(box.width || 360, window.innerWidth - padding * 2);
    const height = Math.min(box.height || 80, window.innerHeight - padding * 2);
    let top = anchorRect.top - height - gap;
    let left = anchorRect.left;
    // Prefer above the selected text. If there is not enough room, move below;
    // only use a side position when neither vertical slot fits.
    if (top < padding) {
      const below = anchorRect.bottom + gap;
      if (below + height <= window.innerHeight - padding) top = below;
      else {
        const rightSpace = window.innerWidth - anchorRect.right;
        const leftSpace = anchorRect.left;
        if (rightSpace >= width + gap) { left = anchorRect.right + gap; top = anchorRect.top; }
        else if (leftSpace >= width + gap) { left = anchorRect.left - width - gap; top = anchorRect.top; }
        else top = clamp(anchorRect.top - height / 2, padding, window.innerHeight - height - padding);
      }
    }
    left = clamp(left, padding, Math.max(padding, window.innerWidth - width - padding));
    top = clamp(top, padding, Math.max(padding, window.innerHeight - height - padding));
    bar.style.left = `${left}px`;
    bar.style.top = `${top}px`;
    bar.style.right = "auto";
    bar.style.bottom = "auto";
  }
  function makeDraggable(panel, handle, { clickable = false } = {}) {
    if (!panel || !handle || handle.dataset.dragBound === "true") return;
    handle.dataset.dragBound = "true";
    handle.classList.add("drag-handle");
    if (clickable) {
      panel.addEventListener("click", (event) => {
        if (panel.dataset.dragMoved === "true") {
          event.preventDefault(); event.stopImmediatePropagation();
          delete panel.dataset.dragMoved;
        }
      }, true);
    }
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      if (event.target?.closest?.("textarea,input,select")) return;
      const start = panel.getBoundingClientRect();
      const startX = event.clientX, startY = event.clientY;
      let moved = false;
      try { handle.setPointerCapture(event.pointerId); } catch {}
      event.preventDefault();
      const onMove = (move) => {
        if (move.pointerId !== event.pointerId) return;
        const dx = move.clientX - startX, dy = move.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        const width = panel.getBoundingClientRect().width;
        const height = panel.getBoundingClientRect().height;
        panel.style.left = `${clamp(start.left + dx, 8, Math.max(8, window.innerWidth - width - 8))}px`;
        panel.style.top = `${clamp(start.top + dy, 8, Math.max(8, window.innerHeight - height - 8))}px`;
        panel.style.right = "auto"; panel.style.bottom = "auto";
      };
      const finish = (up) => {
        if (up.pointerId !== event.pointerId) return;
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", finish);
        handle.removeEventListener("pointercancel", finish);
        try { handle.releasePointerCapture(event.pointerId); } catch {}
        if (moved && clickable) {
          panel.dataset.dragMoved = "true";
          setTimeout(() => { delete panel.dataset.dragMoved; }, 0);
        }
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", finish);
    });
  }
  function bindToolbarPointerBehavior(bar) {
    // Do not let a toolbar click collapse the page's text selection before its
    // click handler runs. Inputs remain focusable for note/tag editing.
    bar.addEventListener("mousedown", (event) => {
      if (event.target?.closest?.("textarea,input,select")) return;
      event.preventDefault();
    }, true);
  }
  function showActionBar(target, rect) {
    ensureToolbar();
    currentTarget = target;
    dismissActionBar();
    currentTarget = target;
    const bar = document.createElement("div"); bar.className = "bar selection-action-bar";
    bar.style.top = "8px"; bar.style.left = "8px"; bar.style.visibility = "hidden";
    const label = document.createElement("div"); label.className = "hint drag-handle";
    label.textContent = target.selectedText ? `已选中 ${target.selectedText.length} 个字符 · 拖动此处移动` : "为整条消息添加标记 · 拖动此处移动";
    bar.appendChild(label);
    for (const [type, title] of ACTIONS) {
      const button = document.createElement("button"); button.type = "button"; button.dataset.annotationType = type; button.textContent = title;
      button.addEventListener("click", async (event) => {
        event.preventDefault(); event.stopPropagation();
        if (type === "note" || type === "tag" || type === "follow_up") { showNoteEditor(type, bar); return; }
        button.disabled = true;
        await saveCurrentAnnotation(type, null, [], button);
      });
      bar.appendChild(button);
    }
    const close = document.createElement("button"); close.type = "button"; close.className = "close"; close.textContent = "×";
    close.setAttribute("aria-label", "关闭标记工具栏");
    close.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); dismissActionBar(); });
    bar.appendChild(close);
    bindToolbarPointerBehavior(bar);
    shadow.appendChild(bar); actionBar = bar;
    makeDraggable(bar, label);
    requestAnimationFrame(() => {
      if (!bar.isConnected) return;
      placeFloatingBar(bar, rect || { top: 80, bottom: 100, left: 20, right: 40 });
      bar.style.visibility = "visible";
    });
  }
  function showNoteEditor(type, bar) {
    bar.innerHTML = "";
    const title = document.createElement("div"); title.className = "hint drag-handle";
    title.textContent = type === "tag" ? "输入标签（多个标签用逗号分隔）· 拖动此处移动" : type === "follow_up" ? "记录你想继续追问的问题 · 拖动此处移动" : "添加个人批注 · 拖动此处移动";
    bar.appendChild(title);
    makeDraggable(bar, title);
    const editor = document.createElement("div"); editor.className = "editor";
    const input = document.createElement("textarea");
    input.placeholder = type === "tag" ? "核心观点,值得展开" : type === "follow_up" ? "例如：这个观点在现实制度中如何体现？" : "写下你的补充、疑问或判断…";
    editor.appendChild(input);
    const save = document.createElement("button"); save.type = "button"; save.className = "primary"; save.textContent = "保存"; save.addEventListener("click", async (event) => {
      event.preventDefault(); event.stopPropagation();
      const value = input.value.trim();
      if (!value) { toast("请先输入内容。"); input.focus(); return; }
      save.disabled = true; save.textContent = "保存中…";
      const saved = type === "tag"
        ? await saveCurrentAnnotation("tag", null, value.split(/[,，]/).map((x) => x.trim()).filter(Boolean), save)
        : await saveCurrentAnnotation(type, value, [], save);
      if (!saved && save.isConnected) { save.disabled = false; save.textContent = "保存"; }
    }); editor.appendChild(save); bar.appendChild(editor);
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "返回"; cancel.addEventListener("click", (event) => {
      event.preventDefault(); event.stopPropagation();
      const current = currentTarget;
      const box = bar.getBoundingClientRect();
      if (current) showActionBar(current, { top: box.top + box.height, bottom: box.bottom, left: box.left, right: box.right });
    }); bar.appendChild(cancel);
    requestAnimationFrame(() => {
      if (!bar.isConnected) return;
      const box = bar.getBoundingClientRect();
      bar.style.left = `${clamp(box.left, 8, Math.max(8, window.innerWidth - box.width - 8))}px`;
      bar.style.top = `${clamp(box.top, 8, Math.max(8, window.innerHeight - box.height - 8))}px`;
    });
    input.focus();
  }
  async function saveCurrentAnnotation(type, note, tags, triggerButton = null) {
    const target = currentTarget;
    const activeConversation = conversation;
    if (!target || !activeConversation) { toast("当前标记上下文已失效，请重新选择文字后再试。"); return false; }
    if (triggerButton) { triggerButton.disabled = true; }
    try {
      const response = await chrome.runtime.sendMessage({
        type: "SAVE_ANNOTATION",
        input: {
          conversationId: activeConversation.conversationId,
          messageId: target.messageId,
          annotationType: type,
          selectedText: target.selectedText,
          prefixText: target.prefix,
          suffixText: target.suffix,
          startOffset: target.start,
          endOffset: target.end,
          note,
          tags
        }
      });
      if (!response?.ok) throw new Error(response?.error || "后台未确认本地保存。");
      if (response.annotation) {
        localAnnotations = [...localAnnotations.filter((item) => item.annotation_id !== response.annotation.annotation_id), response.annotation];
        await annotationOverlay?.setAnnotations(localAnnotations);
        // Re-read the authoritative local record so the detail card reflects the latest sync state.
        await refreshLocalAnnotations();
      } else {
        await refreshLocalAnnotations();
      }
      toast("标记已保存到浏览器本地，已在原文中高亮显示。");
      if (currentTarget === target) dismissActionBar();
      return true;
    } catch (error) {
      toast(`标记保存失败：${error?.message || String(error)}。请重试。`);
      if (triggerButton?.isConnected) triggerButton.disabled = false;
      return false;
    }
  }
  function showMessageButton(root) {
    if (!conversation || !root) return;
    const rect = root.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 25 || rect.bottom < 0 || rect.top > window.innerHeight) return;
    ensureToolbar();
    shadow.querySelector(".message-trigger")?.remove();
    const button = document.createElement("button"); button.className = "bar message-trigger"; button.textContent = "✦ 标记消息";
    button.style.top = `${Math.max(8, rect.top + 4)}px`; button.style.left = `${Math.max(8, Math.min(window.innerWidth - 130, rect.right - 120))}px`;
    button.addEventListener("click", async (event) => {
      event.preventDefault(); event.stopPropagation();
      if (button.dataset.dragMoved === "true") { delete button.dataset.dragMoved; return; }
      const target = await buildTarget(root);
      showActionBar(target, { top: rect.top + 42, left: Math.max(8, rect.right - 400), right: rect.right, bottom: rect.bottom });
      button.remove();
    });
    shadow.appendChild(button);
    makeDraggable(button, button, { clickable: true });
  }
  if (window.ThoughtCaptureAnnotationOverlay) {
    annotationOverlay = new window.ThoughtCaptureAnnotationOverlay({
      getMessageNodes: () => collectMessageNodes(),
      getMessageId: async (node, nodes) => {
        if (!conversation) return null;
        const providerId = providerMessageIdOf(node);
        const identity = providerId ? `provider:${providerId}` : fallbackMessageIdentity(node, conversation.conversationId, nodes);
        return shaId(`${conversation.conversationId}:${identity}`);
      },
      getContentRoot: (node) => contentRootOf(node) || node,
      isUiTarget: (node) => isToolbarTarget(node),
      onActivate: (annotation, rect, strategy, overlapping) => showAnnotationDetail(annotation, rect, overlapping)
    });
    document.addEventListener("pointerdown", closeAnnotationDetailOnOutside, true);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeAnnotationDetail(); }, true);
    window.addEventListener("scroll", closeAnnotationDetail, true);
    window.addEventListener("resize", closeAnnotationDetail, true);
  }

  document.addEventListener("pointerover", (event) => {
    if (isToolbarTarget(event.target)) return;
    const root = findMessageElement(event.target);
    if (root && conversation && root !== hoveredMessage) {
      hoveredMessage = root;
      showMessageButton(root);
    }
  }, true);
  document.addEventListener("pointerout", (event) => {
    if (isToolbarTarget(event.relatedTarget)) return;
    const root = findMessageElement(event.target);
    if (root && !root.contains(event.relatedTarget)) {
      hoveredMessage = null;
      shadow?.querySelector(".message-trigger")?.remove();
    }
  }, true);
  let lastSelectionSignature = "";
  let lastSelectionAt = 0;
  let selectionDismissTimer = null;
  function isToolbarEvent(event) {
    if (isToolbarTarget(event?.target)) return true;
    try { return event?.composedPath?.().some((node) => isToolbarTarget(node)) || false; }
    catch { return false; }
  }
  function scheduleSelectionDismiss() {
    clearTimeout(selectionDismissTimer);
    selectionDismissTimer = setTimeout(() => {
      const active = shadow?.activeElement;
      if (active?.matches?.("textarea,input,select")) return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.toString().trim()) dismissActionBar();
    }, 140);
  }
  async function handleTextSelection(event) {
    // Shadow-DOM pointerup bubbles to document with the host as target. Without
    // this guard, clicking an action button re-entered selection handling and
    // replaced the toolbar between pointerup and click (the intermittent no-op).
    if (isToolbarEvent(event)) return;
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim();
    if (!selectedText || selectedText.length < 2 || !selection.rangeCount) {
      dismissActionBar();
      return;
    }
    const range = selection.getRangeAt(0);
    const rangeRect = range.getBoundingClientRect();
    let root = findMessageElement(range.commonAncestorContainer);
    if (!root) {
      const container = range.commonAncestorContainer?.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer : range.commonAncestorContainer?.parentElement;
      root = collectMessageNodes().find((node) => node === container || node.contains(container)) || null;
    }
    if (!root) { dismissActionBar(); return; }
    const messageIdentity = providerMessageIdOf(root) || fallbackMessageIdentity(root, conversation?.conversationId || "pending");
    const signature = `${messageIdentity}:${selectedText.slice(0, 160)}:${location.pathname}`;
    const now = Date.now();
    if (signature === lastSelectionSignature && now - lastSelectionAt < 350) return;
    lastSelectionSignature = signature; lastSelectionAt = now;
    if (!conversation) await refreshContext();
    // Do not bind a stale selection if the user changed it while context was loading.
    const liveSelection = window.getSelection();
    if (!liveSelection || liveSelection.isCollapsed || liveSelection.toString().trim() !== selectedText) return;
    const target = await buildTarget(root, selectedText, range);
    if (target) showActionBar(target, rangeRect);
  }
  document.addEventListener("mouseup", (event) => { void handleTextSelection(event); }, true);
  document.addEventListener("pointerup", (event) => { void handleTextSelection(event); }, true);
  document.addEventListener("selectionchange", scheduleSelectionDismiss, true);

  async function captureAndArchive() {
    if (!conversation) await refreshContext();
    if (!conversation) { toast("请先进入一个已创建的 ChatGPT 会话。"); return; }
    toast("正在读取当前会话可见消息…");
    const result = await extractAllMessages(conversation.conversationId);
    if (!result.messages.length) { toast("没有识别到可归档的消息。请刷新 ChatGPT 页面后重试。"); return; }
    const events = collectVisibleEvents();
    const attachments = await collectAttachments(result.messages);
    const extracted = {
      title: document.title || conversation.title,
      url: safeUrl(location.href),
      messages: result.messages,
      events,
      attachments,
      capture_status: result.complete && result.messages.length && !result.truncatedMessages ? "complete_as_visible" : "partial",
      provider_metadata: { truncated_messages: result.truncatedMessages, original_message_count: result.originalMessageCount, max_messages: 500 },
      coverage: {
        messages: result.complete && result.messages.length && !result.truncatedMessages ? "complete" : "partial",
        branches: "not_supported",
        attachments: attachments.length ? "partial" : "not_supported",
        citations: result.messages.some((m) => m.content_blocks.some((b) => b.type === "citation")) ? "partial" : "not_supported",
        tool_events: events.length ? "partial" : "not_supported"
      }
    };
    const response = await chrome.runtime.sendMessage({ type: "ARCHIVE_SNAPSHOT", conversationId: conversation.conversationId, extracted });
    if (response?.ok) {
      const archive = response.result;
      await refreshLocalAnnotations();
      const label = archive.status === "complete" ? "完成" : archive.status === "retry" ? "已加入待重试队列" : "部分完成，请检查同步状态";
      const sizeNote = archive.payloadTruncated ? "（超长内容已按安全上限截断）" : "";
      toast(`归档${label}：Revision ${archive.result?.revision || "待确认"}${sizeNote}`);
      return { ok: true, archive };
    }
    const error = response?.error || "未知错误";
    toast(`归档失败，数据仍保留在浏览器本地：${error}`);
    return { ok: false, error };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "GET_PAGE_CONTEXT") {
      const detected = detectPage();
      sendResponse({ ok: true, detected, conversation, diagnostics: pageDiagnostics() });
      return false;
    }
    if (message?.type === "REFRESH_ANNOTATIONS") {
      if (!message.conversationId || message.conversationId === conversation?.conversationId) {
        refreshLocalAnnotations().then(() => sendResponse({ ok: true, diagnostics: pageDiagnostics() }))
          .catch((error) => sendResponse({ ok: false, error: error.message }));
        return true;
      }
      sendResponse({ ok: false, error: "Conversation context mismatch." });
      return false;
    }
    if (message?.type === "TEST_FLOATING_UI") {
      ensureToolbar();
      shadow.querySelector(".diagnostic-panel")?.remove();
      const panel = document.createElement("div");
      panel.className = "bar diagnostic-panel";
      panel.style.cssText = "position:fixed;top:16px;right:16px;left:auto;z-index:2147483647;max-width:340px;";
      const label = document.createElement("span");
      label.className = "hint drag-handle";
      label.textContent = `Thought Capture 浮窗测试成功 · 消息节点 ${pageDiagnostics().detectedMessageNodes} · 拖动此处移动`;
      panel.appendChild(label);
      const close = document.createElement("button"); close.className = "close"; close.textContent = "关闭";
      close.addEventListener("click", () => panel.remove()); panel.appendChild(close);
      shadow.appendChild(panel);
      makeDraggable(panel, label);
      sendResponse({ ok: true, diagnostics: pageDiagnostics() });
      return false;
    }
    if (message?.type === "CAPTURE_AND_ARCHIVE") { captureAndArchive().then(sendResponse).catch((e) => { toast(e.message); sendResponse({ ok: false, error: e.message }); }); return true; }
    if (message?.type === "SHOW_ANNOTATION_MANAGER") {
      ensureToolbar();
      if (!conversation) { toast("请先进入一个已创建的 ChatGPT 会话。"); return false; }
      toast("标记功能已就绪：选中文本即可标记，或使用扩展面板中的「测试浮窗」检查界面。");
      return false;
    }
    return false;
  });

  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) { lastUrl = location.href; void refreshContext(); }
    else scheduleAnnotationRender();
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  window.addEventListener("popstate", () => { lastUrl = location.href; void refreshContext(); });
  window.addEventListener("scroll", scheduleAnnotationRender, true);
  setInterval(() => { if (location.href !== lastUrl) { lastUrl = location.href; void refreshContext(); } }, 1000);
  void refreshContext();
})();
