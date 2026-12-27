# 安装与首次使用

以下以 Windows、桌面 Obsidian、Edge 和本机 Codex 为例。第一次建议用一个空白测试库，先跑通虚构对话，再处理个人资料。

## 1. 选择组件

从 [GitHub 发布页](https://github.com/Eso50131/Thought_to_Content_Project/releases/latest) 下载需要的附件。解压到三个不同目录。只安装成品时无需 TypeScript 或 Node.js。需要校验、样例渲染时准备 Python 3.10+。发布页的 SHA256SUMS.txt 可以和 `Get-FileHash .\Thought-Hub-Bridge.zip -Algorithm SHA256` 的结果对照。

| 附件 | 解压后的识别文件 | 放置位置 |
|---|---|---|
| Thought-Hub-Bridge.zip | main.js、manifest.json | 测试库的 `.obsidian/plugins/thought-hub-bridge/` |
| Thought-Capture-Edge.zip | manifest.json、background.js | 长期保留的扩展目录 |
| Thought-to-Content-Skills.zip | scripts、skills、templates | 长期保留的工作流目录 |

从源码开始时，先按[仓库首页](../README.md#从源码运行)构建。下文三个目录分别对应 `bridge/dist`、`capture`、`workflows`。

## 2. 在 Obsidian 启用归档

1. 在目标库的第三方插件中安装并启用 **Local REST API**。宿主应支持 API Extension v3，本项目使用 5.5.2 验证。记下实际 HTTPS 地址、MCP 地址和 API Key 的保存位置。
2. 将 Bridge 安装包内四个文件放入上表路径。检查 manifest.json 直接位于 thought-hub-bridge 下。重载 Obsidian，在第三方插件列表里启用 **Thought Hub Bridge**。
3. 设置页显示 `Local REST API: ready` 后，点击 **Generate capture token** 并复制。已有配对时不要随意轮换，轮换会使旧令牌失效。

健康检查示例为 `https://127.0.0.1:27124/thought-hub/v1/health/`。请按实际端口访问，按 Local REST API 提供的证书配置完成本机信任。返回数据应包含 `status=ready` 和 `version=1.0.3`。这一步只检查服务状态。

## 3. 配对 Edge

打开 `edge://extensions` → 开发人员模式 → 加载解压缩的扩展。选中含 manifest.json 的扩展目录。打开 Thought Capture 的设置页。

| 设置项 | 填什么 |
|---|---|
| 扩展来源白名单 | 将扩展显示的 `chrome-extension://…` 完整复制到 Bridge 的 **Allowed browser extension Origins**，每行一个，点击 **Save allowed Origins** |
| 本地 Bridge 地址 | 例如 `https://127.0.0.1:27124`，只填 HTTPS 根地址，主机限定 localhost 或 127.0.0.1 |
| Capture Token | 粘贴 Bridge 单独生成的采集令牌。Local REST API 的全库 API Key 只供可信客户端使用 |

点击“保存配置”，再点“测试连接与 Token”。确认认证成功后刷新 ChatGPT 页签。

**做一次可核对的采集。** 在一段测试讨论里选中一句话，标记“重点保留”并加一条反例批注。再选一处重叠文字，打开高亮检查两条记录。撤回其中一条，确认另一条还在。点击“结束讨论并归档”，检查最新归档版本、待处理任务与 Vault 的 `00_Inbox/Conversations`。服务离线时先保留扩展及其本地数据，恢复后点击“重试待同步任务”。

## 4. 连接 Codex MCP

已有 obsidian 连接时先检查可用工具，避免重复添加。首次设置时，将宿主 API Key 放入本机用户环境变量 `OBSIDIAN_LOCAL_REST_API_KEY`。可在 Windows 的“编辑帐户的环境变量”中添加，避免将值写入聊天或提交到代码库。

在用户的 `~/.codex/config.toml` 中合并以下段落。示例对应已启用的本机回环 HTTP 端点，端口和协议以宿主实际设置为准。不要将本地服务暴露到公网。

```toml
[mcp_servers.obsidian]
url = "http://127.0.0.1:27123/mcp/"
bearer_token_env_var = "OBSIDIAN_LOCAL_REST_API_KEY"
enabled = true
```

重新启动 Codex，打开本地会话。先做只读检查。

```text
请列出 obsidian 下可用的 thought_hub_ 工具，调用 thought_hub_search_conversations 找最近的测试会话，再用 thought_hub_get_conversation_materials 核对覆盖范围、批注和撤回状态。不要写入。
```

应能看到 [8 个业务工具](contracts.md)。若仅有通用文件工具，检查 Bridge 是否启用、宿主是否显示 ready、工具白名单是否包含业务工具。生成中文 Wiki 还需要 vault_list、vault_read、vault_write。

## 5. 安装与验证 Skills

在 **Skills 解压目录** 打开 PowerShell。以下第一条只校验包，第二条安装，第三条调用本地 Codex CLI 检查技能发现。没有 CLI 时可在 Codex 新会话手动检查两个显式入口。

```powershell
python .\scripts\validate_package.py
.\scripts\install.ps1
python .\scripts\check_codex_skills.py
```

只需知识整理可用 `.\scripts\install.ps1 -Group knowledge` 和 `python .\scripts\check_codex_skills.py --p3-only`。完整安装预期为 11 个，知识组为 5 个。默认安装在 `~/.agents/skills`。脚本遇同名条目先停止。确认升级可加 `-Force`，原件会移到技能目录旁的 ttc-backup 下。

新开会话后显式使用 `$thought-hub-workflow`。先要求预览，核对原话与批注，再授权保存思想档案。按返回的 ID 和版本读取，检查来源、哈希、`content_truncated=false` 和 revision_path。三类知识记录的 content_path 为空属于预期行为。要求生成中文 Wiki 时，从 `03_Knowledge/Wiki/知识主页.md` 检查双链，原生图谱按 `path:"03_Knowledge/Wiki"` 聚焦。

## 6. 从档案到发布包

在 Codex 中打开工作流目录，让 `$thought-to-content-workflow` 引用刚保存的档案，先出候选选题。选定后再确认策划、分镜、文案和图文审核。想先看版式可按[工作流说明](../workflows/README.md#试渲染与可选同步)渲染样例。结果保存在本地，图片同步需要另行指定 Vault 并明确执行。发布前检查来源、隐私、图片与文字，手动发布。

## 故障排查与升级

| 现象 | 处理 |
|---|---|
| 健康检查正常，扩展认证失败 | 比对 Origin、令牌及 HTTPS 根地址。401 优先检查令牌，403 检查白名单 |
| 网页没有选区浮窗 | 刷新 ChatGPT 标签，在扩展弹窗点“刷新诊断”，检查消息节点数和站点权限 |
| Skills 数量重复 | 避免同时在项目和用户的 .agents/skills 下安装。检查重复位置，保留一套 |
| 归属字段仍被要求传字符串 | 核对 Bridge 版本，重启插件并重连 MCP。source_attribution 应传含 source_id 的对象数组 |
| 图文嵌入不显示 | 对照同步脚本输出的路径，确认包含 `slides/`，资源同步和 Markdown 归档是两步 |

升级 Bridge 前禁用插件，只替换程序文件，保留 data.json 和 Vault。Edge 沿用原目录覆盖程序文件后重新加载，再刷新网页。卸载 Skills 使用 `.\scripts\install.ps1 -Uninstall`，可加 `-Group knowledge` 或 `-Group content`，不会删除 Vault 数据。
