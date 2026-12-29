"""Exercise the benchmark UI at synthetic frame intervals. Do not use these timings for device comparisons."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from shutil import which
import os,json

out=Path('scratch/bench')
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(bypass_csp=True,viewport={'width':900,'height':650})
    page.set_default_timeout(100000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="low";localStorage.lighting="night";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading',state='hidden')
    page.click('#settings')
    page.screenshot(path=out/'settings.png')
    page.evaluate("""()=>{
        let q=new Map(),id=0,time=1
        window.requestAnimationFrame=f=>{q.set(++id,f);return id}
        window.cancelAnimationFrame=i=>q.delete(i)
        window.advance=n=>{
          for(let i=0;i<n;i++) {
            time+=200
            const callbacks=Array.from(q.values())
            q.clear()
            callbacks.forEach(cb=>cb(time))
            const warning=document.querySelector('#approach i:not([hidden])')
            if(warning){
              if(getComputedStyle(warning).backgroundColor!=='rgba(0, 0, 0, 0)') throw Error('Warning covered by background')
              window.warned=true
            }
          }
        }
    }""")
    def click(id):
        page.evaluate("document.getElementById('%s').click()"%id)
    for n in range(2):
        if n:
            click('options')
            page.evaluate("""()=>{const e=document.querySelector('#preset');e.value='auto';e.dispatchEvent(new Event('change'))}""")
        click('testSumo')
        page.evaluate('advance(18)')
        assert page.inner_text('#stage')=='01'
        assert 'SUMO TEST' in page.inner_text('#hint')
        for _ in range(10):page.evaluate('advance(10)')
        assert page.inner_text('#stage')=='02'
        assert page.inner_text('#riders')=='7 / 8'
        assert page.evaluate('window.warned')
        for _ in range(5):page.evaluate('advance(10)')
        assert 'Sumo performance'==page.text_content('#caption')
        assert page.locator('.trace rect').count()>=60
        if n: assert 'Previous · Performance' in page.inner_text('.lastTest')
        page.screenshot(path=out/f'report{n}.png')
        with page.expect_download() as exported:click('saveReport')
        data=json.loads(exported.value.path().read_text())
        assert data['mode']=='Sumo test' and data['rules']=='Sumo' and data['teams']==4
        assert data['frameCount']==len(data['frameIntervalsMs'])>140
        assert data['graphics']==('auto' if n else 'low') and data['browser']=='Chromium'
        assert {'impact','dome 1','dome 2','crash'} <= {e['label'] for e in data['events']}
        print('Sumo trial, approach warnings and JSON export passed',data['graphics'],flush=True)
    click('repeat')
    page.evaluate('advance(18)')
    assert page.inner_text('#stage')=='01'
    page.keyboard.press('Escape')
    assert page.locator('#home').is_visible() and page.locator('#hud').is_hidden()
    for button, rules, marker in [('testRace','Circuit Rush','gate 1'),('testCtf','Capture the Flag','flag taken')]:
        click('settings')
        click(button)
        page.evaluate('advance(18)')
        assert rules.upper()+' TEST' in page.inner_text('#hint')
        for _ in range(15):page.evaluate('advance(10)')
        assert page.locator('.lastTest').count()==0
        with page.expect_download() as exported:click('saveReport')
        data=json.loads(exported.value.path().read_text())
        assert data['rules']==rules and data['mode']==rules+' test' and data['teams']==2
        assert any(marker in e['label'] for e in data['events']),data['events']
        click('repeat')
        page.evaluate('advance(18)')
        assert rules.upper()+' TEST' in page.inner_text('#hint')
        page.keyboard.press('Escape')
        print(rules,'separate comparison, repeat, JSON export and events passed',flush=True)
    assert not errors,errors
    browser.close()
