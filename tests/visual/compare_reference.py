"""Exploratory comparison of the mobile concept render with a 393×852 DPR 3 screenshot.

The supplied poster contains an illustrated phone/glare and no flat source.
The declared crop removes the handset bezel, status bar and callouts; its
rescaling is an approximation and is NOT a pixel-accurate acceptance baseline.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

CROP = (35, 136, 710, 1535)
TARGET = (1179, 2556)

def ssim_channel(x, y):
    filt = lambda a: gaussian_filter(a, sigma=1.5, truncate=3.5, mode="reflect")
    a, b = filt(x), filt(y)
    c1, c2 = (0.01*255)**2, (0.03*255)**2
    va, vb, ab = filt(x*x)-a*a, filt(y*y)-b*b, filt(x*y)-a*b
    return float((((2*a*b+c1)*(2*ab+c2))/((a*a+b*b+c1)*(va+vb+c2)))[5:-5,5:-5].mean())

def main():
    p=argparse.ArgumentParser()
    p.add_argument("poster")
    p.add_argument("screenshot")
    p.add_argument("--out", default="/tmp/cnc-cutting-visual")
    args=p.parse_args()
    out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
    original=Image.open(args.poster).convert("RGB")
    assert original.size == (941,1672), "This crop applies only to the approved 941×1672 poster"
    ref=original.crop(CROP).resize(TARGET,Image.Resampling.LANCZOS)
    got=Image.open(args.screenshot).convert("RGB")
    assert got.size==TARGET, "Require real DPR 3 viewport screenshot, do not resize product"
    ref.save(out/"normalized-poster.png")
    Image.blend(ref,got,.5).save(out/"overlay.png")
    x,y=np.asarray(ref).astype(np.float64),np.asarray(got).astype(np.float64)
    diff=(np.abs(x-y)>8).any(axis=2)
    Image.fromarray((diff.astype(np.uint8)*255)).save(out/"different-pixels.png")
    score=sum(ssim_channel(x[:,:,c],y[:,:,c]) for c in range(3))/3
    result={"crop":CROP,"viewport_css":[393,852],"dpr":3,"ssim":round(score,6),
            "differing_pixel_pct_gt_8":round(float(diff.mean())*100,3),"masked_pixels":0,
            "threshold_met":bool(score>=.99 and diff.mean()<=.01),
            "formal_acceptance":False,
            "limitation":"Painted poster with glare and phone perspective, not an agreed flat screenshot."}
    (out/"comparison.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(result))

if __name__=="__main__":
    main()
