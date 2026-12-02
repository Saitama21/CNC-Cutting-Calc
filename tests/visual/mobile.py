"""Check rendered calculator at six mobile viewports. This is not a physical iPhone test."""
import argparse
import json
from pathlib import Path
import os

from playwright.sync_api import sync_playwright

SIZES = ((360, 780), (375, 812), (390, 844), (393, 852), (414, 896), (430, 932))
MEASURE = """() => {
 const dock = document.querySelector('.dock'), css = getComputedStyle(dock), d = dock.getBoundingClientRect();
 const root = document.documentElement;
 const parts = [...document.querySelectorAll('.top, .selectors, .fields, .results, #status')]
   .filter(e=>e.getClientRects().length && getComputedStyle(e).visibility === 'visible')
   .map(e=>({name:e.id || e.className,b:e.getBoundingClientRect().bottom}));
 return {
   viewport:[innerWidth,innerHeight], document:[root.scrollWidth,root.scrollHeight],
   dock:{position:css.position, left:d.left, width:d.width, height:d.height, top:d.top, bottom:innerHeight-d.bottom},
   overlap:parts.filter(p=>p.b>d.top+1).map(p=>p.name), results:document.querySelectorAll('.result').length
 };
}"""

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--out", default="/tmp/cnc-cutting-mobile")
    parser.add_argument("--engine", choices=("chromium", "webkit"), default="chromium")
    parser.add_argument("--all-operations", action="store_true")
    parser.add_argument("--slider", action="store_true", help="Verify real endpoint, midpoint, step, exact entry and changed units")
    parser.add_argument("--g96", action="store_true", help="Also validate G96 limits and compact notices at 360px")
    args = parser.parse_args()
    output = Path(args.out)
    output.mkdir(parents=True, exist_ok=True)
    report = []
    with sync_playwright() as p:
        browser_type = getattr(p, args.engine)
        launch = {}
        if args.engine == "chromium" and os.environ.get("CHROMIUM_PATH"):
            launch = {"executable_path": os.environ["CHROMIUM_PATH"], "args": ["--no-sandbox"]}
        if args.engine == "webkit" and os.environ.get("WEBKIT_PATH"):
            launch["executable_path"] = os.environ["WEBKIT_PATH"]
        browser = browser_type.launch(**launch)
        for width,height in SIZES:
            ctx = browser.new_context(viewport={"width":width,"height":height}, is_mobile=True,has_touch=True,device_scale_factor=3, locale="ru-RU")
            page = ctx.new_page()
            faults = []
            page.on("pageerror", lambda e: faults.append(str(e)))
            page.goto(args.url)
            page.locator(".result").first.wait_for(timeout=8000)
            page.screenshot(path=output/f"{width}x{height}.png")
            options = page.locator("#operation option").evaluate_all("(els) => els.map(e=>e.value)")
            if not args.all_operations:
                options = [page.locator("#operation").input_value()]
            for operation in options:
                page.locator("#operation").select_option(operation)
                data = page.evaluate(MEASURE)
                d = data["dock"]
                data["pass"] = bool(
                    data["document"][0] <= width and data["document"][1] <= height and
                    data["results"] == 4 and not data["overlap"] and d["position"] == "fixed" and
                    abs(d["width"] - width*.87) <= 1 and abs(d["left"] - width*.065) <= 1 and
                    abs(d["height"]-68)<=1 and abs(d["bottom"]-2)<=1 and not faults
                )
                report.append({"engine":args.engine,"width":width,"height":height,
                               "operation":operation,"measure":data,"errors":faults.copy()})
            if args.g96 and width == 360:
                page.locator("#operation").select_option("turn-rough")
                page.locator("#toggle-mode").click()
                page.locator("select[name=spindle]").select_option("G96")
                assert page.locator("input[name=limit]").is_visible()
                page.get_by_role("button", name="Применить").click()
                page.locator("#dialog [role=alert]").wait_for()
                page.locator("input[name=limit]").fill("700")
                page.get_by_role("button", name="Применить").click()
                page.locator("#dialog").wait_for(state="hidden")
                assert "м/мин" in page.locator(".result-major").inner_text()
                data = page.evaluate(MEASURE)
                data["pass"] = data["document"] == [width, height] and not data["overlap"] and not faults
                report.append({"engine":args.engine,"width":width,"height":height,
                               "operation":"turn-rough/G96","measure":data,"errors":faults.copy()})
                page.screenshot(path=output/"360x780-g96.png")
                page.locator(".field-value").first.click()
                page.set_viewport_size({"width":360,"height":535})
                dia = page.locator("#dialog").bounding_box()
                assert dia and dia["x"] >= 0 and dia["y"] >= 0 and dia["x"]+dia["width"] <= 360
                assert dia["y"]+dia["height"] <= 535
                field = page.locator("#dialog input")
                field.fill("30,5")
                page.get_by_role("button", name="Применить").click()
                page.locator("#dialog").wait_for(state="hidden")
                assert "30.5" in page.locator(".field-value").first.inner_text()
            if args.slider and width == 393:
                # Other operations may have been persisted. Exercise a clean tool preset.
                clean = browser.new_context(viewport={"width":width,"height":height}, is_mobile=True,
                                            has_touch=True, device_scale_factor=3, locale="ru-RU")
                q = clean.new_page()
                q.goto(args.url)
                row = q.locator("#fields .field").first
                slider = row.locator("input")
                assert row.locator(".scale span").all_text_contents() == ["10", "95", "180"]
                assert slider.input_value() == "32"
                assert str(round(float(slider.evaluate("(e) => parseFloat(e.style.getPropertyValue('--fill'))")),3)) == "12.941"
                for n in (10, 95, 180):
                    slider.fill(str(n))
                    assert slider.input_value() == str(n)
                    assert row.locator(".field-number").inner_text() == str(n)
                slider.press("ArrowLeft")
                assert slider.input_value() == "179" and row.locator(".field-number").inner_text() == "179"
                for exact in ('30,5','30.4'):
                    row.locator(".field-value").click()
                    q.locator("#dialog input").fill(exact)
                    q.get_by_role("button",name="Применить").click()
                    assert row.locator(".field-number").inner_text() == exact.replace(',','.')
                vc = q.locator("#fields .field").nth(1).locator("input")
                assert [vc.get_attribute(k) for k in ("min","max")] == ["60","180"]
                q.locator("#tool").click()
                q.get_by_role("button",name="Ручной режим",exact=True).click()
                assert [vc.get_attribute(k) for k in ("min","max")] == ["1","300"]
                q.locator("#operation").select_option("mill")
                assert q.locator("#fields .field").last.locator(".field-unit").inner_text() == "мм/зуб"
                clean.close()
            ctx.close()
        browser.close()
    (output/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2), encoding="utf-8")
    print(json.dumps({"passed":sum(e["measure"]["pass"] for e in report),"total":len(report),"report":str(output/"report.json")}))
    if not all(e["measure"]["pass"] for e in report):
        raise SystemExit(1)

if __name__ == "__main__":
    main()
