#!/usr/bin/env python3
"""Inspect real dimensions, alpha, manifest references and Android safe zone."""
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / 'public' / 'icons'
files = {'master-cnc-calc-v2.png': 1024, 'cnc-calc-v2-512.png': 512,
         'cnc-calc-v2-192.png': 192, 'cnc-calc-v2-maskable-512.png': 512,
         'cnc-calc-v2-maskable-192.png': 192, 'cnc-calc-v2-apple-180.png': 180,
         'cnc-calc-v2-favicon-32.png': 32, 'cnc-calc-v2-favicon-16.png': 16}
props={}
for name,size in files.items():
    img=Image.open(ICONS/name)
    assert img.format=='PNG' and img.size==(size,size), name
    assert img.convert('RGBA').getchannel('A').getextrema()==(255,255), name
    rgb=np.asarray(img.convert('RGB'),dtype=float)
    # Opaque graphite reaches all corners; no white presentation margin.
    assert all(rgb[y,x].max()<173 for y,x in [(0,0),(0,size-1),(size-1,0),(size-1,size-1)]), name
    props[name]={'size':size,'bytes':(ICONS/name).stat().st_size}
    if 'maskable' in name:
        y,x=np.indices((size,size))
        distance=np.hypot(x+.5-size/2,y+.5-size/2)
        r,g,b=np.rollaxis(rgb,2)
        yellow=(r>115)&(g>75)&(r>b*1.5)&(g>b*1.3)
        high_detail=yellow|(rgb.max(axis=-1)>150)
        assert yellow.sum()>size*size*.015, name
        maximum=distance[high_detail].max()
        assert maximum<size*.4, (name,maximum)
        props[name].update(detail_radius_px=round(float(maximum),2),safe_radius_px=round(size*.4,2))
for name,sizes in {
    'cnc-calc-v2-windows.ico': (16,24,32,48,64,128,256),
    'cnc-calc-v2-favicon.ico': (16,32,48),
}.items():
    img=Image.open(ICONS/name)
    assert img.format=='ICO' and img.ico.sizes()=={(n,n) for n in sizes}, name
    for side in sizes:
        assert img.ico.getimage((side,side)).convert('RGBA').getchannel('A').getextrema()==(255,255), (name, side)
    props[name]={'sizes':sizes,'bytes':(ICONS/name).stat().st_size}
manifest=json.loads((ROOT/'manifest.webmanifest').read_text())
assert [manifest[k] for k in ('name','short_name','lang','display','id','start_url','scope')]==[
    'CNC Cutting Calc','CNC Calc','ru','standalone','./','./','./']
assert {(it['purpose'],it['sizes']) for it in manifest['icons']}=={
    ('any','192x192'),('any','512x512'),('maskable','192x192'),('maskable','512x512')}
for item in manifest['icons']:
    assert item['src'].startswith('./public/icons/') and item['type']=='image/png'
    expected=props[Path(item['src']).name]['size']
    assert item['sizes']==f'{expected}x{expected}'
html=(ROOT/'index.html').read_text()
assert '<title>Режимы резания</title>' in html
assert re.search(r'<meta[^>]*name="apple-mobile-web-app-title"[^>]*content="CNC Calc"', html)
assert re.search(r'<link[^>]*rel="apple-touch-icon"[^>]*href="\./public/icons/cnc-calc-v2-apple-180.png"', html)
assert 'cnc-calc-v2-favicon.ico' in html
print(json.dumps(props,indent=2,ensure_ascii=False))
