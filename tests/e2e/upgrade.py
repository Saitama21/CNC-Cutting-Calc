"""Serve packaged baseline and candidate at the same URL, keep the browser storage."""
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

base=Path(sys.argv[1]).resolve()
new=Path(sys.argv[2] if len(sys.argv)>2 else '.').resolve()
port=os.environ.get('CNC_UPGRADE_PORT','4888')
url=f'http://127.0.0.1:{port}/'
def serve(path):
    proc=subprocess.Popen(['node','server.js'],cwd=path,env={**os.environ,'PORT':port})
    for _ in range(50):
        try:
            with urllib.request.urlopen(url+'health',timeout=1) as r:
                return proc,json.load(r)['version']
        except OSError:
            time.sleep(.1)
    proc.terminate()
    raise RuntimeError('Server did not start')
def close(server):
    server.terminate()
    server.wait(timeout=10)
with sync_playwright() as p:
    opts={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
    browser=p.chromium.launch(**opts)
    ctx=browser.new_context(viewport={'width':393,'height':852},is_mobile=True,bypass_csp=True)
    page=ctx.new_page()
    server,prior=serve(base)
    try:
        assert prior==os.environ.get('CNC_UPGRADE_FROM','0.1.2'),prior
        page.goto(url)
        page.wait_for_function("!!navigator.serviceWorker.controller")
        expect(page.locator(".result-value").first).to_have_text("746")
        old_cache=page.evaluate("""async()=>{const {openStorage}=await import('./src/storage/index.js');const db=await openStorage();const d={id:'old-tool',label:'Старый инструмент',type:'turning'};await db.put('tools',d);await db.put('modes',{id:'old-mode',name:'Старый режим',input:{diameter:32}});await db.put('history',{id:'old-hist',label:'Старый журнал',input:{diameter:32}});return (await caches.keys()).find(k=>k.startsWith('cnc-cutting-calc:/'))}""")
    finally: close(server)
    server,version=serve(new)
    try:
        assert version.startswith(os.environ.get("CNC_UPGRADE_TARGET","0.2.")) and version!=prior,version
        # A normal open or reload performs the byte-for-byte SW update check.
        page.reload()
        page.evaluate("""async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()}""")
        page.wait_for_function("""async()=>{const r=await navigator.serviceWorker.getRegistration();return r && (r.waiting || !r.installing)}""")
        page.close()
        page=ctx.new_page()
        page.goto(url)
        page.wait_for_function("""async(old)=>{const controller=navigator.serviceWorker.controller;if(!controller)return false;
          const {port1,port2}=new MessageChannel();return new Promise(resolve=>{let timer=setTimeout(()=>{port1.close();resolve(false)},350);
          port1.onmessage=e=>{clearTimeout(timer);port1.close();resolve(typeof e.data==='string' && e.data.length>0 && !old.endsWith(':'+e.data))};
          controller.postMessage('cnc-build-version',[port2]);});}""",arg=old_cache)
        page.goto(url+'?updated=1')
        expect(page.locator('button#tool')).to_be_visible()
        page.locator('#tool').click()
        page.get_by_role('button',name='Мой инструмент',exact=True).click()
        expect(page.get_by_text('Старый инструмент',exact=True)).to_be_visible()
        ctx.set_offline(True);page.reload()
        expect(page.locator('button#tool')).to_be_visible()
        page.locator('#saved').click()
        expect(page.get_by_text('Старый режим',exact=True)).to_be_visible()
        page.get_by_role('button',name='История',exact=True).click()
        expect(page.get_by_text('Старый журнал',exact=True)).to_be_visible()
        assert len(page.evaluate("async()=> (await caches.keys()).filter(k=>k.startsWith('cnc-cutting-calc:/'))"))==1
        print('PASS:',prior,'→',version,'actual service-worker refresh, offline reload, historical calculations, saved modes and tools retained.')
    finally: close(server)
