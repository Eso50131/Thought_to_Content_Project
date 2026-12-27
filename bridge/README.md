# Thought Hub Bridge · 1.0.3

桌面版 Obsidian 插件。在 Local REST API 的 API Extension v3 上注册五条采集路由和八个 MCP 工具。版本号来自插件 manifest，来源归属字段使用对象数组。

## 构建与安装

在本目录中使用 Node.js 22 或更高版本运行 `npm ci`、`npm run verify`。将 `dist` 中四个文件复制到目标 Vault 的 `.obsidian/plugins/thought-hub-bridge/`。也可以直接解压 Bridge 安装包。同级应有 main.js、manifest.json、styles.css 和 THIRD_PARTY_NOTICES.md。保留现有 data.json。

先启用 Local REST API，再启用本插件。设置页应显示 `Local REST API: ready`。用于浏览器的令牌由 Generate capture token 生成。将扩展选项页的 Origin 添加到 Allowed browser extension Origins 后保存。令牌轮换后需在扩展重新配对。

## 开发

- `src/main.ts` 处理宿主加载、重载与卸载。
- `src/routes.ts`、`src/security.ts` 处理令牌、来源、流式 JSON 与大小限制。
- `src/mcp.ts` 和 `src/schemas.ts` 声明工具参数和校验逻辑。
- `src/services.ts` 和 `src/store.ts` 负责归档、检索、版本与索引恢复。
- `npm test` 使用隔离测试数据。`scripts/acceptance-smoke.ps1` 会经 REST 写入测试数据，请只对独立测试库执行。

[完整安装指南](../docs/start.md) · [REST 与 MCP 契约](../docs/contracts.md)
