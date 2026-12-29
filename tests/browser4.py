"""Exercise cameras, standings, replay controls and reconnect against a built server."""
from playwright.sync_api import sync_playwright
from shutil import which
from pathlib import Path
import os

out=Path('scratch/review')
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    url=os.getenv('GAME_URL','http://localhost:3000')
    page=browser.new_page(bypass_csp=True,viewport={'width':1024,'height':640})
    page.set_default_timeout(90000)
    errors=[]
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""localStorage.quality='low'
        class TestSocket extends WebSocket{
          constructor(url){super(url);window.active=this}
        }
        window.WebSocket=TestSocket
    """)
    page.goto(url)
    page.wait_for_selector('#loading',state='hidden')
    page.click('#settings')
    page.select_option('#sky','night')
    page.click('#close')
    assert page.evaluate("localStorage.lighting==='night'")
    page.click('#settings')
    page.select_option('#skill','2')
    page.click('#close')
    page.click('#select')
    page.click('#mode2')
    page.click('#play')
    page.keyboard.down('w')
    page.keyboard.down('Tab')
    page.wait_for_selector('#board')
    assert page.locator('#board tbody tr').count()==4
    page.screenshot(path=out/'scores.png')
    page.keyboard.up('Tab')
    page.wait_for_function('Number(document.querySelector("#speed").textContent)>0')
    page.keyboard.down('Space')
    page.wait_for_function("document.querySelector('#ride').textContent==='REAR VIEW'")
    page.keyboard.up('Space')
    page.keyboard.down('q')
    page.wait_for_timeout(450)
    page.keyboard.up('q')
    page.keyboard.up('w')
    page.keyboard.press('Escape')
    page.click('#reviewLast')
    page.wait_for_selector('#review')
    page.click('#rate')
    page.click('#follow')
    page.click('#angle')
    page.evaluate("""() => {
       const seek=document.querySelector('#seek')
       seek.value=Number(seek.min)+(seek.max-seek.min)*.6
       seek.dispatchEvent(new Event('input'))
    }""")
    assert page.inner_text('#toggleReplay')=='PLAY'
    assert page.inner_text('#angle')=='HELMET'
    assert 'ORANGE' in page.inner_text('#follow')
    page.screenshot(path=out/'replay.png')
    page.click('#return')
    assert page.locator('#resume').is_visible()
    page.click('#resume')
    page.keyboard.press('Escape')
    page.click('#quit')
    page.click('#select')
    page.click('#mode5')
    page.click('#play')
    page.click('#size2')
    page.click('#fill')
    page.wait_for_function("document.querySelector('#fill').textContent==='Wait for players'")
    page.click('#ready')
    page.wait_for_selector('#hud')
    page.keyboard.down('w')
    page.wait_for_function('Number(document.querySelector("#speed").textContent)>0')
    page.evaluate('window.last=window.active;window.active.close()')
    page.wait_for_function('window.last!==window.active && window.active.readyState===1 && !document.querySelector("dialog").open')
    # The throttle is still held down after the reconnect.
    page.wait_for_function('Number(document.querySelector("#speed").textContent)>0')
    page.reload()
    page.wait_for_selector('#hud')
    page.keyboard.press('Escape')
    page.click('#quit')
    assert page.evaluate("!sessionStorage.reservedSeat")
    assert not errors,errors
    print('Midnight, expert, standings, lookback, replay, pause, online fill, automatic reconnect and reload passed')
    browser.close()
