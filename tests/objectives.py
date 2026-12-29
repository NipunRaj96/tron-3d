"""Play both new formats through the actual buttons and input handlers.
Match control events to exact physics ticks, independent of host GPU speed.
"""
import os,subprocess,json
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

out=Path(os.getenv('CAPTURES','scratch/objective-check'))
out.mkdir(exist_ok=True,parents=True)
def controls(kind,n):
    return json.loads(subprocess.check_output(['node','--input-type=module','-e',"""
      import {Game} from './src/sim.ts'
      const g=new Game(+process.argv[2],true,false,0,17,process.argv[1])
      g.status='race'
      g.bikes[0].bot=true
      let prior=0,events=[],carry=0
      for(let i=0;i<3000;i++){
        g.step()
        if(!carry&&g.objective.kind==='ctf'&&g.objective.flags[1].rider===0)carry=g.tick
        if(prior!==g.bikes[0].keys){prior=g.bikes[0].keys;events.push([i,prior])}
      }
      console.log(JSON.stringify({events,carry}))
    """,kind,str(n)]))

def run():
 with sync_playwright() as pw:
    fox=os.getenv('ENGINE')=='firefox'
    if fox:
        b=pw.firefox.launch(headless=False,firefox_user_prefs={'webgl.force-enabled':True})
    else:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=b.new_page(bypass_csp=True,viewport={'width':1152,'height':720})
    page.set_default_timeout(100000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="high";localStorage.lighting="night";localStorage.sound="off";localStorage.skill="1"')
    url=os.getenv('GAME_URL','http://localhost:3000')
    if os.getenv('PORTABLE'):
        url='http://localhost/offline'
        page.context.set_offline(True)
        page.route('**/*',lambda req:req.fulfill(path='Tron-3D-v012-offline.html',content_type='text/html') if req.request.url==url else req.abort())
    page.goto(url)
    page.wait_for_selector('#loading',state='hidden')
    def shot(name):
        page.screenshot(path=out/(name+'.jpg'),quality=94)
        print(name,page.text_content('#round'),page.text_content('#target'),page.text_content('#callout'),flush=True)
        assert not errors,errors
    def click(id):page.evaluate("document.getElementById('%s').click()"%id)
    page.click('#select')
    page.click('#mode3')
    page.click('#pickEvent')
    page.click('#race')
    assert page.get_attribute('#pickEvent','data-event')=='race'
    page.mouse.move(800,600)
    page.wait_for_timeout(350)
    shot('home')
    page.evaluate("""()=>{
      let q=new Map(),id=0,time=1,mask=0,now=0,events=[]
      const codes=['KeyW','KeyS','KeyA','KeyD','ShiftLeft']
      window.requestAnimationFrame=f=>{q.set(++id,f);return id}
      window.cancelAnimationFrame=i=>q.delete(i)
      window.toTick=t=>{
        while(now<t){
          if(events.length&&events[0][0]===now){
            const next=events.shift()[1]
            for(let i=0;i<5;i++)if((mask^next)&(1<<i))
              window.dispatchEvent(new KeyboardEvent(next&(1<<i)?'keydown':'keyup',{code:codes[i]}))
            mask=next
          }
          const step=Math.min(12,t-now,events.length?events[0][0]-now:12)
          if(step<=0)throw Error('Invalid key sequence')
          const fs=[...q.values()]
          q.clear()
          time+=1000*step/60
          for(const f of fs)f(time)
          now+=step
        }
      }
      window.go=data=>{
        mask=0;events=data;now=-150
        document.querySelector('#play').click()
        toTick(-149)
      }
    }""")
    def tick(t,name):
        page.evaluate(f'toTick({t})')
        shot(name)
    page.evaluate('go',controls('race',8)['events'])
    tick(0,'grid')
    tick(36,'race')
    tick(80,'approach')
    page.keyboard.press('Tab')
    page.keyboard.down('Tab')
    assert 'GATES' in page.inner_text('#board')
    page.keyboard.up('Tab')
    page.keyboard.press('c')
    tick(108,'helmet')
    page.keyboard.press('c')
    tick(198,'barrier')
    page.keyboard.press('Escape')
    click('restart')
    assert page.locator('#objectiveHud').is_visible()
    click('pause')
    click('quit')
    click('pickEvent')
    assert page.get_attribute('#race','aria-pressed')=='true'
    click('ctf')
    click('map-helix')
    # Follow the pilot up to its first flag, whatever the handling is tuned to.
    click('select')
    click('mode2')
    ctf=controls('ctf',4)
    page.evaluate('go',ctf['events'])
    tick(4,'base')
    tick(180,'attack')
    tick(ctf['carry']-12,'near')
    tick(ctf['carry'],'pick')
    tick(ctf['carry']+24,'carriers')
    if not fox:
        assert 'BRING FLAG HOME' in page.text_content('#target') or 'CARRYING' in page.text_content('#target')
    page.keyboard.down('Tab')
    assert 'CAPS' in page.inner_text('#board')
    page.keyboard.up('Tab')
    page.keyboard.press('Escape')
    click('reviewLast')
    assert page.locator('#review').is_visible()
    click('return')
    click('quit')
    click('pickEvent')
    assert page.get_attribute('#ctf','aria-pressed')=='true'
    click('classic')
    click('map-helix')
    click('play')
    assert page.locator('#objectiveHud').is_hidden()
    assert not errors,errors
    print('Circuit Rush, flags, HUD, control sequence, restart, replay and exit passed')
    b.close()

if __name__=='__main__':run()
