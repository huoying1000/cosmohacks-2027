"""Browser checks for StepAround.

Usage (requests fulfilled from local files, no server required):
    python tests/e2e.py [base_url] [screenshot_dir]
Requires the Python Playwright package with Chromium installed.
"""
import sys
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None


from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SMALL = {
    "name": "North & South · local example",
    "buildings": [{"id":"N","name":"North Hall","floors":2},
                  {"id":"S","name":"South Hall","floors":2}],
    "elevators": [{"id":"N1","building":"N","name":"North lift","floors":[1,2],"corridor":8}],
    "outdoor": [],
    "links": [{"a":"N:1","b":"S:1","kind":"path","meters":42,"stepFree":True},
              {"a":"S:1","b":"S:2","kind":"ramp","meters":28,"stepFree":True}],
    "defaults": {"from":"N:2","to":"S:2"}
}


def launch(p):
    for kw in ({}, {"channel": "msedge"}):
        try:
            return p.chromium.launch(headless=True, args=[
                "--disable-background-networking", "--disable-component-update",
                "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"], **kw)
        except Exception:
            continue
    raise RuntimeError("Playwright requires Chromium or Edge")


def local_page(browser, errors, base=BASE, **options):
    base_url = urlsplit(base)
    assert base_url.hostname in ("127.0.0.1", "localhost")
    def serve(route):
        url = urlsplit(route.request.url)
        file = (ROOT / (url.path.strip("/") or "index.html")).resolve()
        mime = {".html":"text/html", ".css":"text/css", ".js":"text/javascript"}
        if (url.netloc == base_url.netloc and file.is_relative_to(ROOT)
                and file.is_file() and file.suffix in mime):
            return route.fulfill(path=file, content_type=mime[file.suffix]+"; charset=utf-8")
        errors.append("Unexpected request: "+url.netloc)
        route.abort()
    page = browser.new_page(service_workers="block", offline=True, **options)
    page.context.route("**/*", serve)
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    return page


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def main():
    errors = []
    with sync_playwright() as p:
        browser = launch(p)
        page = local_page(browser, errors, viewport={"width": 1440, "height": 1050}, device_scale_factor=1.5)
        # Capture writes inside the page, without reading or modifying the OS clipboard.
        page.add_init_script("""Object.defineProperty(navigator, 'clipboard', {value:{
            writeText: async text => { window.lastCopy = text }
        }})""")
        page.goto(BASE)

        status = page.locator("#status")
        # Default scenario: Science main elevator out, Maple Hall 3 -> Science 4.
        expect(status).to_contain_text("Step-free route found")
        expect(status).to_contain_text("detour")
        assert page.locator("#steps li").count() >= 3
        assert "SC-E1" in page.url
        shot(page, "01-detour-desktop")

        # Both Science elevators out -> clear, assertive failure message.
        page.select_option("#scenario", "sc-both")
        expect(status).to_contain_text("No step-free route")
        expect(page.locator("#alert")).to_contain_text("Do not count on reaching")
        expect(page.locator("#compare")).to_contain_text("Cedar Science Center, floor 3")
        expect(page.locator("#note-text")).to_be_visible()
        shot(page, "02-blocked-desktop")

        # Keyboard only: tab to an outage checkbox and toggle it with Space.
        page.locator("#outages input[value='SC-E2']").focus()
        page.keyboard.press("Space")
        expect(status).to_contain_text("Step-free route found")
        expect(page.locator("#scenario")).to_have_value("sc-main")

        # Alt+S swaps start and destination.
        page.keyboard.press("Alt+s")
        expect(page.locator("#from-b")).to_have_value("SC")
        expect(page.locator("#to-b")).to_have_value("MH")
        page.keyboard.press("Alt+r")
        assert page.evaluate("document.activeElement.id") == "result"

        # Shared URL restores state.
        page.goto(BASE + "#from=LB:1&to=AR:3&out=AR-E1&period=10&speed=1&wait=45")
        page.reload()
        expect(status).to_contain_text("No step-free route")
        expect(page.locator("#compare")).to_contain_text("Aspen Arts Building, floor 1")

        # Bad hash values fall back to defaults instead of crashing.
        page.goto(BASE + "#from=ZZ:9&to=SC:99")
        page.reload()
        expect(page.locator("#from-b")).to_have_value("MH")

        # Slow pace exceeds the passing period.
        page.goto(BASE + "#from=MH:4&to=AR:3&out=LB-E1&period=5&speed=0.3&wait=45")
        page.reload()
        expect(status).to_contain_text("tight")
        expect(page.locator("#note-text")).to_be_visible()

        page.goto(BASE)
        page.reload()
        page.keyboard.press("Alt+2")
        expect(page.locator("#tab2")).to_be_focused()
        page.select_option("#sample", "quad")
        expect(page.locator(".leg")).to_have_count(3)
        page.select_option("#sample", "stem")
        expect(page.locator(".leg")).to_have_count(4)
        expect(page.locator("#repair")).to_contain_text("7 min 30 s")
        expect(page.locator("#day-summary")).to_contain_text("2 / 4")
        expect(page.locator("#day-note")).to_be_editable()
        shot(page, "03-schedule-desktop")
        page.fill("#day-note", "Please allow extra time.")
        page.click('[data-copy="day-note"]')
        assert page.evaluate("window.lastCopy") == "Please allow extra time."
        page.keyboard.press("Alt+1")
        page.keyboard.press("Alt+2")
        expect(page.locator("#day-note")).to_have_value("Please allow extra time.")
        page.select_option("#scenario","sc-both")
        expect(page.locator("#repair")).to_contain_text("3 more on time")
        for n in (5,6):
            page.click("#add")
            expect(page.locator(".leg")).to_have_count(n)
        expect(page.locator("#add")).to_be_disabled()
        for n in range(5,1,-1):
            page.locator(".remove").last.click()
            expect(page.locator(".leg")).to_have_count(n)
        expect(page.locator(".remove").first).to_be_disabled()
        page.locator('[data-field="periodMin"]').first.fill("7")
        page.keyboard.press("Tab")
        page.locator("[data-inspect]").first.click()
        expect(page.locator("#result")).to_be_focused()
        expect(page.locator("#period")).to_have_value("7")
        expect(status).to_contain_text("No step-free route")

        page.keyboard.press("Alt+2")
        page.keyboard.press("ArrowRight")
        expect(page.locator("#tab3")).to_be_focused()
        page.fill("#limit","5")
        page.keyboard.press("Tab")
        expect(page.locator("#risk li")).to_have_count(5)
        expect(page.locator("#audit-summary")).to_contain_text("306")
        expect(page.locator("#risk li").first).to_contain_text("66 disconnected")
        expect(page.locator("#risk")).to_contain_text("36 newly late")
        assert "Maple Hall" in page.input_value("#brief")
        shot(page,"04-audit-desktop")
        page.click('[data-copy="brief"]')
        assert page.evaluate("window.lastCopy") == page.input_value("#brief")
        page.locator("[data-simulate]").first.click()
        expect(page.locator("#outages input:checked")).to_have_count(1)
        expect(page.locator("#outages input:checked")).to_have_value("MH-E1")
        expect(status).to_contain_text("No step-free route")

        page.keyboard.press("Alt+4")
        with page.expect_download() as download:
            page.click("#download")
        assert json.loads(download.value.path().read_text(encoding="utf8"))["name"] == "Example Campus"
        for raw in ("{", json.dumps({**SMALL,"links":[{**SMALL["links"][0],"a":"N:9"}]})):
            page.fill("#editor",raw)
            page.click("#apply")
            expect(page.locator("#issues")).to_contain_text("Campus unchanged")
            expect(page.locator("#stats")).to_contain_text("5 buildings")
        page.set_input_files("#file", {"name":"sample.json","mimeType":"application/json",
                                       "buffer":json.dumps(SMALL).encode()})
        expect(page.locator("#editor")).to_have_value(json.dumps(SMALL))
        page.click("#apply")
        expect(page.locator("#issues")).to_be_empty()
        expect(page.locator("#stats")).to_contain_text("2 buildings")
        assert "#" not in page.url
        shot(page,"05-custom-json-desktop")
        page.keyboard.press("Alt+1")
        expect(page.locator("#from-b option")).to_have_count(2)
        expect(page.locator(".bldg")).to_have_count(2)
        expect(page.locator("#map .route polyline")).to_have_count(1)
        page.keyboard.press("Alt+3")
        expect(page.locator("#risk li")).to_have_count(1)
        expect(page.locator("#audit-summary")).to_contain_text("12")
        page.keyboard.press("End")
        page.fill("#editor","[]")
        page.click("#apply")
        expect(page.locator("#stats")).to_contain_text("2 buildings")
        page.click("#current")
        assert json.loads(page.input_value("#editor"))["name"] == SMALL["name"]
        hostile = {**SMALL, "name":"<svg onload=throw(1)>",
                   "buildings":[{**SMALL["buildings"][0],"name":"<b>Hall</b>"}, SMALL["buildings"][1]]}
        page.fill("#editor",json.dumps(hostile))
        page.click("#apply")
        expect(page.locator("#campus-name")).to_have_text(hostile["name"])
        expect(page.locator("#outages b")).to_have_count(0)
        page.click("#reset")
        expect(page.locator("#stats")).to_contain_text("5 buildings")
        page.locator("#tab4").focus()
        page.keyboard.press("Home")
        expect(page.locator("#tab1")).to_be_focused()
        expect(page.locator(".bldg")).to_have_count(5)

        # Narrow screen: single column, no horizontal scroll.
        mobile = local_page(browser, errors, viewport={"width":375,"height":800}, device_scale_factor=2)
        mobile.goto(BASE + "#from=MH:3&to=SC:4&out=SC-E1,SC-E2&period=10&speed=1&wait=45")
        expect(mobile.locator("#status")).to_contain_text("No step-free route")
        overflow = mobile.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert overflow <= 0, f"horizontal overflow {overflow}px"
        shot(mobile, "06-mobile-375")
        widths = [375,390,480,670,671,768,960,961,1024,1230,1231,1280,1440]
        mobile.click("#zoom")
        assert mobile.locator(".map-scroll").evaluate("el=>el.scrollWidth>el.clientWidth")
        assert mobile.evaluate("document.documentElement.scrollWidth<=375")
        mobile.click("#zoom")
        mobile.click("#settings")
        for width in widths:
            mobile.set_viewport_size({"width":width, "height":900})
            for i in range(1,5):
                mobile.keyboard.press(f"Alt+{i}")
                expect(mobile.locator(f"#panel{i}")).to_be_visible()
                assert mobile.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), (width,i)
        mobile.emulate_media(forced_colors="active", reduced_motion="reduce")
        mobile.keyboard.press("Alt+1")
        expect(mobile.locator("#map")).to_be_visible()
        browser.close()

    assert not errors, errors
    print(f"PASS: 1 end-to-end flow, {len(widths)*4} width/panel checks, 0 console/page errors")


if __name__ == "__main__":
    main()
