"""Cold-load check against a production server. One fresh Chromium context.
Timings include software rendering on headless hosts and are machine specific.
"""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright
import os

notices=Path('public/NOTICE.txt').read_text()
for lib in ['three','ws','@fontsource/barlow','@fontsource/barlow-condensed','@fontsource/orbitron']:
    assert Path('node_modules',lib,'LICENSE').read_text().strip() in notices,lib
print('Third-party notices match installed runtime packages and fonts.')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    p=b.new_page(bypass_csp=True,viewport={'width':1280,'height':800})
    p.set_default_timeout(90000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    p.add_init_script("""localStorage.sound='off'
        window.addEventListener('DOMContentLoaded',()=>{
          new MutationObserver(()=>{
            if(!document.querySelector('#loading').hidden || window.loaded)return
            window.loaded=performance.now()
            document.querySelector('#play').click()
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
              window.firstRide=performance.now()
            }))
          }).observe(document.querySelector('#loading'),{attributes:true})
        })
    """)
    p.goto(os.getenv('GAME_URL','http://localhost:3000'))
    p.wait_for_function('!!window.firstRide')
    stats=p.evaluate("""()=>{
      const items = [...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
        .filter(r=>r.name.startsWith(location.origin))
      return {version:navigator.userAgent.match(/Chrome\\/([.0-9]+)/)?.[1],requests:items.length,
          bodyBytes:items.reduce((n,r)=>n+r.encodedBodySize,0),
          menuMs:Math.round(loaded),firstRideFrameMs:Math.round(firstRide)}
    }""")
    assert p.locator('#hud').is_visible() and stats['requests']>=6
    assert 100000<stats['bodyBytes']<5000000
    assert not errors,errors
    print(stats,flush=True)
    p.keyboard.press('Escape')
    p.click('#quit')
    p.click('#settings')
    p.set_viewport_size({'width':900,'height':650})
    p.wait_for_selector('#testSumo')
    assert p.evaluate("document.querySelector('#testSumo').getBoundingClientRect().bottom<innerHeight")
    b.close()
