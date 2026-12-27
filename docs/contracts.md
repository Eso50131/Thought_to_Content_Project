# 接口与数据约定

## 两条通道

Edge 默认使用 `https://127.0.0.1:27124`，扩展只接受本机 HTTPS 地址。配对时将扩展显示的 Origin 加到 Bridge 的允许列表，给扩展配置独立 Capture Token。扩展将配置存在浏览器本地，Bridge 持久化令牌哈希。请勿分享浏览器配置或插件 data.json。

Codex 通过宿主既有的 `/mcp/` 端点和 Local REST API 的环境变量凭证访问。端口与协议按宿主配置选择。不要把扩展令牌当成 MCP 凭证。两者共用业务数据，不需要第二个服务。

| REST 路径，相对 `/thought-hub/v1/` | 用途 |
|---|---|
| GET `health/` | 免采集令牌的状态检查。版本来自插件 manifest |
| POST `captures/finalize/` | 传入会话快照。同键同内容可幂等返回，内容变化追加修订。投影待恢复可能返回 202 |
| POST `annotations/` | 单独追加或更新批注，撤回以 retracted 标记 |
| GET `captures/:captureId/status/` | 按会话 ID 或采集键查状态，不取正文 |
| PUT `attachments/:attachmentId/` | 接收 JSON 元数据，不传二进制 |

`schema_version` 保持 1.0.0，和插件发行版本分别管理。公开路由中除 health 外均需采集令牌。发送 Origin 时会校验允许列表。健康检查成功无法证明令牌有效。字段校验见 `bridge/src/schemas.ts`。

## 八个业务工具

以下名称均带 `thought_hub_` 前缀。返回先检查 `ok`，再取 `data` 和 `meta`。同时检查分段、覆盖范围和各层截断标记。

| 名称 | 调用要点 |
|---|---|
| `search_conversations` | 按关键词、平台、时间、标签、状态检索，默认 10 条，上限 20，按 cursor 继续 |
| `get_capture_status` | 提供 conversation_id 或 capture_key，适合补传后核对 |
| `get_conversation_materials` | conversation_id，最新修订，默认 100 条消息，上限 500。可取批注、事件与附件元数据 |
| `get_conversation` | conversation_id，可指定 revision，按 cursor 分页，每页至多 100 条。默认隐藏原始平台字段 |
| `search_knowledge` | query 必填，可按 artifact_type、project_id、tags 等过滤，分页上限 20 |
| `get_artifact` | artifact_id 和可选 version。默认 50,000 字符，max_chars 限定 1,000–200,000，核对实际返回版本 |
| `save_artifact` | 写入新 ID，提交 artifact_type、title、task_id、source_ids、source_attribution、content、format，禁止指定文件路径 |
| `link_artifact_sources` | 传入 artifact_id、source_ids、source_attribution，在同一 ID 下产生新版本，保留旧来源 |

写入格式为 markdown 或 json，正文是字符串。单次保存上限 2,000,000 字符，来源 ID 最多 100 个，归属记录最多 200 项。每条归属记录引用本次来源列表中的 source_id，外部来源明确标记 external。Bridge 1.0.3 显式声明对象数组。source_id 必填，可附带 attribution、user_stance、claim、证据消息和批注 ID。升级后若客户端仍提示字符串数组，请重新连接 MCP 并刷新工具清单。

## 三类知识的归档与阅读

1. 原始会话以 `00_Inbox/Conversations/` 下的 JSON 修订为准。manifest 指向最新版本，conversation.md 用于阅读。`01_Annotations/` 中当前批注与历史版本分开。采集状态 complete_as_visible 只覆盖可见且可访问的部分，partial 和 failed 必须保留，逐项查看 coverage。
2. 对 `thinking_dossier`、`knowledge_item`、`knowledge_context`，规范内容保存在 `99_System/artifact-revisions/<artifact_id>/v0001.json` 等不可变版本中。写入时 `projection_status=disabled`，读写返回 `revision_path` 和 `content_path=null`。旧记录可能残留旧路径，勿据此改名、删除或建立链接。其他成果仍可生成投影，写入时检查 written 或 pending_recovery。
3. 经授权写入后按返回的 ID、版本读回，逐项比较版本、来源、归属、哈希、revision_path 与 content_truncated。超过读取上限仍截断时说明验证范围，避免声称已核对全文。首次保存按正文计算规范哈希，追加来源时还包括来源和归属。直接比较对应版本返回的哈希。
4. 需要中文 Wiki 时再调用 `vault_list`、`vault_read`、`vault_write`。先核对已有页面和 `99_System/wiki/readable-note-map.json`，构建计划，检查已有人工作品和冲突。在 `03_Knowledge/Wiki/` 下维护知识主页、主题、概念、会话档案和可选 Canvas。页面标记为 readable_wiki，保留来源 ID、版本、哈希。读取并确认所有页面后再更新映射。禁止直接改动 Bridge 索引和版本。
5. 图谱显示文件之间的链接。支持、反驳、修正等含义写入关系表。P4 按 ID 和版本引用原始知识，面向读者的链接使用中文映射。内容包的可读投影在 `04_Content_Packages/`，采集附件元数据在 `90_Assets/`。可选资产脚本把图文资源复制到 `90_Artifacts/ContentAssets/<task_id>/`，遇同名任务目录拒绝覆盖。
