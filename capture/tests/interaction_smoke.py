from pathlib import Path
import json, os, re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CONTENT = (ROOT / "content.js").read_text(encoding="utf-8")

MARKUP = '''
<main data-app-shell-main-surface>
  <div data-thread-find-target="conversation" data-scroll-root style="height:600px;overflow:auto">
    <div data-turn-key="11111111-1111-4111-8111-111111111111">
      <div data-content-search-turn-key="22222222-2222-4222-8222-222222222222">
        <div data-content-search-unit-key="22222222-2222-4222-8222-222222222222:0:user">
          <div data-user-message-bubble><div class="whitespace-pre-wrap">这是用户提出的一个需要标记的问题。</div></div>
        </div>
        <div data-content-search-unit-key="22222222-2222-4222-8222-222222222222:1:assistant">
          <div data-markdown-text-style="assistant-message"><p>这是助手给出的核心观点和解释。</p></div>
        </div>
      </div>
    </div>
  </div>
</main>'''

DETECTOR = '''  function detectPage() {
    return { platform: PLATFORM, providerConversationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      url: "https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", ready: true };
  }'''
CONTENT_FOR_TEST = re.sub(r'  function detectPage\(\) \{.*?\n  \}', DETECTOR, CONTENT, count=1, flags=re.S)
assert CONTENT_FOR_TEST != CONTENT

HTML = '''<!doctype html><html><head><meta charset="utf-8"><title>Thought Capture interaction fixture</title>
<style>
body{font:16px/1.6 sans-serif;margin:0} main{width:900px;margin:30px auto}
[data-user-message-bubble],.markdown{display:block;min-height:100px;padding:20px;margin:16px;border:1px solid #ddd}
</style></head><body>__MARKUP__
<script>
const listeners=[]; window.__saved=[]; window.__failNextSave=false;
window.chrome={runtime:{id:'fixtureextensionid',onMessage:{addListener(fn){listeners.push(fn)}},sendMessage:async message=>{
  if(message.type==='REGISTER_CONTEXT') return {ok:true,conversation:{conversationId:'conv_fixture_001',captureKey:'cap_fixture_001',platform:'chatgpt',providerConversationId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',title:'Fixture chat',url:'https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'}};
  if(message.type==='SAVE_ANNOTATION'){
    if(window.__failNextSave){window.__failNextSave=false;return {ok:false,error:'fixture forced save failure'};}
    window.__saved.push(message.input);return {ok:true,annotation:{annotation_id:'ann_'+window.__saved.length}};
  }
  return {ok:true};
}}};
Object.defineProperty(window,'crypto',{configurable:true,value:{subtle:{digest:async()=>new Uint8Array(32).fill(7).buffer}}});
window.__dispatchContentMessage=(message)=>new Promise(resolve=>{const fn=listeners[0];if(!fn){resolve({error:'content listener not registered'});return;}fn(message,{},resolve);});
</script></body></html>'''.replace("__MARKUP__", MARKUP)


def select_text(page):
    page.evaluate('''() => {
      const target=document.querySelector('[data-user-message-bubble] .whitespace-pre-wrap');
      const range=document.createRange(); range.selectNodeContents(target);
      const selection=window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1,isPrimary:true,button:0}));
      document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
    }''')
    page.wait_for_selector('#thought-capture-shadow-host .selection-action-bar', state='attached', timeout=3000)
    page.wait_for_timeout(450)


def clear_selection(page):
    page.evaluate("window.getSelection().removeAllRanges()")
    page.wait_for_timeout(190)
    assert page.locator('#thought-capture-shadow-host .selection-action-bar').count() == 0, "selection toolbar did not auto-dismiss after selection cleared"


def click_action(page, action, note_text=None):
    bar = page.locator('#thought-capture-shadow-host').locator('.selection-action-bar')
    button = bar.locator(f'button[data-annotation-type="{action}"]')
    button.click(timeout=3000)
    if note_text is not None:
        editor = bar.locator('textarea')
        editor.fill(note_text)
        bar.locator('button.primary').click(timeout=3000)
    page.wait_for_function("window.__saved.length > window.__savedBefore", timeout=3000)
    page.wait_for_selector('#thought-capture-shadow-host .selection-action-bar', state='detached', timeout=3000)


def main():
    executable = os.environ.get("CHROMIUM_BIN") or "/usr/bin/chromium"
    checks=[]
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(headless=True,executable_path=executable,args=["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--disable-gpu"])
        try:
            page=browser.new_page(viewport={"width":1280,"height":800})
            page.goto("about:blank")
            page.set_content(HTML)
            page.add_script_tag(content=CONTENT_FOR_TEST)
            page.wait_for_timeout(120)
            page.evaluate("window.__dispatchContentMessage({type:'GET_PAGE_CONTEXT'})")

            # The toolbar must not overlap the selected range, even when selection is near the top.
            select_text(page)
            geometry=page.evaluate('''() => {
              const target=document.querySelector('[data-user-message-bubble] .whitespace-pre-wrap');
              const range=document.createRange(); range.selectNodeContents(target);
              const selected=range.getBoundingClientRect();
              const bar=document.querySelector('#thought-capture-shadow-host').shadowRoot.querySelector('.selection-action-bar').getBoundingClientRect();
              return {selected:{top:selected.top,bottom:selected.bottom,left:selected.left,right:selected.right},bar:{top:bar.top,bottom:bar.bottom,left:bar.left,right:bar.right},overlap:bar.left<selected.right&&bar.right>selected.left&&bar.top<selected.bottom&&bar.bottom>selected.top};
            }''')
            assert not geometry["overlap"], f"toolbar overlaps selected text: {geometry}"
            checks.append({"check":"toolbar placement avoids selected text when placed below","geometry":geometry})
            clear_selection(page)
            page.locator("main").evaluate("el => el.style.marginTop='380px'")
            select_text(page)
            above_geometry=page.evaluate('''() => {
              const target=document.querySelector('[data-user-message-bubble] .whitespace-pre-wrap');
              const range=document.createRange(); range.selectNodeContents(target);
              const selected=range.getBoundingClientRect();
              const bar=document.querySelector('#thought-capture-shadow-host').shadowRoot.querySelector('.selection-action-bar').getBoundingClientRect();
              return {selected:{top:selected.top,bottom:selected.bottom},bar:{top:bar.top,bottom:bar.bottom},above:bar.bottom<=selected.top};
            }''')
            assert above_geometry["above"], f"toolbar should be placed above selection when space is available: {above_geometry}"
            checks.append({"check":"toolbar prefers a non-overlapping position above selection","geometry":above_geometry})

            # The toolbar header is a drag handle; moving it changes the panel position.
            handle=page.locator('#thought-capture-shadow-host').locator('.selection-action-bar .drag-handle')
            before=handle.bounding_box()
            page.mouse.move(before["x"]+20,before["y"]+10)
            page.mouse.down(); page.mouse.move(before["x"]+65,before["y"]+38,steps=5); page.mouse.up()
            page.wait_for_timeout(80)
            after=handle.bounding_box()
            assert abs(after["x"]-before["x"])>20 or abs(after["y"]-before["y"])>10, f"toolbar did not drag: before={before}, after={after}"
            checks.append({"check":"selection toolbar is draggable","before":before,"after":after})

            # A failed background response must be visible and retryable; success after 450ms
            # proves pointerup on the toolbar no longer destroys the button before click.
            page.evaluate("window.__failNextSave=true; window.__savedBefore=window.__saved.length")
            page.locator('#thought-capture-shadow-host').locator('.selection-action-bar button[data-annotation-type="must_keep"]').click()
            page.wait_for_function("document.querySelector('#thought-capture-shadow-host').shadowRoot.querySelector('.toast')?.textContent.includes('fixture forced save failure')",timeout=3000)
            retry_button=page.locator('#thought-capture-shadow-host').locator('.selection-action-bar button[data-annotation-type="must_keep"]')
            assert retry_button.is_enabled(), "failed save action was not re-enabled for retry"
            page.evaluate("window.__savedBefore=window.__saved.length")
            retry_button.click()
            page.wait_for_function("window.__saved.length === 1",timeout=3000)
            page.wait_for_selector('#thought-capture-shadow-host .selection-action-bar',state='detached',timeout=3000)
            checks.append({"check":"button click after delay saves and failed save can be retried","saved":1})

            actions=[("agree",None),("disagree",None),("exclude",None),("note","这是批注测试"),("follow_up","这是追问测试"),("tag","核心观点,待展开")]
            for action,note in actions:
                clear_selection(page)
                select_text(page)
                page.evaluate("window.__savedBefore=window.__saved.length")
                click_action(page,action,note)
                saved=page.evaluate("window.__saved[window.__saved.length-1]")
                assert saved["annotationType"]==action, f"wrong type for {action}: {saved}"
                assert saved["selectedText"], f"selected quote missing for {action}"
                if action in ("note","follow_up"):
                    assert saved["note"]==note, f"note text missing for {action}: {saved}"
                if action=="tag":
                    assert saved["tags"]==["核心观点","待展开"], f"tag parsing failed: {saved}"
                checks.append({"check":f"annotation action {action} saves","annotationType":saved["annotationType"]})

            # Clearing the page selection dismisses the toolbar automatically.
            clear_selection(page)
            select_text(page)
            clear_selection(page)
            checks.append({"check":"selectionchange automatically dismisses toolbar"})

            # Hovering a message still exposes the whole-message entry; its click must
            # open the action bar rather than being swallowed by the drag handler.
            clear_selection(page)
            bubble=page.locator('[data-user-message-bubble]')
            bubble_box=bubble.bounding_box()
            page.mouse.move(bubble_box["x"]+30,bubble_box["y"]+25)
            trigger=page.locator('#thought-capture-shadow-host').locator('.message-trigger')
            trigger.wait_for(state='visible',timeout=3000)
            trigger.click(timeout=3000)
            page.wait_for_selector('#thought-capture-shadow-host .selection-action-bar',state='attached',timeout=3000)
            page.locator('#thought-capture-shadow-host').locator('.selection-action-bar button[data-annotation-type="must_keep"]').click()
            page.wait_for_selector('#thought-capture-shadow-host .selection-action-bar',state='detached',timeout=3000)
            checks.append({"check":"whole-message hover trigger opens toolbar and saves"})

            # The diagnostic floating panel also has a draggable header.
            page.evaluate("window.__dispatchContentMessage({type:'TEST_FLOATING_UI'})")
            panel=page.locator('#thought-capture-shadow-host').locator('.diagnostic-panel')
            panel.wait_for(state='visible')
            panel_handle=panel.locator('.drag-handle')
            pb=panel.bounding_box(); hb=panel_handle.bounding_box()
            page.mouse.move(hb["x"]+10,hb["y"]+5); page.mouse.down(); page.mouse.move(hb["x"]+55,hb["y"]+30,steps=5); page.mouse.up()
            page.wait_for_timeout(80)
            pa=panel.bounding_box()
            assert abs(pa["x"]-pb["x"])>20 or abs(pa["y"]-pb["y"])>10, f"diagnostic panel did not drag: before={pb}, after={pa}"
            checks.append({"check":"default diagnostic floating panel is draggable","before":pb,"after":pa})

            print(json.dumps({"passed":len(checks),"checks":checks},ensure_ascii=False,indent=2))
        finally:
            browser.close()
    return 0

if __name__=="__main__":
    raise SystemExit(main())
