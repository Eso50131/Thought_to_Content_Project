from pathlib import Path
import json, os, re

ROOT = Path(__file__).resolve().parents[1]
CONTENT = (ROOT / 'content.js').read_text(encoding='utf-8')

NEW_MARKUP = '''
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

LEGACY_MARKUP = '''
<main style="height:600px;overflow:auto">
  <article data-testid="conversation-turn-1">
    <div data-message-author-role="user" data-message-id="legacy-user-1"><div class="whitespace-pre-wrap">旧版 DOM 用户消息也应继续支持。</div></div>
  </article>
  <article data-testid="conversation-turn-2">
    <div data-message-author-role="assistant" data-message-id="legacy-assistant-1"><div class="markdown prose">旧版 DOM 助手消息也应继续支持。</div></div>
  </article>
</main>'''

# about:blank is used because this hosted test environment blocks all network
# navigations in Chromium. Only the page detector and crypto digest are shimmed;
# the production DOM discovery, selection, toolbar and message payload code run unchanged.
DETECTOR = '''  function detectPage() {
    return { platform: PLATFORM, providerConversationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      url: "https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", ready: true };
  }'''
CONTENT_FOR_TEST = re.sub(r'  function detectPage\(\) \{.*?\n  \}', DETECTOR, CONTENT, count=1, flags=re.S)
assert CONTENT_FOR_TEST != CONTENT, 'Test-only detector shim was not applied'


def build_page(markup, target):
    template = '''<!doctype html><html><head><meta charset="utf-8"><title>Thought Capture DOM Fixture</title>
    <style>body{font:16px sans-serif} main{width:900px;margin:20px auto} [data-user-message-bubble],.markdown{display:block;min-height:80px;padding:20px;margin:16px;border:1px solid #ddd}</style></head><body>
    __MARKUP__
    <script>
      const listeners=[]; window.__saved=[];
      window.chrome={runtime:{id:'fixtureextensionid',onMessage:{addListener(fn){listeners.push(fn)}},sendMessage:async message=>{
        if(message.type==='REGISTER_CONTEXT') return {ok:true,conversation:{conversationId:'conv_fixture_001',captureKey:'cap_fixture_001',platform:'chatgpt',providerConversationId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',title:'Fixture chat',url:'https://chatgpt.com/c/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'}};
        if(message.type==='SAVE_ANNOTATION'){window.__saved.push(message.input);return {ok:true};}
        return {ok:true};
      }}};
      Object.defineProperty(window,'crypto',{configurable:true,value:{subtle:{digest:async()=>new Uint8Array(32).fill(7).buffer}}});
      window.__dispatchContentMessage=(message)=>new Promise(resolve=>{const fn=listeners[0];if(!fn){resolve({error:'content listener not registered'});return;}fn(message,{},resolve);});
    </script>
    <pre id="test-result">pending</pre></body></html>'''
    return template.replace('__MARKUP__', markup).replace('__TARGET__', target)


def run_case(browser, mode, markup, selector, expected_text, expected_units=None):
    page = browser.new_page(viewport={"width":1280,"height":800})
    page.goto('about:blank')
    page.set_content(build_page(markup, selector))
    page.add_script_tag(content=CONTENT_FOR_TEST)
    page.wait_for_timeout(100)
    page.evaluate('''async (selector) => {
      const page = await window.__dispatchContentMessage({type:'GET_PAGE_CONTEXT'});
      const target = document.querySelector(selector);
      const range = document.createRange(); range.selectNodeContents(target);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
      await new Promise(resolve=>setTimeout(resolve,100));
      const host = document.getElementById('thought-capture-shadow-host');
      const bar = host?.shadowRoot?.querySelector('.bar');
      const agree = [...(bar?.querySelectorAll('button')||[])].find(button=>button.textContent==='赞同');
      if (agree) agree.click();
      await new Promise(resolve=>setTimeout(resolve,100));
      document.getElementById('test-result').textContent = JSON.stringify({page,toolbarShown:!!bar,savedCount:window.__saved.length,savedText:window.__saved[0]?.selectedText||null});
    }''', selector)
    result = json.loads(page.locator('#test-result').inner_text())
    assert result['page']['detected']['ready'] is True, result
    assert result['page']['diagnostics']['detectedMessageNodes'] == 2, result
    if expected_units is not None:
        assert result['page']['diagnostics']['contentSearchUnits'] == expected_units, result
    assert result['toolbarShown'] is True, result
    assert result['savedCount'] == 1, result
    assert expected_text in result['savedText'], result
    page.close()
    return {'mode':mode,'detected_nodes':result['page']['diagnostics']['detectedMessageNodes'],'toolbar':result['toolbarShown'],'annotation_saved':result['savedCount']}


def main():
    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        print(json.dumps({'skipped': True, 'reason': f'Playwright unavailable: {exc}'}))
        return 0
    executable = os.environ.get('CHROMIUM_BIN') or '/usr/bin/chromium'
    checks=[]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=executable, args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--disable-gpu'])
        try:
            checks.append(run_case(browser,'current-shell-search-unit',NEW_MARKUP,'[data-user-message-bubble] .whitespace-pre-wrap','这是用户提出的一个需要标记的问题',2))
            checks.append(run_case(browser,'legacy',LEGACY_MARKUP,'[data-message-author-role="user"]','旧版 DOM 用户消息'))
        finally:
            browser.close()
    print(json.dumps({'passed':len(checks),'checks':checks},ensure_ascii=False))
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
