"""Opt-in real photo test. Run local node server with the vendored OCR package installed.

Set CNC_OCR_ORIGINAL to a private local copy of the original TNMG package photo.
Do not commit the photo or print its full OCR text in CI.
"""
from pathlib import Path
from base64 import b64encode
import os
from playwright.sync_api import sync_playwright

source = Path(os.environ['CNC_OCR_ORIGINAL'])
url = os.environ.get('CNC_TEST_URL', 'http://localhost:4173/')
photo = b64encode(source.read_bytes()).decode('ascii')
with sync_playwright() as playwright:
    opts = {'executable_path': os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
    browser = playwright.chromium.launch(**opts)
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    page.wait_for_function('() => Boolean(navigator.serviceWorker.controller)')
    module = url.rstrip('/') + '/src/ocr/index.js'
    page.evaluate('async (mod) => (await import(mod)).prepareOfflineOCR()', module)
    context.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    draft = page.evaluate("""async ({mod, data}) => {
      const file = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type:'image/jpeg'});
      return (await import(mod)).recognizeLabel(file);
    }""", {'mod': module, 'data': photo})
    assert draft['requiresConfirmation']
    assert draft['marking'] == 'TNMG160404-GF', draft['marking']
    assert draft['chipbreaker'] == 'GF', draft['chipbreaker']
    assert draft['values'].get('ap') == [0.15, 1.5], draft['values']
    assert not draft['manufacturer'], 'Manufacturer is not stated on the photo.'
    assert not draft['grade'] or draft['grade'] == 'PT8020A', draft['grade']
    assert all(c['min'] == 30 and c['max'] == 50 for c in draft['candidates'] if c['field'] == 'vc' and 'S' in c['groups'])
    print('Offline original label (draft):', draft['marking'], draft['chipbreaker'], draft['values'], 'grade:', draft['grade'] or 'manual')
    prepared = page.evaluate("""async ({mod, data}) => {
      const ocr = await import(mod);
      const file = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type:'image/jpeg'});
      const original = await ocr.prepareLabelPreview(file);
      const right = await ocr.prepareLabelPreview(file,{rotation:90});
      const reset = await ocr.prepareLabelPreview(file,{rotation:0});
      const corners = [[194,157],[384,158],[389,655],[210,658]].map(([x,y])=>({x:x/576,y:y/768}));
      const selected = await ocr.recognizeLabel(file,{quad:corners});
      return {size:[original.width,original.height], rotated:[right.width,right.height],
        reset:[reset.width,reset.height], selected};
    }""", {'mod':module,'data':photo})
    assert prepared['rotated'] == prepared['size'][::-1]
    assert prepared['reset'] == prepared['size']
    selected = prepared['selected']
    assert selected['requiresConfirmation']
    assert not selected['manufacturer']
    assert not selected['marking'] or selected['marking']=='TNMG160404-GF'
    assert not selected['grade'] or selected['grade']=='PT8020A'
    print('Offline original label with 4 manually selected corners (draft):',
        selected['marking'] or 'manual', selected['grade'] or 'manual',
        [(c['field'], c['min'], c['max'], c['groups']) for c in selected['candidates']])
    browser.close()
