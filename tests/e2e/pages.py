"""Smoke-test a verified Pages artifact under its real subpath using two localhost origins.

Usage: python tests/e2e/pages.py /path/to/pages-artifact [--preview /path/to/old-preview]
Requires Python Playwright and Chromium (override with CHROMIUM_PATH if necessary).
"""
from argparse import ArgumentParser
from base64 import b64decode
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit
from re import compile as regex
import json
import os

from playwright.sync_api import Error, expect, sync_playwright

MOUNT = '/CNC-Cutting-Calc/'
ONE_PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNsQAAAAASUVORK5CYII='


@contextmanager
def serve(directory, prefix):
    class Handler(SimpleHTTPRequestHandler):
        extensions_map = {
            **SimpleHTTPRequestHandler.extensions_map,
            '.webmanifest': 'application/manifest+json',
            '.wasm': 'application/wasm',
            '.gz': 'application/octet-stream',
        }

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def send_head(self):
            path = urlsplit(self.path)
            if not path.path.startswith(prefix):
                self.send_error(404, 'Outside project path')
                return None
            self.path = '/' + path.path[len(prefix):] + ('?' + path.query if path.query else '')
            return super().send_head()

        def log_message(self, *_args):
            pass

    host = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    worker = Thread(target=host.serve_forever, daemon=True)
    worker.start()
    try:
        yield f'http://127.0.0.1:{host.server_port}{prefix}'
    finally:
        host.shutdown()
        worker.join()
        host.server_close()


SEED = """async pixel => {
  const {openStorage}=await import('./src/storage/index.js');
  const db=await openStorage();
  const profile=await db.put('profiles',{id:'qa-profile',label:'Тестовый профиль',mainRpm:3000});
  const photo={name:'qa-pixel.png',dataURL:'data:image/png;base64,'+pixel};
  const holder=await db.putWithPhotos('tools',{id:'qa-holder',label:'MTJNR QA',type:'holder',category:'external-holder',
    compatibility:'TNMG 160404',favorite:true,turretSlot:3},{toolPhotoId:photo});
  const insert=await db.putWithPhotos('tools',{id:'qa-insert',label:'TNMG QA',type:'turning',
    category:'insert',compatibility:holder.label,favorite:true},{packagingPhotoId:photo});
  const input={diameter:40,tool:insert.id,profile};
  await db.putWithPhotos('modes',{id:'qa-mode',name:'Режим QA',input,favorite:true},{photoId:photo});
  await db.put('history',{id:'qa-history',label:'История QA',input});
  await db.put('settings',{id:'last',value:input});
  await db.put('settings',{id:'tool-picker',value:{favorite:['tnmg160404-gf-pt8020a'],recent:[]}});
  db.close();
}"""
READ = """async () => {
  const {openStorage}=await import('./src/storage/index.js');
  const db=await openStorage(), data=JSON.parse(await db.exportJSON()).data;
  db.close();
  return data;
}"""



def check_installability(context, page, target):
    """Chromium diagnostics, not a native install or OS standalone check."""
    cdp = context.new_cdp_session(page)
    manifest = cdp.send('Page.getAppManifest')
    assert not manifest['errors'], manifest['errors']
    assert 'CNC Calc' in manifest.get('data', '') and 'standalone' in manifest.get('data', ''), manifest
    assert page.evaluate('isSecureContext'), 'Loopback origin should be treated as trustworthy'
    errors = None
    try:
        errors = cdp.send('Page.getInstallabilityErrors')['installabilityErrors']
        assert not errors, errors
        print('Chromium installability: no errors reported.')
    except Error as e:
        if "wasn't found" not in str(e) and 'Method not available' not in str(e):
            raise
        print('Chromium installability command unavailable; manifest/worker contract checked only.')
    cdp.send('Emulation.setEmulatedMedia', {'features':[{'name':'display-mode','value':'standalone'}]})
    if not page.evaluate("matchMedia('(display-mode: standalone)').matches"):
        print("Chromium headless did not emulate standalone; physical standalone was not checked.")
    expect(page.locator('.dock')).to_be_visible()
    cdp.send('Emulation.setEmulatedMedia', {'features':[]})
    cdp.detach()


def check_offline_ui(context, page, target, backup_data, temp):
    """Run real calculation and UI flows while independently confirming persisted IndexedDB."""
    network_rejected=page.evaluate("""async()=> {
      try {await fetch('./build-info.json?network-only=1',{cache:'no-store'});return false;}
      catch{return true;}
    }""")
    assert network_rejected, 'An uncached request succeeded during the offline check.'
    actual = page.evaluate("""async () => {
      const {calculate,operations,defaults}=await import('./src/calculators/index.js');
      const {materials,tools}=await import('./data/catalog.js');
      const {holderCatalog}=await import('./data/holders.js');
      const checked=operations.map(op=>{
        const result=calculate({...defaults,operation:op.id,feedMode:op.id==='mill'?'G94':'G95'});
        return {id:op.id,ok:result.ok,results:result.cards?.length};
      });
      return {checked,materials:materials.length,tools:tools.length,holders:holderCatalog.length};
    }""")
    assert len(actual['checked'])==16 and all(x['ok'] and x['results']==4 for x in actual['checked']), actual
    assert actual['materials'] >= 25 and actual['tools'] >= 530 and actual['holders'] >= 5, actual
    assert page.locator('#material option').count()==actual['materials']
    assert page.locator('#operation option').count()==16

    # The help-model slider must change the rendered diagram without changing the calculator field.
    n_before=page.locator('#fields .field-value').first.inner_text()
    page.locator('#fields .info').first.click()
    svg=page.locator('#dialog svg').first
    expect(svg).to_be_visible()
    before=svg.inner_html()
    trial=page.locator('#dialog input[type=range]').first
    trial.fill(trial.get_attribute('max'))
    assert svg.inner_html()!=before
    page.locator('#close-dialog').click()
    assert page.locator('#fields .field-value').first.inner_text()==n_before

    page.locator('#tool').click()
    page.get_by_text('Фильтры',exact=True).click()
    page.locator('[name=tool-query]').fill('tnmg 160404 - gf')
    page.locator('select[name=holder]').select_option('tengyue-ck52pt-y-mtjnr2525m16')
    expect(page.locator('.tool-results li')).to_have_count(1)
    page.get_by_role('button',name='Карточка: TNMG160404-GF · PT8020A').click()
    page.get_by_role('button',name='Державка MTJNR2525M16').click()
    expect(page.locator('#dialog [aria-live=polite]')).to_contain_text('Подходит')
    expect(page.locator('#dialog img')).to_be_visible()
    assert page.locator('#dialog img').evaluate('(node)=>node.complete && node.naturalWidth>0')
    page.locator('#close-dialog').click()

    page.locator('#settings').click()
    expect(page.locator('#dialog select[name=profile]')).to_have_value('qa-profile')
    page.get_by_role('button',name='Мой инструмент',exact=True).click()
    page.get_by_label('Поиск в моём инструменте',exact=True).fill('qa')
    page.get_by_label('Только избранное').check()
    page.get_by_role('button',name=regex('MTJNR QA')).click()
    expect(page.get_by_text('Позиция револьверной головки: 3')).to_be_visible()
    expect(page.get_by_alt_text('Фото инструмента')).to_be_visible()
    assert page.get_by_alt_text('Фото инструмента').evaluate('(node)=>node.complete && node.naturalWidth>0')
    page.locator('#close-dialog').click()

    page.locator('#saved').click()
    page.get_by_role('button',name='Избранное',exact=True).click()
    expect(page.get_by_text('Режим QA',exact=True)).to_be_visible()
    page.get_by_role('button',name='История',exact=True).click()
    expect(page.get_by_text('История QA',exact=True)).to_be_visible()
    page.locator('#close-dialog').click()

    page.locator('#settings').click()
    with page.expect_download() as download:
        page.get_by_role('button',name='Экспорт JSON',exact=True).click()
    exported=Path(temp)/'offline-backup.json'
    download.value.save_as(exported)
    offline_data=json.loads(exported.read_text())['data']
    assert all(offline_data[k]==backup_data[k] for k in ('tools','modes','profiles','photos'))
    assert any(x['id']=='qa-history' for x in offline_data['history'])
    page.get_by_label('Импорт JSON',exact=False).set_input_files(exported)
    expect(page.get_by_text('Резервная копия импортирована.',exact=True)).to_be_visible()
    assert page.evaluate(READ)==offline_data
    print('Offline UI: 16 operations, materials/catalogue, live scheme, normalized search, holder filter/image, local photo/profile, saved/favorites/history, exact backup roundtrip.')

def main():
    parser = ArgumentParser()
    parser.add_argument('artifact', type=Path)
    parser.add_argument('--preview', type=Path)
    args = parser.parse_args()
    artifact = args.artifact.resolve()
    preview = args.preview.resolve() if args.preview else artifact
    manifest = json.loads((artifact/'manifest.webmanifest').read_text())
    assert manifest['start_url'] == manifest['scope'] == './'
    assert manifest['display']=='standalone' and manifest['short_name']=='CNC Calc'
    assert (artifact/'.nojekyll').exists()
    assert not any(p.name.startswith('master') or p.suffix in ('.jpg','.jpeg') for p in artifact.rglob('*'))
    assert not any((artifact/n).exists() for n in ('.git','src/ocr/vendor.mjs','server.js','docs','tests','package.json'))
    assert len(json.loads((artifact/'build-info.json').read_text())['githubCommit']) == 40
    with TemporaryDirectory() as temp, serve(preview, '/') as source, serve(artifact, MOUNT) as target, sync_playwright() as p:
        opts = {'executable_path': os.environ['CHROMIUM_PATH']} if os.getenv('CHROMIUM_PATH') else {}
        browser = p.chromium.launch(**opts)
        context = browser.new_context(viewport={'width':393, 'height':852}, is_mobile=True, has_touch=True)
        page = context.new_page()
        escaped = []
        unexpected = []
        page.on('pageerror', lambda e: unexpected.append(str(e)))
        page.goto(source)
        expect(page.locator('#results .result').first).to_be_visible()
        page.evaluate(SEED, ONE_PX)
        page.locator('#settings').click()
        with page.expect_download() as download:
            page.get_by_role('button', name='Экспорт JSON', exact=True).click()
        saved = Path(temp)/'preview-backup.json'
        download.value.save_as(saved)
        backup_data = json.loads(saved.read_text())['data']

        def record(req):
            path = urlsplit(req.url).path
            if not req.url.startswith(target) and not req.url.startswith(('blob:', 'data:')) and path != '/favicon.ico':
                escaped.append(req.url)

        page.on('request', record)
        page.on('response', lambda response: unexpected.append((response.status, response.url))
                if response.status >= 400 and response.url.startswith(target) else None)
        page.goto(target)
        expect(page.locator('#results .result').first).to_be_visible()
        expect(page.locator('.result-value')).to_have_text(['746','0.10','0.60','74.6'])
        assert page.evaluate(READ)['tools'] == []  # Real distinct browser origin, no silent sharing.
        page.locator('#settings').click()
        page.get_by_label('Импорт JSON', exact=False).set_input_files(saved)
        expect(page.get_by_text('Резервная копия импортирована.', exact=True)).to_be_visible()
        imported = page.evaluate(READ)
        assert imported == backup_data, {k: len(v) for k, v in imported.items()}
        scope = page.evaluate('async ()=> (await navigator.serviceWorker.ready).scope')
        assert scope == target, scope
        page.wait_for_function('() => !!navigator.serviceWorker.controller')
        assert not escaped, escaped
        check_installability(context,page,target)
        icon_fetch = page.evaluate("""async()=>{
          const manifestURL=new URL(document.querySelector('link[rel=manifest]').getAttribute('href'),location.href);
          const m=await fetch(manifestURL).then(r=>r.json());
          const refs=[...new Set([...m.icons.map(i=>new URL(i.src,manifestURL).href),
            ...Array.from(document.querySelectorAll('link[rel=icon],link[rel=apple-touch-icon]'),ln=>ln.href)])];
          return Promise.all(refs.map(async href=>{const r=await fetch(href);return [href,r.ok,r.headers.get('content-type')];}));
        }""")
        assert len(icon_fetch)>=8 and all(u.startswith(target+'public/icons/') and ok and t.startswith('image/') for u,ok,t in icon_fetch), icon_fetch

        ids = page.evaluate("""async ()=> {
          const m=await import('./src/ocr/index.js');
          await m.prepareOfflineOCR();
          return m.OCR_ASSETS;
        }""")
        assert len(ids) == 6 and all(url.startswith(target+'vendor/ocr/') for url in ids), ids
        assert all(any(url.endswith('/'+lang+'.traineddata.gz') for url in ids) for lang in ('eng', 'rus', 'ukr'))
        # A brand-new tab, not a document already open when the connection is lost.
        page.close()
        page=context.new_page()
        context.set_offline(True)
        page.on('pageerror',lambda e: unexpected.append(str(e)))
        page.on('request',record)
        page.goto(target)
        expect(page.locator('#results .result').first).to_be_visible()
        ocr = page.evaluate("""async ()=> {
          const m=await import('./src/ocr/index.js');
          const data=await Promise.all(m.OCR_ASSETS.map(async url=>{
            const r=await fetch(url);
            return [r.ok,(await r.arrayBuffer()).byteLength];
          }));
          return data;
        }""")
        assert all(ok and size > 1000 for ok, size in ocr), ocr
        assert page.evaluate(READ)['photos'] == backup_data['photos']
        actual_ocr=page.evaluate("""async()=> {
          const m=await import('./src/ocr/index.js');
          const blob=await fetch('./public/assets/tnmg160404-gf-pt8020a-label.webp').then(r=>r.blob());
          const read=await m.recognizeLabel(blob);
          return {manual:read.requiresConfirmation, evidence:read.candidates.length>0||!!read.marking};
        }""")
        assert actual_ocr=={'manual':True,'evidence':True}, actual_ocr
        check_offline_ui(context,page,target,backup_data,temp)
        assert not escaped and not unexpected, (escaped, unexpected)
        assert b64decode(ONE_PX).startswith(b'\x89PNG')
        print('PASS: Pages subpath, manifest/icon links, scoped SW, six cached OCR resources, actual WASM OCR offline, offline reload, exact six-store JSON transfer on a different browser origin.')
        print('Migrated data:', {k: len(v) for k, v in backup_data.items()})
        browser.close()


if __name__=='__main__':
    main()
