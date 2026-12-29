"""Verify a Sumo host can select a different team, play with bots and reload."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from shutil import which
import os

out=Path('scratch/sumo-room')
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(bypass_csp=True,viewport={'width':800,'height':520})
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="low";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading',state='hidden')
    for name in ['pickEvent','sumo','map-helix','friends']:
        page.click('#'+name)
    page.select_option('#lineup','4x2')
    page.click('#beginSumo')
    page.select_option('#teamChoice','3')
    page.wait_for_function("document.querySelector('#content').textContent.includes('RoseYou')")
    page.click('#fill')
    page.wait_for_function("document.querySelector('#content').textContent.includes('7 bots')")
    page.screenshot(path=out/'lobby.png')
    page.click('#ready')
    page.wait_for_selector('#domeHud')
    page.wait_for_function("document.querySelector('#stage').textContent==='01'")
    assert page.evaluate("document.querySelector('#hud').style.getPropertyValue('--team')")=='#ff3da4'
    old=page.evaluate("sessionStorage.reservedSeat")
    page.reload()
    page.wait_for_selector('#domeHud')
    assert page.evaluate("sessionStorage.reservedSeat")!=old
    page.wait_for_function("document.querySelector('#stage').textContent==='02'")
    page.wait_for_function("document.querySelector('#callout').textContent.includes('WATCHING')")
    page.screenshot(path=out/'watching.png')
    page.keyboard.press('r')
    page.keyboard.press('Escape')
    page.click('#quit')
    assert not page.evaluate("sessionStorage.reservedSeat")
    assert not errors,errors
    print('4-team private room, team selection, fill, reload, timeout, spectator and exit passed')
    browser.close()
