"""Drive the home screen and local matches in the production or offline build."""
import os
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

out = Path(os.getenv('CAPTURES','scratch/colours'))
out.mkdir(exist_ok=True, parents=True)
offline = bool(os.getenv('PORTABLE'))
url = os.getenv('GAME_URL','http://localhost:3000')
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page(bypass_csp=True,viewport={'width':1152,'height':720},device_scale_factor=float(os.getenv('DPR','1')))
    page.set_default_timeout(100000)
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="high";localStorage.lighting="night";localStorage.sound="off"')
    if offline:
        url='http://localhost/offline'
        page.context.set_offline(True)
        page.route('**/*',lambda r:r.fulfill(path='Tron-3D-v012-offline.html',content_type='text/html') if r.request.url==url else r.abort())
    def shot(name):
        page.mouse.move(850,60)
        page.screenshot(path=out/(name+'.jpg'),quality=94)
        print(name,flush=True)
        assert not errors,errors
    def selected(name):
        assert page.text_content('#paintName')==name
        assert page.locator("#swatches [aria-pressed=true]").get_attribute('aria-label')==name
    def click(id):
        page.evaluate('id=>document.getElementById(id).click()',id)
    def play(mode):
        click('pickEvent')
        click(mode)
        if mode == 'ctf': click('map-helix')
        assert page.get_attribute('#pickEvent','data-event')==mode
        click('play')
        page.evaluate('advance(4)')
        assert page.is_visible('#hud')
        assert page.locator('#hud').evaluate("e=>e.style.getPropertyValue('--team')")=='#a151ff'
        assert page.get_attribute('#blue','title')=='Violet' and page.get_attribute('#orange','title')=='Orange'
    page.goto(url)
    page.wait_for_selector('#loading',state='hidden')
    assert page.locator('#swatches button').count()==9
    selected('Cyan')
    page.click('#swatches [title=Violet]')
    selected('Violet')
    shot('violet')
    page.click('#inspect')
    shot('studio')
    page.reload()
    page.wait_for_selector('#loading',state='hidden')
    selected('Violet')
    print('Remembered preference after reload',flush=True)
    if not offline:
        page.click('#select')
        page.click('#mode4')
        assert page.is_hidden('#bikePaint') and page.is_visible('#matchPaint')
        assert 'Blue' in page.text_content('#matchPaint') and 'Red' in page.text_content('#matchPaint')
        shot('online')
    page.click('#select')
    page.click('#mode3')
    selected('Violet')
    page.evaluate("""()=>{
      let q=new Map(),id=0,time=1
      window.requestAnimationFrame=f=>{q.set(++id,f);return id}
      window.cancelAnimationFrame=i=>q.delete(i)
      window.advance=n=>{for(let i=0;i<n;i++){
        const fs=[...q.values()]
        q.clear()
        time+=200
        for(const f of fs)f(time)
      }}
    }""")
    play('race')
    page.keyboard.down('w')
    page.keyboard.down('Shift')
    page.evaluate('advance(13)')
    shot('circuit')
    page.keyboard.up('Shift')
    page.keyboard.up('w')
    page.keyboard.down('Tab')
    assert 'VIOLET' in page.inner_text('#board') and 'ORANGE' in page.inner_text('#board')
    page.keyboard.up('Tab')
    page.keyboard.press('Escape')
    click('reviewLast')
    click('follow')
    click('follow')
    assert 'VIOLET' in page.inner_text('#follow')
    click('return')
    click('quit')
    play('ctf')
    shot('flags')
    click('pause')
    click('quit')
    click('pickEvent')
    click('sumo')
    click('map-helix')
    click('play')
    page.evaluate("""()=>{const e=document.querySelector('#lineup');e.value='8x1';e.dispatchEvent(new Event('change'))}""")
    colours=page.locator('#diagram path').evaluate_all("rows=>rows.map(p=>p.getAttribute('fill'))")
    assert colours[0]=='#a151ff' and len(set(colours))==8
    click('close')
    assert not errors,errors
    print('Picker, 4v4, replay, flag colours and eight team Sumo passed',flush=True)
    browser.close()
