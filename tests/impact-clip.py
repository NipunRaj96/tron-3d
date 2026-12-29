"""Record a silent clip of two portions of the seeded Sumo test on the real controls from a built server.
Uses virtual time and fixed inputs for clarity. Requires Chromium, Playwright and FFmpeg.
"""
import os, subprocess,json
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

# Replay every key change from a Standard pilot through the keyboard handlers.
keys=json.loads(subprocess.check_output(['node','--input-type=module','-e','''
 import {Game} from './src/sim.ts'
 import {SUMO_TEST_SEED} from './src/performance.ts'
 const g=new Game(8,true,false,4,SUMO_TEST_SEED)
 g.bikes[0].bot=true
 g.status='race'
 const changes=[]
 let prior=0
 for(let i=0;i<1350;i++){
   g.step()
   const mask=g.bikes[0].keys
   if(mask!==prior)changes.push([i,mask])
   prior=mask
 }
 console.log(JSON.stringify({seed:SUMO_TEST_SEED,changes}))
''']))
out=Path('scratch/impact-clip')
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(bypass_csp=True,viewport={'width':960,'height':600})
    page.set_default_timeout(120000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.add_init_script('localStorage.quality="high";localStorage.lighting="night";localStorage.sound="off"')
    page.goto(os.getenv('GAME_URL','http://localhost:3000'))
    page.wait_for_selector('#loading',state='hidden')
    page.evaluate("""({seed,changes})=>{
      let time=1, q=new Map(), id=0
      window.requestAnimationFrame=f=>{q.set(++id,f); return id}
      window.cancelAnimationFrame=i=>q.delete(i)
      for(const name of ['pickEvent','sumo','map-helix','play'])document.querySelector('#'+name).click()
      document.querySelector('#lineup').value='4x2'
      const random=Math.random
      Math.random=()=>seed/4294967296
      document.querySelector('#beginSumo').click()
      Math.random=random
      window.current=-150
      const codes=['KeyW','KeyS','KeyA','KeyD','ShiftLeft']
      let active=0
      window.toTick=target=>{
        while(current<target){
          if(changes[0] && changes[0][0]===current){
            const keys=changes.shift()[1]
            codes.forEach((code,i)=>{
              const bit=1<<i
              if((active^keys)&bit)window.dispatchEvent(new KeyboardEvent(keys&bit?'keydown':'keyup',{code}))
            })
            active=keys
          }
          const delta=Math.min(12,target-current,changes.length?changes[0][0]-current:12)
          const batch=[...q.values()]
          q.clear()
          time+=delta*1000/60
          for(const f of batch)f(time)
          current+=delta
        }
      }
      toTick(-149)
    }""",keys)
    enc=subprocess.Popen(['ffmpeg','-nostdin','-loglevel','error','-y','-f','mjpeg','-framerate','24',
        '-i','pipe:0','-an','-c:v','libx264','-threads','2','-crf','16','-preset','veryfast',
        '-pix_fmt','yuv420p','-movflags','+faststart',str(out/'ride.mp4')],stdin=subprocess.PIPE)
    try:
        for shot,start in enumerate([69,1020]):
            for frame in range(120):
                tick=start+round(frame*2.5)
                page.evaluate(f'toTick({tick})')
                jpeg=page.screenshot(type='jpeg',quality=94)
                assert len(jpeg)>5000 and not errors,errors
                enc.stdin.write(jpeg)
                if frame%20==0 or frame==119:
                    print('Shot',shot,'frame',frame,page.inner_text('#zoneState'),flush=True)
                    (out/f'{shot}-{frame:03}.jpg').write_bytes(jpeg)
        assert page.inner_text('#stage')=='02' and page.inner_text('#riders')=='7 / 8'
    finally:
        enc.stdin.close()
        assert enc.wait()==0
        browser.close()
