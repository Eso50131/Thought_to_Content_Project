from pathlib import Path
import json, os, re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CONTENT = (ROOT / "content.js").read_text(encoding="utf-8")
OVERLAY = (ROOT / "annotation-overlay.js").read_text(encoding="utf-8")
HIGHLIGHT_CSS = (ROOT / "highlights.css").read_text(encoding="utf-8")
TEXT = "Freedom to choose also means responsibility. A thoughtful annotation should remain visible after refresh. Another idea: I agree with this. I disagree with this. Add a note here. Exclude this section. Tag this concept."

MARKUP = f'''
<main data-app-shell-main-surface>
  <div data-thread-find-target="conversation">
    <div data-turn-key="turn-001">
      <div data-content-search-turn-key="turn-001">
        <div data-content-search-unit-key="turn-001:0:user">
          <div data-user-message-bubble><div class="whitespace-pre-wrap">{TEXT}</div></div>
        </div>
      </div>
    </div>
  </div>
</main>'''

# The fixture digest returns 0x07 bytes, so the existing message-id algorithm yields this stable ID.
MESSAGE_ID = "msg_" + "07" * 16
CONVERSATION_ID = "conv_overlay_fixture"

ANNOTATIONS = [
    {
        "schema_version": "1.0.0", "annotation_id": "ann_keep", "conversation_id": CONVERSATION_ID,
        "target_type": "text_range", "message_id": MESSAGE_ID, "annotation_type": "must_keep",
        "selected_text": "Freedom to choose", "prefix_text": "", "suffix_text": " also means responsibility.",
        "start_offset": 0, "end_offset": len("Freedom to choose"), "note": "This is the core thesis.",
        "tags": ["core", "keep"], "created_at": "2026-11-23T08:00:00.000Z", "status": "active",
        "local_sync": {"state": "synced"}
    },
    {
        "schema_version": "1.0.0", "annotation_id": "ann_follow", "conversation_id": CONVERSATION_ID,
        "target_type": "text_range", "message_id": MESSAGE_ID, "annotation_type": "follow_up",
        "selected_text": "responsibility", "prefix_text": "Freedom to choose also means ", "suffix_text": ". A thoughtful",
        "start_offset": TEXT.index("responsibility"), "end_offset": TEXT.index("responsibility") + len("responsibility"),
        "note": "How does this principle apply to collective action?", "tags": ["question"],
        "created_at": "2026-11-23T08:01:00.000Z", "status": "active", "local_sync": {"state": "pending"}
    },
    {
        "schema_version": "1.0.0", "annotation_id": "ann_retracted", "conversation_id": CONVERSATION_ID,
        "target_type": "text_range", "message_id": MESSAGE_ID, "annotation_type": "disagree",
        "selected_text": "thoughtful annotation", "start_offset": TEXT.index("thoughtful annotation"),
        "end_offset": TEXT.index("thoughtful annotation") + len("thoughtful annotation"),
        "note": "Must not render because retracted", "tags": [], "created_at": "2026-11-23T08:02:00.000Z",
        "status": "retracted", "local_sync": {"state": "synced"}
    }
]

overlap_quote = "choose also means"
overlap_start = TEXT.index(overlap_quote)
ANNOTATIONS.append({
    "schema_version": "1.0.0", "annotation_id": "ann_overlap", "conversation_id": CONVERSATION_ID,
    "target_type": "text_range", "message_id": MESSAGE_ID, "annotation_type": "note",
    "selected_text": overlap_quote, "prefix_text": TEXT[:overlap_start][-80:],
    "suffix_text": TEXT[overlap_start + len(overlap_quote):overlap_start + len(overlap_quote) + 80],
    "start_offset": overlap_start, "end_offset": overlap_start + len(overlap_quote),
    "note": "This range overlaps the must-keep annotation.", "tags": ["overlap"],
    "created_at": "2026-11-23T08:00:30.000Z", "status": "active",
    "local_sync": {"state": "synced"}
})

for annotation_id, annotation_type, quote in [
    ("ann_agree", "agree", "I agree with this"),
    ("ann_disagree", "disagree", "I disagree with this"),
    ("ann_note", "note", "Add a note here"),
    ("ann_exclude", "exclude", "Exclude this section"),
    ("ann_tag", "tag", "Tag this concept")
]:
    start = TEXT.index(quote)
    ANNOTATIONS.append({
        "schema_version": "1.0.0", "annotation_id": annotation_id, "conversation_id": CONVERSATION_ID,
        "target_type": "text_range", "message_id": MESSAGE_ID, "annotation_type": annotation_type,
        "selected_text": quote, "prefix_text": TEXT[max(0, start - 80):start],
        "suffix_text": TEXT[start + len(quote):start + len(quote) + 80],
        "start_offset": start, "end_offset": start + len(quote),
        "note": f"Details for {annotation_type}", "tags": [annotation_type],
        "created_at": "2026-11-23T08:03:00.000Z", "status": "active",
        "local_sync": {"state": "synced"}
    })

DETECTOR = '''  function detectPage() {
    return { platform: PLATFORM, providerConversationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      url: "https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", ready: true };
  }'''
CONTENT_FOR_TEST = re.sub(r'  function detectPage\(\) \{.*?\n  \}', DETECTOR, CONTENT, count=1, flags=re.S)
assert CONTENT_FOR_TEST != CONTENT

HTML = f'''<!doctype html><html><head><meta charset="utf-8"><title>Thought Capture Overlay Fixture</title>
<style>body{{font:16px/1.8 Arial,sans-serif}} main{{width:900px;margin:70px auto}} .whitespace-pre-wrap{{display:block;padding:24px;border:1px solid #ddd;min-height:100px}}</style>
<style>{HIGHLIGHT_CSS}</style></head><body>{MARKUP}
<script>
const listeners=[]; window.__annotations={json.dumps(ANNOTATIONS, ensure_ascii=False)}; window.__saved=[];
window.chrome={{runtime:{{id:'overlayfixture',onMessage:{{addListener(fn){{listeners.push(fn)}}}},sendMessage:async message=>{{
  if(message.type==='REGISTER_CONTEXT') return {{ok:true,conversation:{{conversationId:'{CONVERSATION_ID}',captureKey:'cap_overlay',platform:'chatgpt',providerConversationId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',title:'Overlay fixture',url:'https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'}}}};
  if(message.type==='GET_ANNOTATIONS') return {{ok:true,annotations:window.__annotations}};
  if(message.type==='UPDATE_ANNOTATION'){{
    const index=window.__annotations.findIndex(a=>a.annotation_id===message.annotationId);
    if(index<0) return {{ok:false,error:'annotation not found'}};
    const current=window.__annotations[index], patch=message.patch||{{}};
    const updated={{...current,annotation_type:patch.annotationType??current.annotation_type,note:patch.note??current.note,tags:patch.tags??current.tags,updated_at:new Date().toISOString(),local_sync:{{state:'synced',hubRevision:3}}}};
    window.__annotations[index]=updated;return {{ok:true,annotation:updated}};
  }}
  if(message.type==='RETRACT_ANNOTATION'){{
    const index=window.__annotations.findIndex(a=>a.annotation_id===message.annotationId);
    if(index<0) return {{ok:false,error:'annotation not found'}};
    const updated={{...window.__annotations[index],status:'retracted',updated_at:new Date().toISOString(),local_sync:{{state:'synced',hubRevision:4}}}};
    window.__annotations[index]=updated;return {{ok:true,annotation:updated}};
  }}
  if(message.type==='SAVE_ANNOTATION'){{window.__saved.push(message.input);return {{ok:true,annotation:{{annotation_id:'ann_new',...message.input,conversation_id:message.input.conversationId,message_id:message.input.messageId,annotation_type:message.input.annotationType,selected_text:message.input.selectedText,status:'active',created_at:new Date().toISOString(),local_sync:{{state:'pending'}}}}}};}}
  return {{ok:true}};
}}}}}};
Object.defineProperty(window,'crypto',{{configurable:true,value:{{subtle:{{digest:async()=>new Uint8Array(32).fill(7).buffer}}}}}});
window.__dispatchContentMessage=(message)=>new Promise(resolve=>{{const fn=listeners[0];if(!fn){{resolve({{error:'content listener missing'}});return;}}fn(message,{{}},resolve);}});
</script></body></html>'''


def main():
    checks = []
    executable = os.environ.get("CHROMIUM_BIN") or "/usr/bin/chromium"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=executable,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--no-zygote", "--disable-gpu"])
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.goto("about:blank")
            page.set_content(HTML)
            original_html = page.locator('.whitespace-pre-wrap').inner_html()
            page.add_script_tag(content=OVERLAY)
            page.add_script_tag(content=CONTENT_FOR_TEST)
            page.wait_for_function("window.CSS && CSS.highlights && CSS.highlights.has('thought-capture-follow-up')", timeout=5000)

            stats = page.evaluate("window.__thoughtCaptureOverlayStats || null")
            rendered = page.evaluate("CSS.highlights.has('thought-capture-follow-up') && CSS.highlights.has('thought-capture-follow-up')")
            assert rendered, "expected highlight groups were not registered"
            all_types = ["must-keep", "agree", "disagree", "follow-up", "note", "exclude", "tag"]
            registered_types = page.evaluate("types => types.filter(type => CSS.highlights.has(`thought-capture-${type}`))", all_types)
            assert registered_types == all_types, f"not all active annotation types were restored: {registered_types}"
            retracted_visible = page.evaluate("[...CSS.highlights.get('thought-capture-disagree')].some(r=>r.toString()==='thoughtful annotation')")
            assert not retracted_visible, "retracted annotation unexpectedly rendered"
            checks.append({"check": "active annotations restore on page load; retracted annotation excluded; all seven types registered", "registeredTypes": registered_types})
            current_html = page.locator('.whitespace-pre-wrap').inner_html()
            assert current_html == original_html, "highlight layer must not wrap or rewrite ChatGPT message DOM"
            checks.append({"check": "highlight rendering does not mutate ChatGPT message DOM"})

            # Validate the browser paints the requested type-specific highlight color.
            color = page.evaluate('''() => {
              const node=document.querySelector('.whitespace-pre-wrap').firstChild;
              return getComputedStyle(node.parentElement, '::highlight(thought-capture-follow-up)').backgroundColor;
            }''')
            assert color and color != "rgba(0, 0, 0, 0)", f"must_keep highlight color missing: {color}"
            checks.append({"check": "CSS Custom Highlight color style is active", "backgroundColor": color})
            type_colors = page.evaluate('''types => {
              const node=document.querySelector('.whitespace-pre-wrap').firstChild;
              return Object.fromEntries(types.map(type => [type, getComputedStyle(node.parentElement, `::highlight(thought-capture-${type})`).backgroundColor]));
            }''', all_types)
            assert len(set(type_colors.values())) == 7, f"annotation types must have distinct colors: {type_colors}"
            checks.append({"check": "all seven annotation types have distinct computed highlight colors", "colors": type_colors})

            # Clicking the actual highlighted text opens a detail card with note and tags.
            point = page.evaluate('''() => {
              const root=document.querySelector('.whitespace-pre-wrap');
              const text=root.firstChild;
              const range=document.createRange(); range.setStart(text,0); range.setEnd(text,'Freedom to choose'.length);
              const rect=range.getBoundingClientRect();
              return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
            }''')
            page.mouse.click(point["x"], point["y"])
            page.wait_for_selector('#thought-capture-shadow-host .annotation-detail-card', timeout=3000)
            detail = page.locator('#thought-capture-shadow-host .annotation-detail-card').inner_text()
            assert "重点保留" in detail and "This is the core thesis." in detail and "core" in detail, detail
            checks.append({"check": "clicking a highlighted quote opens the corresponding annotation detail", "detail": detail})

            # Intersecting annotations get a darker overlap highlight and can be selected independently.
            overlap_range = page.evaluate('''() => {
              const root=document.querySelector('.whitespace-pre-wrap'); const text=root.firstChild;
              const start='Freedom to '.length; const end=start+'choose'.length;
              const range=document.createRange(); range.setStart(text,start); range.setEnd(text,end);
              const rect=range.getBoundingClientRect(); return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
            }''')
            page.mouse.click(overlap_range["x"], overlap_range["y"])
            page.wait_for_selector('#thought-capture-shadow-host .annotation-detail-card', timeout=3000)
            overlap_detail = page.locator('#thought-capture-shadow-host .annotation-detail-card')
            assert "此处有 2 条重叠标记" in overlap_detail.inner_text(), overlap_detail.inner_text()
            assert overlap_detail.locator(".annotation-overlap-tabs button").count() == 2
            overlap_highlight = page.evaluate('''() => {
              const h=CSS.highlights.get('thought-capture-overlap-2');
              return h ? [...h].map(r=>r.toString()) : [];
            }''')
            assert "choose" in overlap_highlight, f"overlap range not painted: {overlap_highlight}"
            overlap_color = page.evaluate("""() => {
              const node=document.querySelector('.whitespace-pre-wrap').firstChild;
              return getComputedStyle(node.parentElement, '::highlight(thought-capture-overlap-2)').backgroundColor;
            }""")
            assert overlap_color == "rgba(76, 57, 126, 0.58)", f"overlap state should use the deeper overlay color: {overlap_color}"
            checks.append({"check":"overlapping annotations receive darker overlap highlight and both annotation tabs are available","overlapRanges":overlap_highlight,"overlapColor":overlap_color})

            # Edit the annotation from its detail card: type, note/follow-up and tags.
            overlap_detail.locator(".annotation-overlap-tabs button").filter(has_text="重点保留").click()
            overlap_detail.locator("button").filter(has_text="编辑附加信息").click()
            edit_form = overlap_detail.locator(".annotation-edit-form")
            edit_form.locator('select[aria-label="标记类型"]').select_option("follow_up")
            edit_form.locator('textarea[aria-label="批注或追问内容"]').fill("Updated follow-up question from the detail card.")
            edit_form.locator('input[aria-label="标签"]').fill("edited, overlap, edited")
            edit_form.locator("button").filter(has_text="保存修改").click()
            page.wait_for_function("window.__annotations.find(a=>a.annotation_id==='ann_keep')?.annotation_type==='follow_up' && window.__annotations.find(a=>a.annotation_id==='ann_keep')?.note==='Updated follow-up question from the detail card.'", timeout=3000)
            edited = page.evaluate("window.__annotations.find(a=>a.annotation_id==='ann_keep')")
            assert edited["tags"] == ["edited", "overlap"], edited
            assert "Updated follow-up question" in page.locator('#thought-capture-shadow-host .annotation-detail-card').inner_text()
            checks.append({"check":"detail card edits annotation type, note and deduplicated tags and refreshes the overlay","edited":edited})

            # Clearing附加信息 removes note/tags but keeps the annotation and its highlight.
            overlap_detail = page.locator('#thought-capture-shadow-host .annotation-detail-card')
            overlap_detail.locator(".annotation-overlap-tabs button").filter(has_text="批注").click()
            overlap_detail.locator("button").filter(has_text="编辑附加信息").click()
            clear_form = overlap_detail.locator(".annotation-edit-form")
            clear_form.locator("button").filter(has_text="清空附加信息").click()
            assert clear_form.locator('textarea[aria-label="批注或追问内容"]').input_value() == ""
            assert clear_form.locator('input[aria-label="标签"]').input_value() == ""
            clear_form.locator("button").filter(has_text="保存修改").click()
            page.wait_for_function("window.__annotations.find(a=>a.annotation_id==='ann_overlap')?.note==='' && window.__annotations.find(a=>a.annotation_id==='ann_overlap')?.tags.length===0", timeout=3000)
            assert page.evaluate("CSS.highlights.get('thought-capture-note') && [...CSS.highlights.get('thought-capture-note')].some(r=>r.toString()==='choose also means')"), "clearing note/tags must not remove the annotation highlight"
            checks.append({"check":"clear additional information removes note/tags but preserves the mark and its highlight"})


            # Clicking a follow-up range opens the follow-up question rather than the prior card.
            page.locator('#thought-capture-shadow-host .annotation-detail-card button').filter(has_text='关闭').click()
            point = page.evaluate('''() => {
              const root=document.querySelector('.whitespace-pre-wrap'); const text=root.firstChild;
              const start='Freedom to choose also means '.length; const end=start+'responsibility'.length;
              const range=document.createRange(); range.setStart(text,start); range.setEnd(text,end);
              const rect=range.getBoundingClientRect(); return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
            }''')
            page.mouse.click(point["x"], point["y"])
            page.wait_for_function("document.querySelector('#thought-capture-shadow-host')?.shadowRoot?.querySelector('.annotation-detail-card')?.innerText.includes('How does this principle apply to collective action?')", timeout=3000)
            checks.append({"check": "clicking follow-up highlight opens its question detail"})

            # Replace the ChatGPT message node with an equivalent new DOM node (virtualized rerender).
            page.evaluate('''() => {
              const old=document.querySelector('[data-turn-key="turn-001"]');
              const clone=old.cloneNode(true); old.replaceWith(clone);
            }''')
            page.wait_for_function("[...CSS.highlights.get('thought-capture-follow-up')].some(r=>r.toString()==='Freedom to choose' && r.startContainer.parentElement?.closest('[data-turn-key=\"turn-001\"]'))", timeout=4000)
            # ensure live range now belongs to the replacement node
            connected = page.evaluate('''() => {
              const highlights=CSS.highlights.get('thought-capture-follow-up');
              return [...highlights].every(range=>range.startContainer.isConnected && range.startContainer.parentElement.closest('[data-turn-key="turn-001"]'));
            }''')
            assert connected, "highlight range was not rebound to replacement virtualized message node"
            checks.append({"check": "annotations re-anchor after ChatGPT DOM node replacement"})

            # A changed DOM text should use quote/context fallback, not a stale offset.
            page.evaluate('''() => {
              const root=document.querySelector('.whitespace-pre-wrap');
              root.firstChild.nodeValue='Preface inserted. Freedom to choose also means responsibility. A thoughtful annotation should remain visible after refresh.';
            }''')
            page.wait_for_timeout(450)
            quote_present = page.evaluate('''() => {
              const h=CSS.highlights.get('thought-capture-follow-up');
              return !!h && [...h].some(r=>r.toString()==='Freedom to choose');
            }''')
            assert quote_present, "quote/context resolver did not recover highlight after text offset shift"
            checks.append({"check": "quote/context fallback re-anchors after preceding text insertion"})

            # Re-open the edited annotation itself (the previous detail was for the separate follow-up mark).
            page.locator('#thought-capture-shadow-host .annotation-detail-card button').filter(has_text='关闭').click()
            edited_anchor = page.evaluate('''() => {
              const text=document.querySelector('.whitespace-pre-wrap').firstChild;
              const start=text.nodeValue.indexOf('Freedom'); const range=document.createRange();
              range.setStart(text,start); range.setEnd(text,start+'Freedom'.length);
              const rect=range.getBoundingClientRect(); return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
            }''')
            page.mouse.click(edited_anchor["x"], edited_anchor["y"])
            page.wait_for_function("document.querySelector('#thought-capture-shadow-host')?.shadowRoot?.querySelector('.annotation-detail-card')?.innerText.includes('Updated follow-up question from the detail card.')", timeout=3000)

            # Soft-retract from the detail card; the highlight disappears while the record remains.
            detail = page.locator('#thought-capture-shadow-host .annotation-detail-card')
            detail.locator("button").filter(has_text="取消标记").click()
            detail.locator("button").filter(has_text="确认取消标记").click()
            page.wait_for_function("window.__annotations.find(a=>a.annotation_id==='ann_keep')?.status==='retracted'", timeout=3000)
            page.wait_for_function("!CSS.highlights.get('thought-capture-follow-up') || [...CSS.highlights.get('thought-capture-follow-up')].every(r=>r.toString()!=='Freedom to choose')", timeout=3000)
            assert page.evaluate("window.__annotations.some(a=>a.annotation_id==='ann_keep' && a.status==='retracted')"), "soft-retracted record must remain in local data"
            checks.append({"check":"cancel mark soft-retracts record, removes its highlight and retains the history record"})

            page.evaluate("window.__dispatchContentMessage({type:'REFRESH_ANNOTATIONS', conversationId:'conv_overlay_fixture'})")
            page.wait_for_function("!CSS.highlights.has('thought-capture-overlap-2') && !CSS.highlights.has('thought-capture-overlap-3plus')", timeout=3000)
            checks.append({"check": "annotation refresh removes stale overlap-state highlights after a mark is retracted"})

            print(json.dumps({"passed": len(checks), "checks": checks}, ensure_ascii=False, indent=2))
        finally:
            browser.close()
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
