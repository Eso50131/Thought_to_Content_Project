(() => {
  if (window.__thoughtCaptureAnnotationOverlayLoaded) return;
  window.__thoughtCaptureAnnotationOverlayLoaded = true;

  const TYPES = ["must_keep", "agree", "disagree", "follow_up", "note", "exclude", "tag"];
  const PREFIX = "thought-capture-";

  function normalizeWhitespace(value) {
    return String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  }

  function collectTextNodes(root) {
    const nodes = [];
    if (!root) return nodes;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (parent.closest("script,style,noscript,template")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while ((node = walker.nextNode())) nodes.push(node);
    return nodes;
  }

  function buildTextIndex(root) {
    const nodes = collectTextNodes(root);
    let text = "";
    const spans = [];
    for (const node of nodes) {
      const start = text.length;
      text += node.nodeValue || "";
      spans.push({ node, start, end: text.length });
    }
    return { text, spans };
  }

  function pointAt(spans, offset, textLength, isEnd = false) {
    if (!spans.length) return null;
    const safe = Math.max(0, Math.min(textLength, offset));
    for (let i = 0; i < spans.length; i += 1) {
      const span = spans[i];
      if (safe < span.end || (safe === span.end && (isEnd || i === spans.length - 1))) {
        return { node: span.node, offset: Math.max(0, Math.min(span.end - span.start, safe - span.start)) };
      }
      if (safe === span.start) return { node: span.node, offset: 0 };
    }
    const last = spans[spans.length - 1];
    return { node: last.node, offset: last.end - last.start };
  }

  function rangeFromOffsets(index, start, end) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > index.text.length) return null;
    const a = pointAt(index.spans, start, index.text.length, false);
    const b = pointAt(index.spans, end, index.text.length, true);
    if (!a || !b) return null;
    try {
      const range = document.createRange();
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      return range.collapsed ? null : range;
    } catch { return null; }
  }

  function offsetFromRangeBoundary(root, container, offset) {
    try {
      const prefix = document.createRange();
      prefix.selectNodeContents(root);
      prefix.setEnd(container, offset);
      return prefix.toString().length;
    } catch {
      return null;
    }
  }

  function overlapRangesForRoot(root, intervals) {
    if (!root || intervals.length < 2) return { two: [], threePlus: [], segments: 0 };
    const index = buildTextIndex(root);
    const events = [];
    for (const interval of intervals) {
      if (!Number.isInteger(interval.start) || !Number.isInteger(interval.end) || interval.end <= interval.start) continue;
      events.push({ position: interval.start, delta: 1, id: interval.id });
      events.push({ position: interval.end, delta: -1, id: interval.id });
    }
    events.sort((a, b) => a.position - b.position || a.delta - b.delta);
    const active = new Set();
    const two = [];
    const threePlus = [];
    let segments = 0;
    let i = 0;
    while (i < events.length) {
      const position = events[i].position;
      while (i < events.length && events[i].position === position) {
        const event = events[i++];
        if (event.delta < 0) active.delete(event.id);
        else active.add(event.id);
      }
      const nextPosition = events[i]?.position;
      if (!Number.isInteger(nextPosition) || nextPosition <= position || active.size < 2) continue;
      const range = rangeFromOffsets(index, position, nextPosition);
      if (!range) continue;
      (active.size >= 3 ? threePlus : two).push(range);
      segments += 1;
    }
    return { two, threePlus, segments };
  }

  function normalizeWithMap(value) {
    const source = String(value || "");
    let normalized = "";
    const starts = [];
    const ends = [];
    let i = 0;
    while (i < source.length) {
      if (/\s/.test(source[i])) {
        const start = i;
        while (i < source.length && /\s/.test(source[i])) i += 1;
        if (normalized && i < source.length) {
          normalized += " ";
          starts.push(start);
          ends.push(i);
        }
      } else {
        normalized += source[i];
        starts.push(i);
        ends.push(i + 1);
        i += 1;
      }
    }
    return { normalized, starts, ends };
  }

  function commonSuffixLength(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i += 1;
    return i;
  }

  function commonPrefixLength(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
    return i;
  }

  function findCandidates(text, quote) {
    const candidates = [];
    if (!quote) return candidates;
    let from = 0;
    while (from <= text.length - quote.length) {
      const index = text.indexOf(quote, from);
      if (index < 0) break;
      candidates.push({ start: index, end: index + quote.length, strategy: "exact_quote" });
      from = index + Math.max(1, quote.length);
    }
    return candidates;
  }

  function findNormalizedCandidates(text, quote) {
    const source = normalizeWithMap(text);
    const target = normalizeWhitespace(quote);
    if (!target) return [];
    const candidates = [];
    let from = 0;
    while (from <= source.normalized.length - target.length) {
      const index = source.normalized.indexOf(target, from);
      if (index < 0) break;
      const start = source.starts[index];
      const end = source.ends[index + target.length - 1];
      candidates.push({ start, end, strategy: "normalized_quote" });
      from = index + Math.max(1, target.length);
    }
    return candidates;
  }

  function findCompactCandidates(text, quote) {
    const source = String(text || "");
    const target = String(quote || "").replace(/\s+/g, "");
    if (!target) return [];
    let compact = "";
    const starts = [];
    const ends = [];
    for (let i = 0; i < source.length; i += 1) {
      if (/\s/.test(source[i])) continue;
      compact += source[i];
      starts.push(i);
      ends.push(i + 1);
    }
    const candidates = [];
    let from = 0;
    while (from <= compact.length - target.length) {
      const index = compact.indexOf(target, from);
      if (index < 0) break;
      candidates.push({ start: starts[index], end: ends[index + target.length - 1], strategy: "compact_quote" });
      from = index + Math.max(1, target.length);
    }
    return candidates;
  }

  function resolveRange(root, annotation) {
    if (!root || !annotation || annotation.status === "retracted") return null;
    const index = buildTextIndex(root);
    if (!index.text) return null;

    if (annotation.target_type === "message" && !annotation.selected_text) {
      const range = document.createRange();
      try { range.selectNodeContents(root); return range.collapsed ? null : { range, strategy: "whole_message" }; }
      catch { return null; }
    }

    const quote = String(annotation.selected_text || "");
    if (!quote) return null;
    const start = annotation.start_offset;
    const end = annotation.end_offset;
    if (Number.isInteger(start) && Number.isInteger(end)) {
      const range = rangeFromOffsets(index, start, end);
      if (range && range.toString() === quote) return { range, strategy: "stored_offsets" };
    }

    let candidates = findCandidates(index.text, quote);
    if (!candidates.length) candidates = findNormalizedCandidates(index.text, quote);
    if (!candidates.length) candidates = findCompactCandidates(index.text, quote);
    if (!candidates.length) return null;

    const prefix = normalizeWhitespace(annotation.prefix_text || "");
    const suffix = normalizeWhitespace(annotation.suffix_text || "");
    const scored = candidates.map((candidate) => {
      const before = normalizeWhitespace(index.text.slice(Math.max(0, candidate.start - 500), candidate.start));
      const after = normalizeWhitespace(index.text.slice(candidate.end, candidate.end + 500));
      const leftScore = prefix ? commonSuffixLength(before, prefix.slice(-Math.min(120, prefix.length))) : 0;
      const rightScore = suffix ? commonPrefixLength(after, suffix.slice(0, Math.min(120, suffix.length))) : 0;
      const offsetDistance = Number.isInteger(start) ? Math.abs(candidate.start - start) : 0;
      return { ...candidate, score: leftScore + rightScore, offsetDistance };
    });
    scored.sort((a, b) => b.score - a.score || a.offsetDistance - b.offsetDistance);
    const best = scored[0];
    if (scored.length > 1 && best.score === scored[1].score && best.offsetDistance === scored[1].offsetDistance && best.score === 0) return null;
    const range = rangeFromOffsets(index, best.start, best.end);
    return range ? { range, strategy: best.strategy } : null;
  }

  class AnnotationOverlay {
    constructor(options = {}) {
      this.getMessageNodes = options.getMessageNodes;
      this.getMessageId = options.getMessageId;
      this.getContentRoot = options.getContentRoot;
      this.isUiTarget = options.isUiTarget || (() => false);
      this.onActivate = options.onActivate || (() => {});
      this.annotations = [];
      this.entries = new Map();
      this.renderSequence = 0;
      this.stats = { supported: !!(window.CSS?.highlights && window.Highlight), total: 0, rendered: 0, unresolved: 0, overlapSegments: 0 };
      this.handleClick = this.handleClick.bind(this);
      document.addEventListener("click", this.handleClick, true);
    }

    setAnnotations(annotations) {
      this.annotations = Array.isArray(annotations) ? annotations : [];
      return this.render();
    }

    async render() {
      const sequence = ++this.renderSequence;
      const registry = window.CSS?.highlights;
      if (!registry || typeof window.Highlight !== "function") {
        this.stats = { supported: false, total: this.annotations.length, rendered: 0, unresolved: this.annotations.length, overlapSegments: 0 };
        this.clearRegistry();
        return this.stats;
      }

      const nodes = this.getMessageNodes?.() || [];
      const messageMap = new Map();
      for (const node of nodes) {
        const id = await this.getMessageId?.(node, nodes);
        if (id) messageMap.set(id, node);
      }
      if (sequence !== this.renderSequence) return this.stats;

      const grouped = new Map(TYPES.map((type) => [type, []]));
      const intervalsByRoot = new Map();
      const nextEntries = new Map();
      let unresolved = 0;
      const active = this.annotations
        .filter((item) => item && item.status !== "retracted" && item.annotation_id && item.message_id)
        .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));

      for (const annotation of active) {
        const node = messageMap.get(annotation.message_id);
        if (!node) { unresolved += 1; continue; }
        const root = this.getContentRoot?.(node) || node;
        const resolved = resolveRange(root, annotation);
        if (!resolved) { unresolved += 1; continue; }
        const type = TYPES.includes(annotation.annotation_type) ? annotation.annotation_type : "note";
        grouped.get(type).push(resolved.range);
        nextEntries.set(annotation.annotation_id, { annotation, range: resolved.range, root, strategy: resolved.strategy });

        // Text-range marks participate in overlap shading. Whole-message marks
        // remain a separate semantic layer and must not darken every text span.
        if (annotation.target_type === "text_range") {
          const start = offsetFromRangeBoundary(root, resolved.range.startContainer, resolved.range.startOffset);
          const end = offsetFromRangeBoundary(root, resolved.range.endContainer, resolved.range.endOffset);
          if (Number.isInteger(start) && Number.isInteger(end) && end > start) {
            if (!intervalsByRoot.has(root)) intervalsByRoot.set(root, []);
            intervalsByRoot.get(root).push({ id: annotation.annotation_id, start, end });
          }
        }
      }
      if (sequence !== this.renderSequence) return this.stats;

      for (const [type, ranges] of grouped) {
        const name = `${PREFIX}${type.replaceAll("_", "-")}`;
        if (!ranges.length) { registry.delete(name); continue; }
        const highlight = new window.Highlight();
        for (const range of ranges) highlight.add(range);
        highlight.priority = type === "must_keep" ? 7 : type === "follow_up" ? 6 : type === "disagree" ? 5 : type === "agree" ? 4 : type === "note" ? 3 : type === "tag" ? 2 : 1;
        registry.set(name, highlight);
      }

      const overlapTwo = new window.Highlight();
      const overlapThreePlus = new window.Highlight();
      let overlapSegments = 0;
      for (const [root, intervals] of intervalsByRoot) {
        const overlaps = overlapRangesForRoot(root, intervals);
        for (const range of overlaps.two) overlapTwo.add(range);
        for (const range of overlaps.threePlus) overlapThreePlus.add(range);
        overlapSegments += overlaps.segments;
      }
      overlapTwo.priority = 100;
      overlapThreePlus.priority = 110;
      if (overlapTwo.size) registry.set(`${PREFIX}overlap-2`, overlapTwo);
      else registry.delete(`${PREFIX}overlap-2`);
      if (overlapThreePlus.size) registry.set(`${PREFIX}overlap-3plus`, overlapThreePlus);
      else registry.delete(`${PREFIX}overlap-3plus`);

      this.entries = nextEntries;
      this.stats = { supported: true, total: active.length, rendered: nextEntries.size, unresolved, overlapSegments };
      return this.stats;
    }

    clearRegistry() {
      const registry = window.CSS?.highlights;
      if (registry) {
        for (const type of TYPES) registry.delete(`${PREFIX}${type.replaceAll("_", "-")}`);
        registry.delete(`${PREFIX}overlap-2`);
        registry.delete(`${PREFIX}overlap-3plus`);
      }
      this.entries = new Map();
    }

    findHits(x, y) {
      const hits = [];
      const priorities = { must_keep: 7, follow_up: 6, disagree: 5, agree: 4, note: 3, tag: 2, exclude: 1 };
      for (const entry of this.entries.values()) {
        if (!entry.range?.startContainer?.isConnected || !entry.range?.endContainer?.isConnected) continue;
        let rects;
        try { rects = [...entry.range.getClientRects()]; } catch { continue; }
        const rect = rects.find((item) => x >= item.left - 2 && x <= item.right + 2 && y >= item.top - 2 && y <= item.bottom + 2);
        if (!rect) continue;
        hits.push({
          ...entry,
          rect,
          area: Math.max(1, rect.width * rect.height),
          priority: priorities[entry.annotation.annotation_type] || 0
        });
      }
      return hits.sort((a, b) => a.area - b.area || b.priority - a.priority);
    }

    handleClick(event) {
      if (this.isUiTarget(event.target) || event.button !== 0) return;
      const hits = this.findHits(event.clientX, event.clientY);
      if (!hits.length) return;
      event.preventDefault();
      event.stopPropagation();
      const primary = hits[0];
      this.onActivate(primary.annotation, primary.rect, primary.strategy, hits.map((hit) => hit.annotation));
    }

    getStats() { return { ...this.stats }; }

    destroy() {
      document.removeEventListener("click", this.handleClick, true);
      this.clearRegistry();
    }
  }

  window.ThoughtCaptureAnnotationOverlay = AnnotationOverlay;
})();
