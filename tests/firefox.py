"""Run with a display and Playwright Firefox on Linux. Use Mesa for software WebGL."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
out=Path('scratch/firefox')
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    browser=pw.firefox.launch(headless=False,timeout=60000,firefox_user_prefs={
        'webgl.force-enabled':True,'webgl.disabled':False,'webgl.enable-webgl2':True})
    page=browser.new_page(bypass_csp=True,viewport={'width':900,'height':580})
    page.set_default_timeout(65000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    print('Firefox',browser.version,flush=True)
    assert page.evaluate('!!document.createElement("canvas").getContext("webgl2")'),'WebGL 2 unavailable'
    page.add_init_script('localStorage.quality="low";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading',state='hidden')
    for id in ('pickEvent','sumo','map-helix','play','beginSumo'):
        page.click('#'+id)
    page.keyboard.down('w')
    page.wait_for_function("Number(document.querySelector('#speed').textContent)>30")
    page.screenshot(path=out/'ride.png')
    assert page.inner_text('#stage')=='01'
    page.keyboard.down('a')
    page.wait_for_function("Math.abs(parseFloat(document.querySelector('#bearing').style.transform.slice(7)))>0.95")
    page.keyboard.up('a')
    page.keyboard.press('c')
    page.screenshot(path=out/'helmet.png')
    page.keyboard.up('w')
    page.keyboard.press('Escape')
    page.click('#quit')
    page.click('#pickEvent')
    page.click('#lives')
    page.click('#map-helix')
    page.click('#play')
    page.wait_for_selector('#stock')
    assert page.locator('#domeHud').is_hidden()
    page.screenshot(path=out/'return.png')
    assert not errors,errors
    print('Firefox WebGL 2, Sumo, controls and return to Three Lives passed')
    browser.close()
