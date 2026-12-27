# Codex 工作流 · 1.0.1

解压后在本目录打开 PowerShell。可先用 `python scripts/validate_package.py` 核对内容，或运行 `.\scripts\install.ps1 -WhatIf` 查看安装范围。保留该目录，渲染器和模板不会复制到用户技能目录。

| 目的 | 命令 |
|---|---|
| 安装全部 11 个技能 | `.\scripts\install.ps1` |
| 只安装 5 个知识技能 | `.\scripts\install.ps1 -Group knowledge` |
| 只安装 6 个内容技能 | `.\scripts\install.ps1 -Group content` |
| 校验 Codex 运行时发现 | `python scripts/check_codex_skills.py`，只安装知识技能时加 `--p3-only` |
| 更新已有技能 | `.\scripts\install.ps1 -Force` |
| 卸载并备份 | `.\scripts\install.ps1 -Uninstall`，可搭配 `-Group` |

默认安装到 `~/.agents/skills`。可用 `-TargetRoot` 指定其他位置。升级、卸载会把原技能移到安装目录旁的 ttc-backup 目录，避免备份也被加载。没有同名冲突时直接安装。Codex CLI 需在 PATH 中才能运行发现检查。新开会话后使用显式入口。

## 知识工作流

`$thought-hub-workflow` 调度 `conversation-analyst` 整理单场讨论、`knowledge-curator` 关联跨场知识、`thinking-dossier-auditor` 审核来源。按需用 `knowledge-wiki-builder` 创建中文阅读页和可选 Canvas。

```text
$thought-hub-workflow 查找“阅读习惯”相关会话，区分我的原话、AI 的推测和仍有争议的结论。列出相关消息与撤回标记，先给我预览。
```

核对后再授权保存。希望建立 Wiki 时明确要求生成中文主页和相关页面，并检查 `03_Knowledge/Wiki/知识主页.md`。版本、归属和阅读链接分别验证。

## 内容工作流

`$thought-to-content-workflow` 编排 `content-strategist`、`story-architect`、`social-copy-editor`、`visual-producer`、`content-auditor`。通过 Thought Hub 按来源 ID 和版本复用知识记录。没有素材时，先用模板试渲染。

```text
$thought-to-content-workflow 基于已审核的阅读习惯档案给出 5 个选题。每个选题标明读者问题、证据缺口和适合的图解。先让我选题。
```

依次确认选题、策划、分镜、文案和最终审核。输出以人工发布为终点。

## 试渲染与可选同步

```powershell
python -m pip install -r requirements.txt
python -m playwright install chromium
python scripts/render_deck.py templates/sample-deck.json --output sample-output
```

查看 `sample-output/preview.html` 和两种手机预览。若已有浏览器，可设置 CHROMIUM_PATH 代替下载 Chromium。参见[移动端设计](mobile-design.md)。

确认允许写入 Vault 后，运行 `.\scripts\configure_vault.ps1` 选择库，再运行 `.\scripts\sync_assets_to_vault.ps1 -OutputDir .\sample-output -TaskId task_demo`。同名任务目录会拒绝覆盖。示例嵌入路径为 `![[90_Artifacts/ContentAssets/task_demo/slides/slide_01.png]]`。仅使用内容发布流程无需提交平台凭证。

P3 的原始 MIT 授权保存在 [LICENSE-P3](LICENSE-P3)，适用于 manifest.json 中 knowledge 组的五个技能。
