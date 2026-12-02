"""Verify observable readiness, not navigator.onLine hints."""
import os
from playwright.sync_api import sync_playwright, expect
url=os.environ.get('CNC_TEST_URL','http://127.0.0.1:4173/')
with sync_playwright() as p:
    cmd=os.environ.get('CHROMIUM_PATH')
    b=p.chromium.launch(**({'executable_path':cmd} if cmd else {}))
    ctx=b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True)
    page=ctx.new_page();page.goto(url);page.wait_for_function('() => Boolean(navigator.serviceWorker.controller)')
    page.locator('#settings').click()
    section=page.get_by_role('region',name='Автономный режим')
    expect(section).to_contain_text('Калькулятор: готово без сети. OCR: пакет не загружен полностью (0 из 6).')
    page.get_by_role('button',name='С коробочки').click()
    page.get_by_role('button',name='Подготовить OCR офлайн').click()
    expect(section).to_contain_text('Калькулятор: готово без сети. OCR: готово без сети.',timeout=45000)
    ctx.set_offline(True); page.reload()
    expect(page.locator('.result-value')).to_have_text(['746','0.10','0.60','74.6'])
    page.locator('#settings').click()
    expect(section).to_contain_text('Калькулятор: готово без сети. OCR: готово без сети.')
    page.evaluate("""async()=>{const name=(await caches.keys()).find(k=>k.startsWith('cnc-cutting-calc:/:')); const c=await caches.open(name); await c.delete(new URL('./public/icons/cnc-calc-v2-192.png',location.href));}""")
    section.get_by_role('button',name='Проверить офлайн-готовность').click()
    expect(section).to_contain_text('Калькулятор: не все файлы сохранены.')
    print('PASS: core/OCR readiness before and after optional load, offline reload, detects a missing core asset.')
    b.close()
