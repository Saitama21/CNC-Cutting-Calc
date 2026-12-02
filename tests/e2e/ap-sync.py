"""Run against the packaged Pages build; --baseline can point to the actual previous artifact."""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from pages import serve, MOUNT

args = argparse.ArgumentParser()
args.add_argument("artifact", type=Path)
args.add_argument("--baseline", type=Path)
args.add_argument("--screens", type=Path)
args.add_argument("--engine", choices=["chromium", "webkit"], default="chromium")
cfg = args.parse_args()
viewport = {"width": 393, "height": 852}
report = {}


def start(browser, url):
    ctx = browser.new_context(viewport=viewport, is_mobile=True, has_touch=True, accept_downloads=True)
    ctx.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.__copiedAp=s}})")
    page = ctx.new_page()
    page.goto(url)
    page.wait_for_function("() => !!navigator.serviceWorker.controller")
    return page


def exact(page, label, value):
    page.get_by_role('button', name=f'Точный ввод: {label}', exact=True).click()
    page.locator('#dialog input').fill(value)
    page.get_by_role('button', name='Применить', exact=True).click()
    expect(page.locator('#dialog')).not_to_be_visible()


def mode(page, speed, final, error=None):
    page.locator('#toggle-mode').click()
    page.locator('[name=spindle]').select_option(speed)
    if speed == 'G96':
        page.locator('[name=limit]').fill('3000')
    field = page.locator('[name=endDiameter]')
    field.fill(final)
    page.get_by_role('button', name='Применить', exact=True).click()
    if error:
        expect(field).to_have_attribute('aria-invalid', 'true')
        expect(field.locator('..').get_by_role('alert')).to_contain_text(error)
        expect(field).to_be_focused()
        page.locator('#close-dialog').click()
    expect(page.locator('#dialog')).not_to_be_visible()


def save(page, name):
    page.locator('#saved').click()
    page.get_by_role('button', name='Сохранить текущий расчёт').click()
    page.locator('[name=title]').fill(name)
    page.get_by_role('button', name='Сохранить', exact=True).click()
    expect(page.locator('#dialog')).to_contain_text(name)
    page.locator('#close-dialog').click()


def reopen(page, name):
    page.locator('#saved').click()
    page.locator('.saved-entry').filter(has_text=name).get_by_role('button', name='Открыть', exact=True).click()
    expect(page.locator('#dialog')).not_to_be_visible()


def check_value(page, ap, removal, locked):
    button = page.get_by_role('button', name='Точный ввод: Ap', exact=True)
    slider = page.get_by_role('slider', name='Ap', exact=True)
    expect(button).to_have_text(ap + ' мм')
    expect(page.locator('.result-value').nth(2)).to_have_text(removal)
    if locked:
        expect(button).to_be_disabled()
        expect(slider).to_be_disabled()
        expect(page.get_by_text('По конечному диаметру', exact=True)).to_be_visible()
    else:
        expect(button).to_be_enabled()
        expect(slider).to_be_enabled()
        expect(page.get_by_text('По конечному диаметру', exact=True)).not_to_be_visible()
    return button, slider


def exported(page):
    page.locator('#settings').click()
    with page.expect_download() as pending:
        page.get_by_role('button', name='Экспорт JSON', exact=True).click()
    data = Path(pending.value.path()).read_bytes()
    page.locator('#close-dialog').click()
    return data


def geometry(page, locked):
    button, slider = check_value(page, '1.25' if locked else '0.30', '2.50' if locked else '0.60', locked)
    dock = page.locator('#copy').bounding_box()
    things = {"AP":button, "slider":slider, "copy":page.locator('#copy'), "G97/G96":page.locator('#toggle-mode')}
    if locked:
        things["label"] = page.get_by_text('По конечному диаметру', exact=True)
    boxes = {name:node.bounding_box() for name,node in things.items()}
    for name, box in boxes.items():
        assert box and box["x"] >= 0 and box["y"] >= 0 and box["x"]+box["width"] <= 393.01 and box["y"]+box["height"] <= 852.01,(name,box)
    if locked:
        label, ap = boxes["label"], boxes["AP"]
        assert label["x"] + label["width"] <= ap["x"]+.01, boxes
        assert page.locator('.ap-source').evaluate('(e) => e.scrollWidth <= e.clientWidth'), boxes
    assert boxes["slider"]["y"] + boxes["slider"]["height"] < dock["y"], boxes
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    return boxes


with sync_playwright() as playwright:
    options = {'executable_path': os.getenv('CHROMIUM_PATH')} if cfg.engine == "chromium" and os.getenv('CHROMIUM_PATH') else {}
    if cfg.engine == "webkit" and os.getenv("WEBKIT_PATH"):
        options = {"executable_path":os.environ["WEBKIT_PATH"]}
    browser = getattr(playwright, cfg.engine).launch(**options)
    old_backup = None
    if cfg.baseline:
        with serve(cfg.baseline, MOUNT) as url:
            old = start(browser, url)
            exact(old,'Диаметр D','42,5')
            mode(old,'G97','40')
            old_version = json.loads((cfg.baseline/'build-info.json').read_text())['version']
            expect(old.get_by_role('button', name='Точный ввод: Ap')).to_have_text('0.30 мм' if old_version=='0.2.0-preview.3' else '1.25 мм')
            expect(old.locator('.result-value').nth(2)).to_have_text('2.50')
            save(old,'До исправления')
            old_backup = exported(old)
            old.context.close()
        report["baseline"] = "saved and exported actual older record, diameter removal 2.50"

    with serve(cfg.artifact, MOUNT) as url:
        page = start(browser, url)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        exact(page,'Диаметр D','42,5')
        mode(page,'G97','40')
        check_value(page,'1.25','2.50',True)
        mode(page,'G96','40')
        check_value(page,'1.25','2.50',True)
        mode(page,'G97','40')
        mode(page,'G96','43','меньше начального')
        assert page.locator('#toggle-mode').get_attribute('aria-pressed') == 'false'
        check_value(page,'1.25','2.50',True)
        mode(page,'G97','abc','неотрицательное число')
        check_value(page,'1.25','2.50',True)
        page.locator('#copy').click()
        page.wait_for_function("() => window.__copiedAp?.includes('Ap: 1.25 мм')")
        report["1"] = "1.25 / 2.50 in G97 and G96; invalid input rejected; copy uses 1.25"
        save(page,'Контроль Ap')
        layout = {"derived":geometry(page,True)}
        if cfg.screens:
            cfg.screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=cfg.screens/'ap-derived-393x852.png', animations="disabled")
        mode(page,'G97','')
        check_value(page,'0.30','0.60',False)
        layout["manual"] = geometry(page,False)
        if cfg.screens:
            page.screenshot(path=cfg.screens/'ap-manual-393x852.png', animations="disabled")
        exact(page,'Ap','0,35')
        check_value(page,'0.35','0.70',False)
        page.reload()
        expect(page.get_by_role('button',name='Точный ввод: Ap')).to_have_text('0.35 мм')
        reopen(page,'Контроль Ap')
        check_value(page,'1.25','2.50',True)
        mode(page,'G97','')
        check_value(page,'0.30','0.60',False)
        page.locator('#copy').click()
        page.wait_for_function("() => window.__copiedAp?.includes('Ap: 0.30 мм')")
        report["2"] = "clear restores 0.30 / 0.60 and both controls; verified manual edit and copy"
        report["3"] = "saved record restored after reload; clearing restored its own 0.30, not the newer 0.35"
        if old_backup:
            page.locator('#settings').click()
            page.locator('[name=backup]').set_input_files(dict(name='old.json',mimeType='application/json',buffer=old_backup))
            expect(page.locator('#dialog')).to_contain_text('Резервная копия импортирована')
            page.locator('#close-dialog').click()
            reopen(page,'До исправления')
            check_value(page,'1.25','2.50',True)
            mode(page,'G97','')
            check_value(page,'0.30','0.60',False)
            report["3"] += "; actual legacy export/import also passed"
        page.locator('#operation').select_option('boring')
        exact(page,'Диаметр D','20')
        mode(page,'G97','23')
        check_value(page,'1.50','3.00',True)
        mode(page,'G97','19','больше начального')
        check_value(page,'1.50','3.00',True)
        report["4"] = "boring 20 to 23 gives 1.50 / 3.00; wrong direction rejected"
        page.locator('#operation').select_option('facing')
        page.get_by_role('button',name='Точный ввод: Конечный D').click()
        page.locator('#dialog input').fill('21')
        page.get_by_role('button',name='Применить',exact=True).click()
        expect(page.get_by_role('alert')).to_have_text('Конечный диаметр должен быть меньше начального.')
        page.locator('#dialog input').fill('0')
        page.get_by_role('button',name='Применить',exact=True).click()
        expect(page.get_by_role('button',name='Точный ввод: Конечный D')).to_have_text('0 мм')
        report["5"] = layout
        assert not errors, errors
        print(json.dumps(report, ensure_ascii=False, indent=2))
        page.context.close()
    browser.close()
