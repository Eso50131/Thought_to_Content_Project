#!/usr/bin/env python3
"""Static P3/P4 Skill and package validator. Python standard library only."""
from pathlib import Path
import json, re, sys

ROOT = Path(__file__).resolve().parents[1]
SKILL_ROOT = ROOT / "skills"
REQUIRED = {
    "thought-hub-workflow", "knowledge-wiki-builder", "knowledge-curator",
    "conversation-analyst", "thinking-dossier-auditor",
    "thought-to-content-workflow", "content-strategist", "story-architect",
    "social-copy-editor", "visual-producer", "content-auditor",
}
errors = []
found = set()
if not SKILL_ROOT.is_dir():
    errors.append("Missing skills")
else:
    for d in sorted(SKILL_ROOT.iterdir()):
        if not d.is_dir():
            continue
        f = d / "SKILL.md"
        if not f.is_file():
            errors.append(f"{d.name}: missing SKILL.md")
            continue
        text = f.read_text(encoding="utf-8")
        if not text.startswith("---\n"):
            errors.append(f"{d.name}: missing YAML frontmatter")
            continue
        end = text.find("\n---\n", 4)
        if end < 0:
            errors.append(f"{d.name}: unclosed frontmatter")
            continue
        fm = text[4:end]
        name = re.search(r"^name:\s*([a-z0-9-]+)\s*$", fm, re.M)
        desc = re.search(r"^description:\s*(.+)$", fm, re.M)
        if not name or name.group(1) != d.name:
            errors.append(f"{d.name}: name mismatch")
        if not desc or len(desc.group(1).strip()) < 40:
            errors.append(f"{d.name}: description missing/too short")
        agent = d / "agents" / "openai.yaml"
        if not agent.is_file() or "allow_implicit_invocation: false" not in agent.read_text(encoding="utf-8"):
            errors.append(f"{d.name}: missing explicit invocation policy")
        for ref in re.findall(r"`references/([^`]+)`", text):
            if not (d / "references" / ref).is_file():
                errors.append(f"{d.name}: missing references/{ref}")
        found.add(d.name)

missing = REQUIRED - found
extra = found - REQUIRED
if missing: errors.append("Missing Skills: " + ", ".join(sorted(missing)))
if extra: errors.append("Unexpected Skills: " + ", ".join(sorted(extra)))

manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
if set(manifest["groups"]["knowledge"] + manifest["groups"]["content"]) != REQUIRED:
    errors.append("manifest skills list does not match required set")

deck = json.loads((ROOT / "templates" / "sample-deck.json").read_text(encoding="utf-8"))
slides = deck.get("slides", [])
if not (4 <= len(slides) <= 10):
    errors.append("sample deck must contain 4–10 slides")
for i, s in enumerate(slides, 1):
    if not s.get("alt") or len(s["alt"]) < 4:
        errors.append(f"slide {i}: missing alt")
    if s.get("type") not in {"cover","scene","concept","compare","process","quote","summary"}:
        errors.append(f"slide {i}: unsupported type")
    body = " ".join(str(s.get(k, "")) for k in ("title","subtitle","body","callout","takeaway","quote","closing_question"))
    if len(body) > 260:
        errors.append(f"slide {i}: likely over-capacity text ({len(body)} chars)")
    diagram = s.get("diagram")
    if diagram:
        if diagram.get("kind") != "flow":
            errors.append(f"slide {i}: unsupported structured diagram kind")
        nodes = diagram.get("nodes", [])
        if not (2 <= len(nodes) <= 4):
            errors.append(f"slide {i}: SVG flow diagram must have 2–4 nodes")
        if any(not n.get("label") or not n.get("detail") for n in nodes):
            errors.append(f"slide {i}: SVG diagram node missing label/detail")

print("P3/P4 Package Validation")
print(f"Skills found: {len(found)}")
print(f"Sample slides: {len(slides)}")
if errors:
    for e in errors: print("FAIL:", e)
    sys.exit(1)
print("PASS: Skill frontmatter, references, invocation policy, manifest and sample deck")
