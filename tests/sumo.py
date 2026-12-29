"""Exercise Sumo setup, approach, deadline, replay and a return to Three Lives.
Run with GAME_URL pointing at a built server. Virtual time is for screenshots only.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
from shutil import which
import os

out=Path('scratch/sumo')
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(bypass_csp=True,viewport={'width':1152,'height':720})
    page.set_default_timeout(100000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="high";localStorage.lighting="night";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading', state='hidden')
    page.click('#pickEvent')
    page.click('#sumo')
    page.click('#map-helix')
    page.screenshot(path=out/'home.png')
    page.click('#play')
    page.select_option('#lineup','4x2')
    page.screenshot(path=out/'setup.png')
    page.evaluate("""()=>{
        let q=new Map(),id=0,time=10
        window.requestAnimationFrame=f=>{q.set(++id,f);return id}
        window.cancelAnimationFrame=i=>q.delete(i)
        window.advance=n=>{for(let i=0;i<n;i++){
            let batch=[...q.values()];q.clear()
            time+=200
            for(let f of batch)f(time)
        }}
        const original=Math.random
        Math.random=()=>47*45363/4294967296
        document.querySelector('#beginSumo').click()
        Math.random=original
    }""")
    def shot(label,n):
        page.evaluate(f'advance({n})')
        page.screenshot(path=out/(label+'.png'))
        print(label,page.inner_text('#domeHud'),flush=True)
        assert not errors,errors
    page.keyboard.down('w')
    shot('start',15)
    assert page.inner_text('#stage')=='01' and 'OUTSIDE' in page.inner_text('#zoneState')
    shot('approach',4)
    for _ in range(20):
        if 'INSIDE' in page.inner_text('#zoneState'):
            break
        page.evaluate('advance(1)')
    shot('inside',0)
    assert 'INSIDE' in page.inner_text('#zoneState')
    page.keyboard.up('w')
    shot('scramble',9)
    page.keyboard.press('c')
    shot('helmet',2)
    page.keyboard.press('c')

    # Ride out of the dome and stay out.
    page.keyboard.down('w')
    for _ in range(90):
        if page.locator('#domeHud.urgent').count():
            break
        page.evaluate('advance(1)')
    shot('warning',0)
    assert page.locator('#domeHud.urgent').count()==1
    for _ in range(20):
        if page.inner_text('#stage')=='02':
            break
        page.evaluate('advance(1)')
    page.keyboard.up('w')
    shot('next',1)
    assert page.inner_text('#stage')=='02' and '65 M' in page.inner_text('#zoneSize')
    assert 'ELIMINATED' in page.inner_text('#zoneState')
    shot('spectate',4)
    assert 'WATCHING' in page.inner_text('#callout')
    page.keyboard.press('Escape')
    page.evaluate("document.querySelector('#reviewLast').click()")
    page.evaluate("""()=>{const s=document.querySelector('#seek'); s.value=s.min;s.dispatchEvent(new Event('input'))}""")
    page.screenshot(path=out/'review.png')
    page.evaluate("""()=>{for(const name of ['return','quit','pickEvent','lives','map-helix','play'])document.getElementById(name).click();advance(2)}""")
    assert page.locator('#domeHud').is_hidden() and page.locator('#stock').is_visible()
    assert not errors,errors
    print('Sumo controls, safe entry, countdown warning, relocation, replay and mode switch passed')
    browser.close()
