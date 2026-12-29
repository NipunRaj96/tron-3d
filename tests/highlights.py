"""Capture three original gameplay sequences at fixed time steps from npm run dev.
Requires Python Playwright, Chromium and FFmpeg with libx264.
No audio, HUD, camera overrides or changes to bike physics. Export speed is unrelated to GPU performance.
"""
import base64
import os
import subprocess
from shutil import which
from pathlib import Path
from playwright.sync_api import sync_playwright

out=Path("scratch/footage")
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(bypass_csp=True,viewport={'width':1024,'height':576})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.goto(os.getenv('DEV_URL','http://localhost:5173/'))
    page.wait_for_selector('#loading',state='hidden',timeout=90000)
    page.evaluate("""async()=>{
        const {View}=await import('/src/view.ts')
        const {Game}=await import('/src/sim.ts')
        document.body.innerHTML=''
        const view=new View()
        const r=view.renderer,draw=r.render.bind(r)
        let game, shot, current
        function step(show){
            current++
            game.bikes[0].keys=1 | (shot===0 && current>=147 && current<183 ? 8:0)
            game.step()
            r.render=show?draw:()=>{}
            view.draw(game,0,1/60)
        }
        window.begin=(i,first)=>{
            shot=i
            game=new Game(i===2?8:1,true,true)
            game.status='race'
            view.reset=true
            view.uniforms.night.value=i===0?0:1
            current=0
            while(current<first-2)step(false)
        }
        window.capture=()=>{
            step(false)
            step(true)
            const bytes=r.domElement.toDataURL('image/jpeg',.956)
            return bytes.split(',')[1]
        }
    }""")
    encode=subprocess.Popen(['ffmpeg','-nostdin','-loglevel','error','-y','-f','mjpeg','-framerate','30',
        '-i','pipe:0','-an','-c:v','libx264','-threads','2','-crf','16','-preset','veryfast',
        '-pix_fmt','yuv420p','-movflags','+faststart',str(out/'ride.mp4')],stdin=subprocess.PIPE)
    try:
        for shot,(start,frames) in enumerate([(110,78),(150,126),(156,96)]):
            page.evaluate(f"begin({shot},{start})")
            for i in range(frames):
                jpeg=base64.b64decode(page.evaluate("capture()"))
                assert len(jpeg)>5000 and not errors,errors
                encode.stdin.write(jpeg)
                if i%15==0 or i==frames-1:
                    print('Shot',shot,'frame',i+1,'of',frames,flush=True)
                    (out/f'shot{shot}-{i:03}.jpg').write_bytes(jpeg)
    finally:
        encode.stdin.close()
        assert encode.wait()==0
        browser.close()
