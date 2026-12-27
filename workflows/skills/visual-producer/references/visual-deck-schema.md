# Visual deck JSON schema (v1)

A deck is a UTF-8 JSON object:
```json
{
  "schema_version": "1.0",
  "task_id": "task_20261123_120000",
  "title": "A short internal deck title",
  "brand": "Thought Notes",
  "theme": "editorial-warm",
  "slides": [
    {
      "id": "cover",
      "type": "cover",
      "eyebrow": "从一个现实问题出发",
      "title": "一个值得继续追问的问题",
      "subtitle": "一句简短的读者收益承诺",
      "body": "",
      "callout": "核心问题",
      "items": [],
      "alt": "封面包含一个问题标题和简短说明"
    }
  ]
}
```

Allowed slide types:
- `cover`: eyebrow, title, subtitle, callout.
- `scene`: title, body, callout, items.
- `concept`: title, body, nodes (array of {label, detail}), relation_label.
- `compare`: title, left (object {label, body, items}), right (same), takeaway.
- `process`: title, items (3–5 strings), takeaway.
- `quote`: title, quote, attribution (only if source is known), body.
- `summary`: title, takeaway, items, closing_question.

All user-provided text must be rendered as text, never injected as executable HTML. The renderer uses textContent / escaped HTML. Do not place credentials or private source text in public slides.

## Mobile constraints

- 1080×1440 px default output.
- Cover title: <= 26 Chinese characters where possible.
- Body copy: target <= 90 Chinese characters per slide; split long explanations.
- List slides: 3–5 items; each item ideally <= 24 Chinese characters.
- Font sizes: title 84 px; body 44 px; secondary 36 px; footnote 30 px.
- Use a maximum of two columns for compare slides.
- Add `alt` to every slide.
- If the text exceeds the template capacity, split the slide or revise the copy; never shrink below the minimum font size to squeeze it in.


## Structured SVG flow diagram

Optional field on a slide:
```json
{
  "diagram": {
    "kind": "flow",
    "direction": "horizontal",
    "connector": "逐步拆解",
    "nodes": [
      {"label": "问题", "detail": "读者真正困惑的是什么？"},
      {"label": "机制", "detail": "哪些因素共同影响结果？"},
      {"label": "边界", "detail": "结论在哪些条件下成立？"}
    ]
  }
}
```

The local renderer converts this structured data into a safe SVG file under `source/diagram_NN.svg`, then embeds the SVG for PNG rendering. The renderer does not accept arbitrary inline SVG or script markup from deck JSON.
