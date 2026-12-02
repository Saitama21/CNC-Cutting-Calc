"""Native browser behaviors omitted from the baseline suite. No physical-device claims."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base=os.environ.get('CNC_TEST_URL','http://localhost:4173/')
screens=Path(os.environ['CNC_SCREEN_DIR']) if os.environ.get('CNC_SCREEN_DIR') else None
with sync_playwright() as p:
    opts={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
    browser=p.chromium.launch(**opts)
    ctx=browser.new_context(viewport={'width':393,'height':852}, device_scale_factor=3, is_mobile=True, has_touch=True, locale='ru-RU', permissions=['clipboard-read','clipboard-write'],bypass_csp=True)
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base)
    expect(page.locator('.result-value')).to_have_text(['746','0.10','0.60','74.6'])
    page.wait_for_function("!!navigator.serviceWorker.controller")
    # Calculator is installable by manifest and worker contract (this does not click native install).
    session=ctx.new_cdp_session(page)
    manifest=session.send('Page.getAppManifest')
    assert not manifest['errors'],manifest['errors']
    assert 'CNC Cutting Calc' in manifest.get('data','')
    session.send('Emulation.setEmulatedMedia', {'features':[{'name':'display-mode','value':'standalone'}]})
    standalone=page.evaluate("matchMedia('(display-mode: standalone)').matches")
    print('CDP standalone media feature applied:',standalone)
    box=page.locator('.dock').bounding_box()
    assert abs(box['height']-68)<1 and abs(852-box['y']-box['height']-2)<1,box
    session.send('Emulation.setEmulatedMedia', {'features':[]})

    page.locator('#copy').click()
    text=page.evaluate('navigator.clipboard.readText()')
    assert '746 об/мин' in text and 'G54' in text and 'не NC-программа' in text,text

    page.locator('#settings').click()
    page.get_by_role('button',name='Добавить профиль').click()
    page.locator('#dialog input[name=label]').fill('Проверка ограничений')
    page.locator('#dialog input[name=mainRpm]').fill('600')
    page.locator('#dialog input[name=liveRpm]').fill('850')
    page.locator('#dialog input[name=liveTool]').check()
    page.get_by_role('button',name='Сохранить',exact=True).click()
    expect(page.locator('#dialog select[name=profile] option:checked')).to_have_text('Проверка ограничений')
    page.locator('#close-dialog').click()
    expect(page.locator('.result-value').first).to_have_text('600')
    page.locator('#operation').select_option('mill')
    expect(page.locator('.result-value').first).to_have_text('746')  # not capped by 600 main
    page.locator('#operation').select_option('turn-rough')
    expect(page.locator('#copy')).to_be_disabled()  # mm/min must not silently become mm/rev
    page.locator('#fields .field-value').nth(2).click()
    page.locator('#dialog input').fill('0,10')
    page.get_by_role('button',name='Применить').click()
    expect(page.locator('.result-value').first).to_have_text('600')
    page.locator('#toggle-mode').click()
    page.locator('#dialog select[name=spindle]').select_option('G96')
    page.locator('#dialog input[name=limit]').fill('900')
    page.get_by_role('button',name='Применить').click()
    page.locator('#copy').click()
    text=page.evaluate('navigator.clipboard.readText()')
    assert 'Учтённый предел: 600 об/мин' in text,text
    page.locator('#settings').click()
    page.get_by_role('button',name='С коробочки',exact=True).click()
    photo=Path(__file__).resolve().parents[2]/'public/assets/tnmg160404-gf-pt8020a-label.webp'
    # This screenshot/editor-only step deliberately does not call the OCR engine.
    page.locator('[name=gallery]').set_input_files(str(photo))
    canvas=page.locator('.ocr-photo-panel canvas');expect(canvas).to_be_visible()
    first=canvas.bounding_box()
    page.locator('[name=ocr-rotation]').select_option('90')
    page.wait_for_function("() => {const c=document.querySelector('.ocr-photo-panel canvas');return !!c && c.width>c.height;}")
    for x,y in [(0.12,0.12),(0.88,0.12),(0.88,0.85),(0.12,0.85)]:
        rect=canvas.bounding_box();canvas.click(position={'x':x*rect['width'],'y':y*rect['height']})
    expect(page.get_by_text('Заданы четыре угла.',exact=False)).to_be_visible()
    if screens:
        screens.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=screens/'ocr-editor.png')
    page.get_by_role('button',name='Сбросить углы').click()
    expect(page.locator('.ocr-photo-panel [role=status]')).to_contain_text('0/4')
    assert not errors,errors
    print('PASS: manifest, Dock, ShopTurn clipboard, separate spindle caps, G96 cap, OCR photo rotation and four corners.')
    browser.close()
