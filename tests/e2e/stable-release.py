"""Mobile release gate, using a persistent browser profile and actual Pages artifacts."""
import argparse
from base64 import b64encode
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from pages import MOUNT, READ, SEED, ONE_PX

parser = argparse.ArgumentParser()
for key in ["before", "after", "report", "fixture"]:
    parser.add_argument(key, type=Path)
parser.add_argument("--engine", choices=["webkit", "chromium"], default="webkit")
cfg = parser.parse_args()
cfg.report.mkdir(parents=True, exist_ok=True)
screens = cfg.report
report = {}
options = {"viewport": {"width": 393, "height": 852}, "is_mobile": True, "has_touch": True}
exe = os.getenv(cfg.engine.upper()+"_PATH")
launch = {"executable_path": exe} if exe else {}
fixture = b64encode(cfg.fixture.read_bytes()).decode("ascii")
condition = "() => !!navigator.serviceWorker.controller"
read_version = """() => {const channel=new MessageChannel();return new Promise(resolve=>{
  const timer=setTimeout(()=>{channel.port1.close();resolve(null)},800);
  channel.port1.onmessage=({data})=>{clearTimeout(timer);channel.port1.close();resolve(data);};
  navigator.serviceWorker.controller?.postMessage('cnc-build-version',[channel.port2]);});}"""
version = lambda path: (path/"offline-assets.js").read_text().split('"')[1]


@contextmanager
def server():
    state = {"path": cfg.before, "offline": False, "mixed": False, "network": []}

    class Handler(SimpleHTTPRequestHandler):
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".gz": "application/octet-stream"}

        def do_GET(self):
            path = urlsplit(self.path).path
            state["network"].append(path)
            if state["offline"]:
                self.send_error(503, "Test origin disconnected")
                return
            if path == '/outside-release-scope' and not state["offline"]:
                self.send_response(200)
                self.send_header('Content-Type','text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(b'<!doctype html><title>Outside CNC worker scope</title>')
                return
            if not path.startswith(MOUNT):
                self.send_error(404)
                return
            self.path = "/" + path[len(MOUNT):]
            self.directory = str(cfg.before if state["mixed"] and self.path=="/src/styles/main.css" else state["path"])
            super().do_GET()

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def log_message(self, *_):
            pass

    s = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    w = Thread(target=s.serve_forever, daemon=True)
    w.start()
    try:
        yield state, f"http://127.0.0.1:{s.server_port}{MOUNT}"
    finally:
        s.shutdown()
        s.server_close()
        w.join()


def overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.viewport_size
    assert page.locator("#dialog-body").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")


def selectors(page, width):
    for kind in ["material", "operation"]:
        count = page.locator(f"#{kind} option").count()
        # Native select exposes the complete option text separately from the elided caption.
        for idx in range(count):
            el = page.locator(f"#{kind} option").nth(idx)
            name = el.text_content()
            page.locator(f"#{kind}").select_option(index=idx)
            cap = page.locator(f"#{kind}-caption")
            expect(cap).to_have_text(name if not (kind=="operation" and idx==0) else "Наружное точение")
            values = cap.evaluate("""(el)=>{
              const box=el.getBoundingClientRect(),p=el.parentElement,parent=p.getBoundingClientRect();
              const arrow=getComputedStyle(p,'::after'),style=getComputedStyle(el);
              const range=document.createRange();range.selectNodeContents(el);
              return [box.right, parent.right-parseFloat(arrow.right)-parseFloat(arrow.width)-4,
                style.whiteSpace,style.textOverflow,range.getClientRects().length,el.clientHeight];
            }""")
            assert values[0] <= values[1]+1 and values[2:5]==["nowrap","ellipsis",1],(width,kind,name,values)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),(width,kind,name)
    return count


def screen_pair(browser, url, width, kind):
    context = browser.new_context(**{**options,"viewport":{"width":width,"height":852}})
    page = context.new_page()
    page.goto(url)
    expect(page.locator("#tool")).to_be_visible()
    if kind == "after":
        for x in [320,375,393,430]:
            page.set_viewport_size({"width":x,"height":852})
            selectors(page,x)
        report["selector_cases"] = 4*(page.locator('#material option').count()+page.locator('#operation option').count())
        page.select_option("#operation", "turn-rough")
        page.locator("#tool").click()
        page.get_by_role("button",name="TNMG160404-GF · PT8020A",exact=True).click()
        page.set_viewport_size({"width":width,"height":852})
    page.select_option("#material",label="Полиамид")
    if kind == "before":
        page.select_option("#operation","turn-finish")
        page.select_option("#operation","turn-rough")
    expect(page.locator("#material-caption")).to_have_text("Полиамид")
    page.screenshot(path=screens/f"{kind}-home.png", animations="disabled")
    page.locator("#settings").click()
    expect(page.get_by_role('heading',name="Настройки")).to_be_visible()
    if kind == "after":
        expect(page.get_by_role('region',name="Резервная копия")).to_be_attached()
        sections = page.locator(".settings-panel > section")
        assert sections.count()==4
        b1=page.get_by_role("button",name="Добавить профиль").bounding_box()
        b2=page.get_by_role("button",name="Задать ограничения профиля").bounding_box()
        assert b2['y']-b1['y']-b1['height']>=9
    page.screenshot(path=screens/f"{kind}-settings.png", animations="disabled")
    if kind == "after":
        page.get_by_text("Импорт JSON (добавить новые записи)",exact=True).scroll_into_view_if_needed()
        overflow(page)
        page.screenshot(path=screens/"after-settings-scroll.png",animations="disabled")
        page.get_by_role('button',name="Добавить профиль").click()
        expect(page.get_by_role('heading',name="Новый профиль")).to_be_visible()
        page.locator('input[name=label]').fill("Тест короткого экрана")
        for w in [320,375,393,430]:
            page.set_viewport_size({"width":w,"height":425})
            page.locator('input[name=controller]').fill("Клавиатура: имитация уменьшения viewport")
            label=page.locator('input[name=controller]')
            label.scroll_into_view_if_needed()
            assert label.bounding_box()['y']+label.bounding_box()['height']<=425
            page.get_by_role('button',name="Сохранить",exact=True).scroll_into_view_if_needed()
            assert page.get_by_role('button',name="Сохранить",exact=True).bounding_box()['y']<425
            overflow(page)
        page.locator("#close-dialog").click()
        page.set_viewport_size({"width":width,"height":852})
        page.locator("#tool").click()
        expect(page.get_by_role("searchbox",name="Маркировка, производитель или сплав")).to_be_visible()
        overflow(page)
        page.locator("#close-dialog").click()
        page.get_by_role('button',name='Точный ввод: Диаметр D',exact=True).click()
        page.locator('#dialog input').fill('42,5')
        page.get_by_role('button',name='Применить',exact=True).click()
        expect(page.get_by_role('button',name='Точный ввод: Диаметр D',exact=True)).to_have_text('42.5 мм')
        report["dialogs"]="settings + tool picker + exact entry; layout and scroll at 425 px available height; keyboard simulated only"
    context.close()


with sync_playwright() as p, server() as (site, url), TemporaryDirectory() as profile:
    engine=getattr(p,cfg.engine)
    browser=engine.launch(**launch)
    screen_pair(browser,url,393,"before")
    site["path"]=cfg.after
    screen_pair(browser,url,393,"after")
    browser.close()

    site["path"]=cfg.before
    ctx=engine.launch_persistent_context(profile,**launch,**options)
    page=ctx.pages[0] if ctx.pages else ctx.new_page()
    page.goto(url)
    page.wait_for_function(condition)
    assert page.evaluate(read_version)==version(cfg.before)
    page.evaluate(SEED,ONE_PX)
    seeded=page.evaluate(READ)
    for key in ["tools","photos","modes","profiles","history","settings"]:
        assert seeded[key], key
    site["path"]=cfg.after
    site["mixed"]=True
    page.evaluate("""async ()=>{const r=await navigator.serviceWorker.getRegistration();await r.update().catch(()=>{});}""")
    page.wait_for_function("""async()=>{const r=await navigator.serviceWorker.getRegistration();return !r.installing;}""")
    assert not page.evaluate("""async()=>!!(await navigator.serviceWorker.getRegistration()).waiting""")
    assert page.evaluate(read_version)==version(cfg.before)
    report["mixed_build"]="old worker retained when candidate CSS was served from the previous release"
    site["mixed"]=False
    page.evaluate("""async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();}""")
    page.wait_for_function("""async()=>!!(await navigator.serviceWorker.getRegistration()).waiting""")
    assert page.evaluate(read_version)==version(cfg.before), "new worker must wait while prior client is open"
    observer=ctx.new_page()
    observer.goto(urlsplit(url)._replace(path='/outside-release-scope').geturl())
    page.close()
    observer.wait_for_function("""async url=>{const r=await navigator.serviceWorker.getRegistration(url);
      return r?.active?.state==='activated'&&!r.waiting&&!r.installing;}""",arg=url)
    ctx.close()
    ctx=engine.launch_persistent_context(profile,**launch,**options)
    page=ctx.pages[0] if ctx.pages else ctx.new_page()
    page.goto(url)
    page.wait_for_function(condition)
    assert page.evaluate(read_version)==version(cfg.after), (page.evaluate(read_version),version(cfg.after))
    actual=page.evaluate(READ)
    for store in ["tools","photos","modes","profiles","history","settings"]:
        by_id={x['id']:x for x in actual[store]}
        for x in seeded[store]:
            match=by_id.get(x['id'])
            if (store,x['id'])==('settings','last'):
                old=x['value']; new=match['value']
                assert all(new[k]==val for k,val in old.items() if k!='profile')
                assert all(new['profile'][k]==val for k,val in old['profile'].items())
            else:
                assert match==x,(store,x['id'])
    page.wait_for_function("""async()=> (await caches.keys()).filter(k=>k.startsWith('cnc-cutting-calc:'+location.pathname+':')).length===1""")
    report["persistent_upgrade"]="repeatable full browser-profile restart; 6 IndexedDB stores and all seeded IDs/photos retained"
    # Simulate a real incomplete installation with a corrupt 200 entry and one valid cached file.
    valid = page.evaluate("""async()=>{const {OCR_ASSETS,OCR_CACHE}=await import('./src/ocr/index.js');
      const c=await caches.open(OCR_CACHE),r=await fetch(OCR_ASSETS[0]);
      await c.put(OCR_ASSETS[0],r);await c.put(OCR_ASSETS[1],new Response('wrong response'));
      return OCR_ASSETS[0];}""")
    page.locator('#settings').click()
    section=page.get_by_role('region',name='Автономный режим')
    expect(section).to_contain_text('пакет не загружен полностью (1 из 6)')
    seen=[]
    page.on('request',lambda r:seen.append(r.url))
    section.get_by_role('button',name='Подготовить OCR офлайн').click()
    expect(section).to_contain_text('OCR: готово без сети.',timeout=100000)
    assert valid not in seen, seen
    assert len([u for u in set(seen) if "/vendor/ocr/" in u])==5, seen
    report["partial_ocr"]="1/6 with corrupt cache detected; downloaded exactly 5 and checked all six SHA-256s"
    ctx.close()
    site["offline"]=True
    ctx=engine.launch_persistent_context(profile,**launch,**options)
    page=ctx.pages[0] if ctx.pages else ctx.new_page()
    page.goto(url)
    page.wait_for_function(condition)
    assert page.evaluate(read_version)==version(cfg.after), (page.evaluate(read_version),version(cfg.after))
    assert page.evaluate("async()=>{try{return (await fetch('./uncached-network-probe')).status===503}catch{return true}}")
    page.get_by_role('button',name='Точный ввод: Диаметр D',exact=True).click()
    page.locator('#dialog input').fill('80')
    page.get_by_role('button',name='Применить',exact=True).click()
    expect(page.locator('.result-value').first).to_have_text('298')  # 75 m/min / Ø80
    page.locator('#saved').click()
    expect(page.get_by_text('Режим QA',exact=True)).to_be_visible()
    page.get_by_text('Режим QA',exact=True).locator('..').get_by_role('button',name='Открыть',exact=True).click()
    expect(page.get_by_role('button',name='Точный ввод: Диаметр D',exact=True)).to_have_text('40 мм')
    page.locator('#settings').click()
    section=page.get_by_role('region',name='Автономный режим')
    expect(section).to_contain_text('OCR: готово без сети.')
    page.locator('#close-dialog').click()
    report["cold_offline"]="browser fully closed and restarted; network probe 503, recalculation, saved mode, and readiness verified"
    ocr=page.evaluate("""async (bytes)=>{
      const ocr=await import('./src/ocr/index.js');
      const blob=new Blob([Uint8Array.from(atob(bytes),v=>v.charCodeAt(0))],{type:'image/png'});
      const r=await ocr.recognizeLabel(blob);
      return {marking:r.marking,grade:r.grade,ap:r.values.ap,confirm:r.requiresConfirmation};
    }""",fixture)
    assert ocr["marking"]=="TNMG160404-GF" and ocr["ap"]==[.15,1.5] and ocr["confirm"],ocr
    report["actual_offline_recognition"]=ocr
    ctx.close()
    (screens/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
