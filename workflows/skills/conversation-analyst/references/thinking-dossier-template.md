# 思想档案（Thinking Dossier）模板

> 生成规则：以可见对话和 Annotation 为证据；不臆造用户动机；明确区分观点起源与用户态度；如采集不完整，开头显著提示。

# 思想档案｜<主题>

**来源会话：** `conv_...`
**来源 Revision：** `N`
**平台：** `chatgpt`
**采集状态：** `complete_as_visible` / `partial` / `failed`
**覆盖范围：** messages / branches / attachments / citations / tool_events
**生成日期：** YYYY-MM-DD
**任务 ID：** `task_...`

## 摘要

用 3–6 句概括问题、主要论点和讨论后形成的认识。摘要必须包含会话 ID，便于 P1 摘要索引发现。

## 1. 现实问题来源与初始问题

说明用户从什么具体问题/现实观察进入讨论；只写原始对话明确支持的内容。

## 2. 用户初始立场与困惑

区分明确观点、疑问、假设和暂时态度。

## 3. 讨论过程与观点演进

按讨论阶段记录问题提出、澄清、反例、追问、修正和综合；引用 message_id。

## 4. 核心论点与论证

| Claim ID | 核心论点 | 来源起源 | 用户态度 | 证据消息 | Annotation |
|---|---|---|---|---|---|

每个 Claim 说明论据、成立条件、适用边界和不确定性。

## 5. 重要反方观点与边界条件

保留有价值的反对意见，不将其压扁成稻草人。

## 6. 用户标记与批注

逐条说明重要 Annotation：类型、目标文本/消息、用户批注、对后续处理的影响。`exclude` 内容只标为不可进入公开内容候选，不删除内部记录。

## 7. 讨论后形成的新认识

明确哪些是用户立场变化、哪些是新增视角、哪些只是仍待验证的假设。

## 8. 尚未解决的问题

列出需要继续讨论、查证或补充材料的问题。

## 9. 来源与完整性说明

列出 conversation_id、revision、被引用的 message_id / annotation_id / artifact_id；说明读取页数、总消息数、partial coverage 和附件限制。

## 10. 与既有知识的关系（如已执行跨会话检索）

记录 supports / extends / refines / contradicts / counterexample_to / supersedes / related_to 关系及来源。未检索时明确写“本次未执行跨会话关联”。
