# Thought Capture · Edge 0.1.5

在 ChatGPT 网页上选中文字、标记整条消息、记录自己的批注，讨论结束后将当前可见内容归档到 Obsidian。

## 安装与配对

1. 将安装包解压到长期保留的目录，或直接使用源码中的 capture 文件夹。打开 `edge://extensions`，启用开发人员模式，选择“加载解压缩的扩展”，定位到含 manifest.json 的目录。
2. 在扩展设置的“扩展来源白名单”复制 Origin，添加到 Obsidian → Thought Hub Bridge → Allowed browser extension Origins，点击 Save allowed Origins。
3. 在 Bridge 设置页生成 Capture Token。回到扩展填写本机 HTTPS 根地址和令牌，点击“保存配置”和“测试连接与 Token”。不要填写全库 API Key 或 /mcp/ 地址。
4. 刷新 ChatGPT 页签。标注文字后可点击高亮编辑、清空附加信息或撤回。重叠区域可切换不同批注。点击扩展弹窗中的“结束讨论并归档”，核对最新归档版本与待处理任务。

升级时沿用原安装目录，覆盖程序文件后在扩展管理页重新加载。不要卸载后换目录，以免丢失扩展 ID、配对或待传数据。连接中断先恢复 Obsidian，再选择“重试待同步任务”。

## 检查

`npm run check` 校验资源，`npm test` 运行单测。浏览器夹具依赖 Python Playwright，将 CHROMIUM_BIN 指向本机 Chromium 或 Chrome，运行 tests 下三个 *_smoke.py 文件。夹具使用虚构页面。真实页面如果没有识别到消息，在弹窗点击“刷新诊断”后检查页面结构与扩展权限。
