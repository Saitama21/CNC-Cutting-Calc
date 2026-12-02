#!/usr/bin/env python3
"""Deterministic technical renditions of the owner-approved 1254px icon."""
import argparse
import hashlib
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / 'public' / 'icons'
PFX = 'cnc-calc-v2'
# Crop just inside the original metallic face: no white frame or cast shadow.
FACE = (64, 63, 1190, 1189)
# Squircle corners were already baked into the artwork. Replace only that corner
# background, by reflecting existing face pixels. Do not generate any new art.
EDGE = .985
POWER = 3.4
SCALE = .565

def normal_icon(source):
    raw=source.convert('RGB')
    if raw.size != (1254,1254):
        raise ValueError('Expected the approved original 1254 × 1254 PNG.')
    rgb = np.asarray(raw.crop(FACE))
    n = rgb.shape[0]
    y,x = np.indices((n,n))
    yr=(y+.5-n/2)/(n/2)
    xr=(x+.5-n/2)/(n/2)
    metric=np.abs(xr)**POWER+np.abs(yr)**POWER
    face=metric<EDGE
    distance,nearest = distance_transform_edt(~face, return_indices=True)
    # Mirroring just the nearby portion of the existing graphite texture keeps
    # the approved composition and fills only the factory-rounded corners.
    fy=np.clip(np.rint(nearest[0]+(nearest[0]-y)*.45).astype('int'),0,n-1)
    fx=np.clip(np.rint(nearest[1]+(nearest[1]-x)*.45).astype('int'),0,n-1)
    # A smooth blend at the polygon boundary avoids a presentation rim.
    blend=np.clip((metric-(EDGE-.027))/.027,0,1)[...,None]
    out=np.rint(rgb*(1-blend)+rgb[fy,fx]*blend).astype('uint8')
    return Image.fromarray(out).resize((1024,1024),Image.Resampling.LANCZOS)

def maskable(master):
    n=1024
    m=round(n*SCALE)
    pad=(n-m)//2
    art=np.asarray(master.resize((m,m),Image.Resampling.LANCZOS))
    # Background-only extension: use a muted original graphite shade, not a
    # mirrored copy of the plate, dial, calculator or yellow accent.
    y,x = np.indices((n,n))
    ix=np.clip(x-pad,0,m-1); iy=np.clip(y-pad,0,m-1)
    is_inner=(x>=pad)&(x<pad+m)&(y>=pad)&(y<pad+m)
    dx=np.maximum(np.maximum(pad-x,x-(pad+m-1)),0)
    dy=np.maximum(np.maximum(pad-y,y-(pad+m-1)),0)
    dist=np.hypot(dx,dy)
    # Above and beside the content, extend the locally matching face edge.
    # At/under the yellow strip, replace edge pixels with dark graphite so
    # the stripe remains an intentional accent within the safe circle.
    edge=art[iy,ix].copy()
    yellow=(edge[...,0]>105)&(edge[...,0]>edge[...,2]*1.42)&(edge[...,1]>edge[...,2]*1.25)
    edge[yellow & ~is_inner]=(40,44,48)
    light=5*(1-(y+x)/(2*(n-1)))
    base=np.stack((37+light,41+light,45+light),axis=-1)
    weight=np.exp(-dist/25)[...,None]
    out=np.where(is_inner[...,None],edge,edge*weight+base*(1-weight))
    return Image.fromarray(np.rint(out).astype('uint8'))

def save(image, name, size):
    image.resize((size,size),Image.Resampling.LANCZOS).save(ICONS/name,optimize=True)

def contact_sheet(master,mask,path):
    board=Image.new('RGB',(960,610),(225,227,230))
    draw=ImageDraw.Draw(board)
    font='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    heading=ImageFont.truetype(font,22); sub=ImageFont.truetype(font,16)
    draw.text((28,20),'CNC Cutting Calc • предварительный вид иконки',font=heading,fill=(31,37,42))
    draw.text((28,53),'Имитация домашнего экрана и системных масок; не снимок устройства.',font=sub,fill=(68,74,79))
    def tile(image,x,y,side,radius,caption):
        scale=3
        alpha=Image.new('L',(side*scale,side*scale),0)
        ImageDraw.Draw(alpha).rounded_rectangle((0,0,side*scale-1,side*scale-1),radius=round(radius*scale),fill=255)
        crop=image.resize((side,side),Image.Resampling.LANCZOS)
        board.paste(crop,(x,y),alpha.resize((side,side),Image.Resampling.LANCZOS))
        draw.text((x,y+side+9),caption,font=sub,fill=(33,39,43))
    # Simple mock tiles. Their rounded shape belongs to the preview, not PNG.
    draw.rounded_rectangle((20,96,500,379),radius=22,fill=(42,48,68))
    draw.text((40,113),'Домашний экран • имитация',font=sub,fill='white')
    alpha=Image.new('L',(180,180),0);ImageDraw.Draw(alpha).rounded_rectangle((0,0,179,179),radius=39,fill=255)
    for x,y,side,label in [(48,155,60,'CNC Calc'),(170,155,88,'CNC Calc'),(320,155,120,'CNC Calc')]:
        board.paste(master.resize((side,side),Image.Resampling.LANCZOS),(x,y), alpha.resize((side,side),Image.Resampling.LANCZOS))
        draw.text((x,y+side+10),label,font=sub,fill='white')
    draw.text((524,116),'Android • maskable',font=sub,fill=(33,39,43))
    tile(mask,526,153,108,54,'Круг');tile(mask,670,153,108,25,'Скругление');tile(mask,814,153,108,0,'Квадрат')
    draw.text((28,405),'Фактические размеры браузера и Windows',font=sub,fill=(33,39,43))
    for x,side in [(40,16),(153,32),(275,48),(402,64),(555,96),(728,128)]:
        tile(master,x,449,side,0,str(side)+' px')
    board.save(path,optimize=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--preview',type=Path)
    opts=parser.parse_args()
    master=normal_icon(Image.open(opts.source))
    mask=maskable(master)
    save(master,'master-cnc-calc-v2.png',1024)
    for size in (192,512):
        save(master,f'{PFX}-{size}.png',size)
        save(mask,f'{PFX}-maskable-{size}.png',size)
    save(master,f'{PFX}-apple-180.png',180)
    for size in (16,32):
        save(master,f'{PFX}-favicon-{size}.png',size)
    master.save(ICONS/f'{PFX}-windows.ico',sizes=[(i,i) for i in (16,24,32,48,64,128,256)])
    master.save(ICONS/f'{PFX}-favicon.ico',sizes=[(i,i) for i in (16,32,48)])
    if opts.preview: contact_sheet(master,mask,opts.preview)
    print('Approved source SHA-256:',hashlib.sha256(opts.source.read_bytes()).hexdigest())

if __name__=='__main__':
    main()
