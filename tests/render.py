"""Browser smoke check for shader errors and switching between menu and match.

Run against npm start with Python Playwright and Chromium installed.
Virtual frames make screenshots reproducible and do not measure GPU speed.
"""
import os
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

night = os.getenv("LIGHTING") == "night"
portable = os.getenv("PORTABLE") == "1"
out = Path("scratch/portable" if portable else "scratch/midnight" if night else "scratch/browser")
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH") or which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(bypass_csp=True,viewport={"width": 1280, "height": 800})
    page.set_default_timeout(100_000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.add_init_script('localStorage.quality="high"; localStorage.sound="off"')
    if night:
        page.add_init_script('localStorage.lighting="night"')
    url = os.getenv("GAME_URL", "http://localhost:3000/")
    external = []
    if portable:
        page.context.set_offline(True)
        # Supply only the standalone HTML at a test origin and reject network dependencies.
        url = "http://localhost/vector-shift-offline"
        def serve(route):
            if route.request.url == url:
                route.fulfill(path="Tron-3D-v012-offline.html", content_type="text/html")
            else:
                external.append(route.request.url)
                route.abort()
        page.route("**/*",serve)
    page.goto(url)
    page.wait_for_selector("#loading", state="hidden")
    page.screenshot(path=out / "home.png")
    page.locator("#select").click()
    if portable:
        assert not page.locator("#mode4").count()
    page.locator("#mode3").click()
    page.evaluate("""() => {
        window.framesQ = []
        window.requestAnimationFrame = f => framesQ.push(f)
        document.querySelector('#play').click()
        window.time = 1
        window.advance = ms => {
            const q = framesQ.splice(0)
            time += ms
            q.forEach(f => f(time))
        }
    }""")
    page.keyboard.down("w")
    page.evaluate("advance(1); for(let i=0;i<15;i++)advance(200)")
    page.screenshot(path=out / "start.png")
    assert not errors, errors
    page.evaluate("for(let i=0;i<18;i++)advance(200); advance(133.34)")
    page.screenshot(path=out / "combat.png")
    assert int(page.locator("#speed").text_content()) > 0
    page.keyboard.press("c")
    page.evaluate("advance(18)")
    page.screenshot(path=out / "cockpit.png")
    page.keyboard.press("Escape")
    page.evaluate("document.querySelector('#quit').click()")
    page.screenshot(path=out / "returned.png")
    assert page.locator("#home").is_visible()
    assert not errors, errors
    assert not external, external
    print("Showroom, 4v4 ride, helmet camera and return passed", url)
    browser.close()
