const $ = (id) => document.getElementById(id);
function status(message, bad = false) { const el = $("status"); el.textContent = message; el.style.color = bad ? "#ff9ea5" : "#9ce2b9"; }
async function load() {
  const result = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
  if (!result?.ok) { status("无法读取扩展设置。", true); return; }
  $("baseUrl").value = result.settings.baseUrl;
  $("tokenStatus").textContent = result.settings.tokenConfigured ? "已保存 Token。留空保存时会保留原 Token；如需轮换，请在 Obsidian Bridge 设置页生成新 Token 后替换。" : "尚未配置 Token。请先在 Obsidian Thought Hub Bridge 设置页生成 Capture Token。";
  $("origin").textContent = result.extensionOrigin;
}
$("save").addEventListener("click", async () => {
  try {
    const result = await chrome.runtime.sendMessage({ type: "SAVE_SETTINGS", settings: { baseUrl: $("baseUrl").value, captureToken: $("token").value } });
    if (!result?.ok) throw new Error(result?.error || "保存失败。");
    $("token").value = "";
    $("tokenStatus").textContent = result.settings.captureToken ? "配置已保存，Token 已安全保存在扩展本地存储。" : "尚未配置 Token。";
    status("配置已保存。");
  } catch (error) { status(error.message, true); }
});
$("test").addEventListener("click", async () => {
  try {
    const result = await chrome.runtime.sendMessage({ type: "TEST_BRIDGE" });
    if (!result?.ok) {
      const diagnostic = [result.code, result.status ? `HTTP ${result.status}` : "", result.details].filter(Boolean).join(" · ");
      status(`${result.error || "Bridge 测试失败。"}${diagnostic ? `\n诊断信息：${diagnostic}` : ""}`, true);
      return;
    }
    status(result.message || (result.authenticated ? "连接和 Token 验证成功。" : "Bridge 健康检查成功，但尚未配置 Token。"), !result.authenticated);
  } catch (error) { status(`${error.message}\n请检查扩展 Service Worker 是否正常运行。`, true); }
});
$("copyOrigin").addEventListener("click", async () => {
  const value = $("origin").textContent || "";
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement("textarea");
    field.value = value; field.style.position = "fixed"; field.style.opacity = "0";
    document.body.appendChild(field); field.select();
    const copied = document.execCommand("copy"); field.remove();
    if (!copied) { status("复制失败，请手动选择 Origin 复制。", true); return; }
  }
  status("Origin 已复制，请粘贴到 Obsidian Bridge 白名单。");
});
void load();
