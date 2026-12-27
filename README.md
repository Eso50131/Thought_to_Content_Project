# Thought to Content

**把一次 AI 对话，变成下次能查证、能继续讨论、也能用来创作的个人知识。**

Thought to Content 是一套本地优先的 AI 对话采集、知识管理与内容创作系统。你在 ChatGPT 里划下原话、写下批注，Edge 扩展负责采集，Obsidian 保存原文与修订，Codex 通过 MCP 和 11 个 Skills 整理知识、建立中文 Wiki，并生成可审核的图文。

[下载安装包](https://github.com/Eso50131/Thought_to_Content_Project/releases/latest) · [安装与首次使用](docs/start.md) · [设计思路](docs/design.md) · [接口契约](docs/contracts.md)

## 一条批注如何变成一篇文章

假设 AI 说“每天记笔记就能提高阅读质量”。你划下这句话，标成**重点保留**，再写一句“我不确定，先找反例”。

| 环节 | 保留下来的信息 |
|---|---|
| 在网页标注 | 原句、所在消息、你的批注和标记状态 |
| 整理思想档案 | AI 提出的主张、你尚未认可的理由、待核实的证据 |
| 建立知识关联 | 在“阅读习惯”主题下链接这场讨论和相关概念，保留出处 |
| 策划图文 | 从“为什么做了很多笔记，却没记住什么？”切入，先给候选选题 |
| 审核和导出 | 对照原话检查观点归属，检查手机预览，由你决定是否发布 |

这样，值得再次思考的观点可以保留下来，写作时也能看出你当初的保留意见。

## 按需安装

| 组件 | 版本 | 用途 | 下载 |
|---|---|---|---|
| [Thought Hub Bridge](bridge/) | 1.0.3 | Obsidian 插件，提供归档、检索与版本回读 | [Bridge ZIP](https://github.com/Eso50131/Thought_to_Content_Project/releases/latest/download/Thought-Hub-Bridge.zip) |
| [Thought Capture](capture/) | 0.1.5 | Edge 扩展，支持选区、整条消息、重叠高亮、编辑、撤回和补传 | [Edge ZIP](https://github.com/Eso50131/Thought_to_Content_Project/releases/latest/download/Thought-Capture-Edge.zip) |
| [Codex Workflows](workflows/) | 1.0.1 | 含知识整理 1.1.0 的 5 个技能、内容生产的 6 个技能及图文渲染器 | [Skills ZIP](https://github.com/Eso50131/Thought_to_Content_Project/releases/latest/download/Thought-to-Content-Skills.zip) |

只想收藏讨论，安装 Bridge 和 Edge 即可。已有归档，安装 Bridge 和知识技能即可检索整理。只想看图文效果，可以直接[渲染离线样例](workflows/README.md#试渲染与可选同步)，无需连接知识库。

```mermaid
flowchart LR
  A["ChatGPT 网页"] --> B["Edge 标注与暂存"]
  B -->|REST| C["Obsidian Bridge"]
  C <--> D["Vault 原文和版本"]
  C <-->|MCP| E["Codex 知识整理"]
  E --> F["中文 Wiki 和图谱"]
  E --> G["选题、分镜与图文"]
  G --> H["人工审核与发布"]
  G -->|保存来源与成果| C
```

## 第一次使用

1. 在桌面版 Obsidian 的测试库中启用 Local REST API 和 Bridge。将扩展 Origin 与独立采集令牌配对。
2. 在 ChatGPT 完成一段短讨论，标注一条想保留的回复。打开扩展，点击**结束讨论并归档**。
3. 配好 Codex 的 Obsidian MCP 和 Skills 后，在新会话中试试下面两条请求。

```text
$thought-hub-workflow 找到刚才归档的讨论。分开列出我的原话、AI 的建议和我未认可的观点，附上来源。先预览，不写入。
```

核对并授权保存档案后，再进入创作。

```text
$thought-to-content-workflow 从已审核的档案中提取 5 个小红书图文选题，列出目标读者、证据缺口和视觉表达。等我选题再写。
```

## 能力与边界

- **采集范围** 当前面向 Edge 中的 ChatGPT 网页。只记录页面可见、适配器可访问的内容。分支、附件、引用和工具事件分别记录覆盖情况。
- **存储与隐私** 原始归档保存在本地 Vault。模型处理哪些内容取决于 Codex 与模型服务配置。浏览器使用独立令牌，切勿把全库 API Key 交给扩展。
- **知识更新** 规范版本和中文阅读页分开保存。审核后再写入，并按 ID、版本、来源与哈希回读。图谱上的连线表示链接，具体关系以正文为准。
- **图文输出** 默认生成 1080 × 1440 PNG、360 和 390 像素宽的预览以及源文件。平台发布由用户手动完成。

## 从源码运行

需要 Node.js 22+、Python 3.10+ 和 PowerShell。下列命令在仓库根目录执行。只使用发行包时可跳过构建。

```powershell
npm --prefix bridge ci
npm --prefix bridge run verify
npm --prefix capture run check
npm --prefix capture test
python workflows/scripts/validate_package.py
python -m unittest discover -s workflows/tests
python tools/package.py
```

安装包和校验值会生成在 `release/`。浏览器夹具的运行方式见 [Capture](capture/)。Bridge 的第三方声明与知识技能的许可分别见 [THIRD_PARTY_NOTICES](bridge/THIRD_PARTY_NOTICES.md) 和 [LICENSE-P3](workflows/LICENSE-P3)。
