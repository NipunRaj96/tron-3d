"""Two browser sessions join via private link with different saved formats and paint choices."""
import os
from shutil import which
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

url = os.getenv("GAME_URL", "http://localhost:3000")
errors = []

def rider(browser, saved):
    page = browser.new_page(bypass_csp=True,viewport={"width": 740, "height": 480})
    page.set_default_timeout(90000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    paint = 'Violet' if saved=='classic' else 'Gold'
    page.add_init_script(f"""localStorage.bikeColour='{paint}';localStorage.format='{saved}';localStorage.sound='off';localStorage.quality='low'
        Object.defineProperty(navigator,'clipboard',{{value:{{writeText:async s=>window.copied=s}}}})""")
    return page

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or which("chromium"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    for mode, name, hud in [("race", "Circuit Rush", "TEAM GATES"), ("ctf", "Capture the Flag", "FLAGS")]:
        host = rider(browser, "classic")
        guest = rider(browser, "sumo")
        host.goto(url)
        host.wait_for_selector("#loading", state="hidden")
        host.click("#profile")
        host.fill("#riderInput", "Amber Panda")
        host.click("#saveName")
        assert host.text_content("#myName") == "Amber Panda"
        for button in ("select", "mode5", "pickEvent", mode, *(["map-helix"] if mode == "ctf" else []), "play", "size4", "invite"):
            host.click("#"+button)
        link = host.evaluate("window.copied")
        assert urlsplit(url).netloc == urlsplit(link).netloc and "room=" in link
        guest.goto(link)
        guest.wait_for_selector("#ready")
        assert guest.text_content("#caption") == host.text_content("#caption")
        assert name in guest.text_content("#content")
        guest.click("#editLobbyName")
        guest.fill("#riderInput", "Amber Panda")
        guest.click("#saveName")
        for page in (host, guest):
            page.wait_for_function("document.querySelector('#content').textContent.includes('Amber Panda 2')")
            assert page.inner_text("#content .side0")=="Blue"
            assert page.inner_text("#content .side1")=="Red"
            assert page.locator("#bikePaint").is_hidden()
        host.click("#fill")
        guest.wait_for_function("document.querySelector('#content').textContent.includes('6 bots')")
        guest.click("#ready")
        host.click("#ready")
        for page in (host, guest):
            page.wait_for_selector("#objectiveHud")
            page.wait_for_function("document.querySelector('#round').textContent.includes('"+hud+"')")
            assert page.is_hidden("#domeHud")
            expected = "#2377ff" if page==host else "#ff2737"
            assert page.locator("#hud").evaluate("e=>e.style.getPropertyValue('--team')")==expected
            assert page.get_attribute("#blue","title")=="Blue"
            assert page.get_attribute("#orange","title")=="Red"
            page.keyboard.down("w")
        for page in (host, guest):
            if mode == "race":
                page.wait_for_function("+document.querySelector('#blue').textContent>=1")
            else:
                page.wait_for_function("document.querySelector('#clock').textContent.startsWith('2')")
                assert "FLAG" in page.text_content("#target") or "CARRIER" in page.text_content("#target")
            page.keyboard.up("w")
        guest.click("#pause")
        guest.click("#quit")
        guest.wait_for_selector("#bikePaint")
        assert guest.text_content("#paintName")=="Gold"
        assert host.evaluate('localStorage.bikeColour')=="Violet"
        assert not errors, errors
        print(name, "invite, bot fill, countdown, blue/red HUD and restored local colour passed", flush=True)
        for page in (host, guest):
            page.context.close()
    browser.close()
