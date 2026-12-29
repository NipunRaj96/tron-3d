"""Test browser rules, HUD, and performance report flow with virtual frames.
Timing values in this test do not measure hardware performance.
"""
from playwright.sync_api import sync_playwright
from shutil import which
import os,json

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or which("chromium"),args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
    page=browser.new_page(bypass_csp=True,viewport={"width":760,"height":475})
    page.set_default_timeout(90000)
    errors=[]
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('localStorage.quality="low";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading',state='hidden')
    page.evaluate("""() => {
      let time=1, id=0
      const q=new Map()
      window.requestAnimationFrame=f=>{q.set(++id,f);return id}
      window.cancelAnimationFrame=i=>q.delete(i)
      window.advance=n=>{ for(let i=0;i<n;i++){
        const batch=[...q.values()]
        q.clear()
        time+=200
        for(const f of batch)f(time)
      }}
    }""")
    def click(selector):
        page.evaluate('document.querySelector("#'+selector+'").click()')
    click('pickEvent')
    assert page.get_attribute('#lives','aria-pressed')=='true'
    click('classic')
    click('map-helix')
    assert page.get_attribute('#pickEvent','data-event')=='classic'
    click('play')
    page.evaluate("advance(2)")
    assert page.locator('#stock').is_hidden()
    assert 'FIRST TO 3' in page.inner_text('#round')
    click('pause')
    click('quit')
    click('pickEvent')
    assert page.get_attribute('#classic','aria-pressed')=='true'
    click('lives')
    click('map-helix')
    assert page.get_attribute('#pickEvent','data-event')=='lives'
    click('play')
    # Full throttle and full lock runs into its own ribbon.
    page.keyboard.down("a")
    page.keyboard.down("w")
    page.evaluate('advance(14)')
    assert page.inner_text('#blue')=='3'
    for _ in range(40):
        if page.inner_text('#blue')=='2':
            break
        page.evaluate('advance(1)')
    assert page.inner_text('#blue')=='2'
    assert 'RESPAWN' in page.inner_text('#callout')
    page.keyboard.up('a')
    page.keyboard.up('w')
    page.evaluate('advance(15)')
    assert page.inner_text('#stockLabel')=='PROTECTED'
    page.evaluate('advance(6)')
    assert 'YOU' in page.inner_text('#stockLabel')
    click('pause')
    click('quit')
    click('settings')
    click('benchmark')
    page.evaluate('advance(167)')
    assert page.inner_text('#caption').lower()=='4v4 performance'
    assert '1% low' in page.inner_text('#content').lower()
    with page.expect_download() as export:
        click('saveReport')
    report=json.loads(export.value.path().read_text())
    assert report['mode']=='4v4 test' and report['frameCount']==len(report['frameIntervalsMs'])>140
    assert {'track','air','crash'} <= {e['label'] for e in report['events']}
    click('done')
    assert page.locator('#home').is_visible()
    assert not errors,errors
    print("Match formats, respawn HUD and performance report passed")
    browser.close()
