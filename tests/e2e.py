"""Browser checks for StepAround.

Usage: serve this folder (python -m http.server 8765), then
    python tests/e2e.py [base_url] [screenshot_dir]
Requires the Python Playwright package with Chromium installed.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None


def launch(p):
    # Prefer the bundled Chromium; fall back to an installed Edge or Chrome.
    for kw in ({}, {"channel": "msedge"}, {"channel": "chrome"}):
        try:
            return p.chromium.launch(**kw)
        except Exception:
            continue
    raise RuntimeError("No Chromium-based browser available for Playwright")


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def main():
    errors = []
    with sync_playwright() as p:
        browser = launch(p)
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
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

        # Narrow screen: single column, no horizontal scroll.
        mobile = browser.new_page(viewport={"width": 375, "height": 800})
        mobile.on("pageerror", lambda e: errors.append(str(e)))
        mobile.goto(BASE + "#from=MH:3&to=SC:4&out=SC-E1,SC-E2&period=10&speed=1&wait=45")
        expect(mobile.locator("#status")).to_contain_text("No step-free route")
        overflow = mobile.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert overflow <= 0, f"horizontal overflow {overflow}px"
        shot(mobile, "03-blocked-mobile")
        browser.close()

    assert not errors, errors
    print("e2e ok")


if __name__ == "__main__":
    main()
