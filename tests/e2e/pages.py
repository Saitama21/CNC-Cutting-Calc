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
import json
import os

from playwright.sync_api import expect, sync_playwright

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


def main():
    parser = ArgumentParser()
    parser.add_argument('artifact', type=Path)
    parser.add_argument('--preview', type=Path)
    args = parser.parse_args()
    artifact = args.artifact.resolve()
    preview = args.preview.resolve() if args.preview else artifact
    manifest = json.loads((artifact/'manifest.webmanifest').read_text())
    assert manifest['start_url'] == manifest['scope'] == './'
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
        context.set_offline(True)
        page.reload()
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
        assert not escaped and not unexpected, (escaped, unexpected)
        assert b64decode(ONE_PX).startswith(b'\x89PNG')
        print('PASS: Pages subpath, manifest/icon links, scoped SW, six cached OCR resources, actual WASM OCR offline, offline reload, exact six-store JSON transfer on a different browser origin.')
        print('Migrated data:', {k: len(v) for k, v in backup_data.items()})
        browser.close()


if __name__=='__main__':
    main()
