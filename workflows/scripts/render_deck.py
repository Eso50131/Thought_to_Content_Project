#!/usr/bin/env python3
"""Render a mobile-first HTML carousel deck to PNG using Playwright + Chromium."""
from pathlib import Path
import argparse, json, os, sys, html, base64
from xml.sax.saxutils import escape as xml_escape


def build_flow_svg(diagram):
    nodes = diagram.get("nodes", [])
    if not (2 <= len(nodes) <= 4):
        raise ValueError("SVG flow diagram requires 2–4 nodes.")
    width, height = 960, 340
    gap = 34
    card_w = (width - 2*48 - gap*(len(nodes)-1)) / len(nodes)
    card_h = 224
    y = 52
    palette = [
        ("#fffdf8", "#d8d2c8", "#bd573b"),
        ("#edf2ef", "#bfd0c9", "#527a78"),
        ("#f2ece3", "#d9cbb8", "#bd573b"),
        ("#edf0f5", "#c5cedb", "#527a78")
    ]
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">']
    parts.append('<rect width="100%" height="100%" fill="none"/>')
    for i, node in enumerate(nodes):
        x = 48 + i*(card_w+gap)
        fill, stroke, accent = palette[i % len(palette)]
        parts.append(f'<rect x="{x:.1f}" y="{y}" width="{card_w:.1f}" height="{card_h}" rx="22" fill="{fill}" stroke="{stroke}" stroke-width="3"/>')
        parts.append(f'<rect x="{x+22:.1f}" y="{y+26}" width="8" height="52" rx="4" fill="{accent}"/>')
        label = xml_escape(str(node.get("label","")))
        detail = str(node.get("detail",""))
        parts.append(f'<text x="{x+48:.1f}" y="{y+70}" font-family="Noto Sans CJK SC, Microsoft YaHei, sans-serif" font-size="42" font-weight="700" fill="#222522">{label}</text>')
        chars_per_line = max(1, int((card_w - 52) // 36))
        chunks = [detail[j:j+chars_per_line] for j in range(0, len(detail), chars_per_line)] or [""]
        if len(chunks) > 3:
            raise ValueError("SVG node detail exceeds card capacity; shorten or split the diagram.")
        tspans = "".join(f'<tspan x="{x+26:.1f}" dy="{0 if k == 0 else 42}">{xml_escape(chunk)}</tspan>' for k, chunk in enumerate(chunks))
        parts.append(f'<text x="{x+26:.1f}" y="{y+124}" font-family="Noto Sans CJK SC, Microsoft YaHei, sans-serif" font-size="36" fill="#666b65">{tspans}</text>')
        if i < len(nodes)-1:
            cx = x + card_w + gap/2
            parts.append(f'<path d="M {cx-10:.1f} 147 L {cx+10:.1f} 147 M {cx+2:.1f} 139 L {cx+10:.1f} 147 L {cx+2:.1f} 155" fill="none" stroke="#bd573b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>')
    if diagram.get("connector"):
        label = xml_escape(str(diagram["connector"]))
        parts.append(f'<text x="{width/2}" y="322" text-anchor="middle" font-family="Noto Sans CJK SC, Microsoft YaHei, sans-serif" font-size="36" fill="#bd573b">{label}</text>')
    parts.append("</svg>")
    return "".join(parts)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("deck", help="Path to deck.json")
    ap.add_argument("--output", default="output", help="Output directory")
    ap.add_argument("--template", default=None, help="Optional slide.html path")
    ap.add_argument("--chromium", default=os.environ.get("CHROMIUM_PATH"), help="Optional Chromium executable")
    args = ap.parse_args()

    deck_path = Path(args.deck).resolve()
    out = Path(args.output).resolve()
    out.mkdir(parents=True, exist_ok=True)
    slides_dir = out / "slides"
    slides_dir.mkdir(exist_ok=True)
    source_dir = out / "source"
    source_dir.mkdir(exist_ok=True)

    deck = json.loads(deck_path.read_text(encoding="utf-8"))
    slides = deck.get("slides", [])
    if not (4 <= len(slides) <= 10):
        raise SystemExit("Deck must contain 4–10 slides.")
    for idx, slide in enumerate(slides, 1):
        if not slide.get("alt"):
            raise SystemExit(f"Slide {idx} missing alt text.")

    package_root = Path(__file__).resolve().parents[1]
    template_path = Path(args.template).resolve() if args.template else package_root / "templates" / "slide.html"
    template_html = template_path.read_text(encoding="utf-8")
    (source_dir / "slide.html").write_text(template_html, encoding="utf-8")
    (out / "deck.json").write_text(json.dumps(deck, ensure_ascii=False, indent=2), encoding="utf-8")

    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        raise SystemExit("Playwright is not installed. Run scripts/setup-renderer.ps1. " + str(exc))

    report = {
        "task_id": deck.get("task_id"),
        "deck_title": deck.get("title"),
        "canvas": {"width": 1080, "height": 1440, "aspect_ratio": "3:4"},
        "slide_count": len(slides),
        "render_engine": "Python Playwright + Chromium",
        "slides": [],
        "mobile_previews": [],
        "errors": [],
        "warnings": [],
    }

    with sync_playwright() as p:
        launch_args = {"headless": True, "args": ["--no-sandbox", "--disable-dev-shm-usage"]}
        if args.chromium:
            launch_args["executable_path"] = args.chromium
        browser = p.chromium.launch(**launch_args)
        page = browser.new_page(viewport={"width": 1080, "height": 1440}, device_scale_factor=1)
        page.set_content(template_html, wait_until="load")
        page.evaluate("() => document.fonts.ready")

        for idx, slide in enumerate(slides, 1):
            if slide.get("diagram", {}).get("kind") == "flow":
                svg = build_flow_svg(slide["diagram"])
                svg_name = f"diagram_{idx:02d}.svg"
                (source_dir / svg_name).write_text(svg, encoding="utf-8")
                slide["diagram_data_url"] = "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("ascii")
                slide["diagram_alt"] = slide.get("alt", "概念关系示意图")
            page.evaluate("([s,i,t,b]) => window.renderSlide(s,i,t,b)", [slide, idx - 1, len(slides), deck.get("brand", "THOUGHT NOTES")])
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(100)
            filename = f"slide_{idx:02d}.png"
            target = slides_dir / filename
            page.locator("#slide").screenshot(path=str(target), animations="disabled")
            qa = page.evaluate("""() => {
              const root = document.querySelector('#slide');
              const rb = root.getBoundingClientRect();
              const nodes = Array.from(root.querySelectorAll('*'));
              const overflow = [];
              const smallFonts = [];
              for (const el of nodes) {
                const cs = getComputedStyle(el);
                const directText = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim();
                if (directText) {
                  const fs = parseFloat(cs.fontSize || '0');
                  if (fs > 0 && fs < 30) smallFonts.push({tag:el.tagName, cls:el.className, fontSize:fs, text:directText.slice(0,40)});
                }
                const r = el.getBoundingClientRect();
                if (!el.classList.contains('decoration') && r.width > 0 && r.height > 0 &&
                    (r.left < rb.left - 2 || r.top < rb.top - 2 || r.right > rb.right + 2 || r.bottom > rb.bottom + 2)) {
                  overflow.push({tag:el.tagName, cls:el.className, rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}});
                }
                if (el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflow !== 'visible') {
                  overflow.push({tag:el.tagName, cls:el.className, reason:'scroll-height'});
                }
              }
              return {
                width: root.clientWidth, height: root.clientHeight,
                overflow, smallFonts,
                title: root.querySelector('h1')?.innerText || '',
                bodyTextLength: (root.querySelector('.body-copy')?.innerText || '').length
              };
            }""")
            result = {"slide": idx, "file": f"slides/{filename}", "type": slide.get("type"), "alt": slide.get("alt"), "qa": qa}
            report["slides"].append(result)
            if qa["width"] != 1080 or qa["height"] != 1440:
                report["errors"].append(f"slide {idx}: unexpected canvas size")
            if qa["overflow"]:
                report["errors"].append(f"slide {idx}: detected overflow/clipping candidates")
            if qa["smallFonts"]:
                report["warnings"].append(f"slide {idx}: text below 30px detected")

        image_tags = "\n".join(
            f'<figure><img src="slides/slide_{i:02d}.png" alt="{html.escape(s.get("alt",""), quote=True)}"><figcaption>第 {i} 页 / {len(slides)}</figcaption></figure>'
            for i, s in enumerate(slides, 1)
        )
        inline_tags = []
        for i, s in enumerate(slides, 1):
            img_bytes = (slides_dir / f"slide_{i:02d}.png").read_bytes()
            data_url = "data:image/png;base64," + base64.b64encode(img_bytes).decode("ascii")
            inline_tags.append(
                f'<figure><img src="{data_url}" alt="{html.escape(s.get("alt",""), quote=True)}"><figcaption>第 {i} 页 / {len(slides)}</figcaption></figure>'
            )
        preview_shell = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mobile preview</title>
<style>body{margin:0;background:#e7e4dd;font-family:Arial,'Microsoft YaHei',sans-serif}main{max-width:390px;margin:0 auto;padding:12px 0 40px}figure{margin:0 0 16px;background:#fff}img{display:block;width:100%;height:auto;aspect-ratio:3/4;object-fit:contain}figcaption{padding:8px 12px;color:#666;font-size:12px}</style></head><body><main>__IMAGES__</main></body></html>"""
        preview_html = preview_shell.replace("__IMAGES__", image_tags)
        preview_inline = preview_shell.replace("__IMAGES__", "\n".join(inline_tags))
        preview_path = out / "preview.html"
        preview_path.write_text(preview_html, encoding="utf-8")

        preview_page = browser.new_page(viewport={"width": 360, "height": 844}, device_scale_factor=1)
        preview_page.set_content(preview_inline, wait_until="load")
        preview_page.screenshot(path=str(out / "mobile-preview-360.png"), full_page=True)
        report["mobile_previews"].append({"width":360,"file":"mobile-preview-360.png"})
        preview_page.set_viewport_size({"width":390,"height":844})
        preview_page.screenshot(path=str(out / "mobile-preview-390.png"), full_page=True)
        report["mobile_previews"].append({"width":390,"file":"mobile-preview-390.png"})
        browser.close()

    report["status"] = "pass" if not report["errors"] else "fail"
    (out / "render_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"status":report["status"],"slides":report["slide_count"],"errors":report["errors"],"warnings":report["warnings"],"output":str(out)}, ensure_ascii=False, indent=2))
    return 1 if report["errors"] else 0

if __name__ == "__main__":
    sys.exit(main())
