#!/usr/bin/env python3
"""Validate a P1 Thought Hub Artifact payload before MCP write-back. Stdlib only."""
from __future__ import annotations
import argparse, json, re, sys
from pathlib import Path

ARTIFACT_TYPES = {
    "conversation_summary", "thinking_dossier", "knowledge_context", "knowledge_item",
    "analysis_report", "content_plan", "content_draft", "visual_asset",
    "content_package", "audit_report", "publishing_record"
}
ATTRIBUTIONS = {"user_original", "assistant_proposed", "jointly_derived", "external"}
USER_STANCES = {"confirmed", "rejected", "unclear", "not_expressed"}
SOURCE_RE = re.compile(r"^(conv|ann|art)_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
EXTERNAL_RE = re.compile(r"^external:[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$")
TASK_RE = re.compile(r"^task_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")

REQUIRED_HEADINGS = {
    "thinking_dossier": [
        "# 思想档案", "## 摘要", "## 1. 现实问题来源与初始问题",
        "## 2. 用户初始立场与困惑", "## 3. 讨论过程与观点演进",
        "## 4. 核心论点与论证", "## 5. 重要反方观点与边界条件",
        "## 6. 用户标记与批注", "## 7. 讨论后形成的新认识",
        "## 8. 尚未解决的问题", "## 9. 来源与完整性说明"
    ],
    "knowledge_context": [
        "# 知识上下文", "## 1. 摘要", "## 2. 范围与检索覆盖",
        "## 3. 稳定概念", "## 4. 知识关系", "## 5. 分歧与开放问题", "## 6. 来源清单"
    ],
    "knowledge_item": [
        "# 知识条目", "## 核心命题", "## 适用范围", "## 来源证据", "## 关联关系", "## 未解决问题"
    ],
    "audit_report": ["# 审核报告", "## 审核对象", "## 审核结论", "## 问题清单", "## 来源覆盖"]
}

def validate(payload: dict) -> list[str]:
    errors=[]
    if not isinstance(payload, dict): return ["payload 必须是 JSON 对象"]
    at=payload.get("artifact_type")
    if not isinstance(at,str) or at not in ARTIFACT_TYPES: errors.append(f"artifact_type 不在 P1 白名单中: {at!r}")
    title=payload.get("title")
    if not isinstance(title,str) or not title.strip() or len(title)>500: errors.append("title 必须为 1–500 字符的非空字符串")
    task=payload.get("task_id")
    if not isinstance(task,str) or not TASK_RE.fullmatch(task): errors.append("task_id 必须符合 task_<safe-id>")
    fmt=payload.get("format")
    if not isinstance(fmt,str) or fmt not in {"markdown","json"}: errors.append("format 必须为 markdown 或 json")
    content=payload.get("content")
    if not isinstance(content,str) or not content.strip(): errors.append("content 必须为非空字符串")
    elif len(content)>200_000: errors.append("content 超过 P3 200,000 字符读回安全上限（P1 get_artifact 最大返回 200,000 字符）")
    if fmt=="json" and isinstance(content,str):
        try: json.loads(content)
        except Exception: errors.append("format=json 时 content 必须是合法 JSON")
    source_ids=payload.get("source_ids")
    if not isinstance(source_ids,list) or len(source_ids)>100:
        errors.append("source_ids 必须是最多 100 项的数组")
        source_ids=[]
    if not source_ids: errors.append("source_ids 至少需要一个可追溯来源")
    seen=set()
    for sid in source_ids:
        if not isinstance(sid,str):
            errors.append(f"source_id 必须是字符串: {sid!r}")
            continue
        if not (SOURCE_RE.fullmatch(sid) or EXTERNAL_RE.fullmatch(sid)):
            errors.append(f"source_id 格式不合法: {sid!r}")
        if sid in seen: errors.append(f"source_ids 重复: {sid}")
        seen.add(sid)
    attrs=payload.get("source_attribution")
    if not isinstance(attrs,list) or len(attrs)>200:
        errors.append("source_attribution 必须是最多 200 项的数组")
        attrs=[]
    attributed=set()
    pairs=set()
    for i,item in enumerate(attrs):
        if not isinstance(item,dict):
            errors.append(f"source_attribution[{i}] 必须是对象"); continue
        sid=item.get("source_id")
        if not isinstance(sid,str):
            errors.append(f"source_attribution[{i}].source_id 必须是字符串")
        elif sid not in seen: errors.append(f"source_attribution[{i}].source_id 必须属于 source_ids")
        else: attributed.add(sid)
        origin=item.get("attribution")
        if not isinstance(origin,str) or origin not in ATTRIBUTIONS: errors.append(f"source_attribution[{i}].attribution 不合法")
        stance=item.get("user_stance", "not_expressed")
        if not isinstance(stance,str) or stance not in USER_STANCES: errors.append(f"source_attribution[{i}].user_stance 不合法")
        if not isinstance(item.get("claim_id"),str) or not item.get("claim_id","").strip(): errors.append(f"source_attribution[{i}].claim_id 必填")
        if not isinstance(item.get("claim"),str) or not item.get("claim","").strip(): errors.append(f"source_attribution[{i}].claim 必填")
        if isinstance(sid,str) and sid.startswith("external:") and not (item.get("source_type")=="external" or origin=="external"):
            errors.append(f"外部来源 {sid} 必须显式标记 source_type=external 或 attribution=external")
        if isinstance(sid,str) and isinstance(item.get("claim_id"),str):
            pair=(sid,item.get("claim_id"))
            if pair in pairs: errors.append(f"重复的 source_id + claim_id: {pair}")
            pairs.add(pair)
    for sid in seen-attributed:
        errors.append(f"source_id 缺少 source_attribution: {sid}")
    if isinstance(at,str) and at in REQUIRED_HEADINGS and isinstance(content,str):
        for heading in REQUIRED_HEADINGS[at]:
            if heading not in content: errors.append(f"{at} 缺少必需章节: {heading}")
    if isinstance(content,str) and content.startswith("---\n"):
        errors.append("Artifact content 不应再包含第二层 YAML frontmatter；P1 会自动生成外层 frontmatter")
    return errors

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("payload",type=Path)
    args=ap.parse_args()
    try: payload=json.loads(args.payload.read_text(encoding="utf-8"))
    except Exception as e:
        print(json.dumps({"ok":False,"errors":[f"无法读取 JSON: {e}"]},ensure_ascii=False,indent=2)); return 2
    errors=validate(payload)
    print(json.dumps({"ok":not errors,"errors":errors,"artifact_type":payload.get("artifact_type"),"source_count":len(payload.get("source_ids",[])) if isinstance(payload.get("source_ids"),list) else 0},ensure_ascii=False,indent=2))
    return 0 if not errors else 1

if __name__=="__main__": sys.exit(main())
