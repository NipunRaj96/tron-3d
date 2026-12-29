"""Record a silent clip of two portions of a Sumo game from a built server.
Uses virtual time and fixed inputs for clarity. Requires Chromium, Playwright and FFmpeg.
"""
import os, subprocess
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

out=Path('scratch/sumo-clip')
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
    page.evaluate("""()=>{
      let time=1, q=new Map(), id=0
      window.requestAnimationFrame=f=>{q.set(++id,f); return id}
      window.cancelAnimationFrame=i=>q.delete(i)
      for(const name of ['pickEvent','sumo','map-helix','play'])document.querySelector('#'+name).click()
      document.querySelector('#lineup').value='4x2'
      const random=Math.random
      Math.random=()=>59*45363/4294967296
      document.querySelector('#beginSumo').click()
      Math.random=random
      window.current=-151
      window.toTick=target=>{
        while(current<target){
          const delta=Math.min(12,target-current)
          const batch=[...q.values()]
          q.clear()
          time+=delta*1000/60
          for(const f of batch)f(time)
          current+=delta
        }
      }
      toTick(-150)
    }""")
    page.keyboard.down('w')
    enc=subprocess.Popen(['ffmpeg','-nostdin','-loglevel','error','-y','-f','mjpeg','-framerate','24',
        '-i','pipe:0','-an','-c:v','libx264','-threads','2','-crf','16','-preset','veryfast',
        '-pix_fmt','yuv420p','-movflags','+faststart',str(out/'ride.mp4')],stdin=subprocess.PIPE)
    try:
        gas=True
        for shot,start in enumerate([32,1008]):
            for frame in range(120):
                tick=start+round(frame*2.5)
                if gas and tick>=211:
                    page.evaluate('toTick(211)')
                    page.keyboard.up('w')
                    gas=False
                page.evaluate(f'toTick({tick})')
                jpeg=page.screenshot(type='jpeg',quality=94)
                assert len(jpeg)>5000 and not errors,errors
                enc.stdin.write(jpeg)
                if frame%20==0 or frame==119:
                    print('Shot',shot,'frame',frame,page.inner_text('#zoneState'),flush=True)
                    (out/f'{shot}-{frame:03}.jpg').write_bytes(jpeg)
        assert page.inner_text('#stage')=='02'
    finally:
        enc.stdin.close()
        assert enc.wait()==0
        browser.close()
