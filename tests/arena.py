"""Render the actual Three.js scene in development. Requires npm run dev and Chromium.

Uses deterministic ride inputs plus a synthetic eight-death render fixture.
Rendering skipped between captures. This test does not measure frame times.
"""
import os
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

out = Path("scratch/arena")
out.mkdir(parents=True, exist_ok=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
        args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page = browser.new_page(bypass_csp=True,viewport={'width':1280,'height':800})
    errors = []
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("console",lambda m: errors.append(m.text) if m.type=="error" else None)
    page.goto(os.getenv('DEV_URL','http://localhost:5173/'))
    page.wait_for_selector('#loading',state='hidden',timeout=90000)
    page.evaluate("""async()=>{
        const {View}=await import('/src/view.ts')
        const {Game, surface}=await import('/src/sim.ts')
        document.body.innerHTML=''
        const v=new View(), render=v.renderer.render.bind(v.renderer)
        v.uniforms.night.value=1
        v.renderer.render=()=>{}
        const measure=g=>{
            render(v.scene,v.camera)
            const bike=g.bikes[0]
            const {calls,triangles}=v.renderer.info.render
            return {calls,triangles,air:bike.air,wall:bike.n.y<.71,
                    clearance:surface(v.camera.position,bike.p.clone()),
                    trails:v.bikes.filter(b=>b.trail.geometry.drawRange.count>0).length,
                    alive:g.bikes.filter(b=>b.alive).length}
        }
        window.ride=(count,n,turn,first)=>{
            const g=new Game(count,true,true)
            g.status='race'
            v.reset=true
            v.first=first
            for(let i=1;i<=n;i++){
                g.bikes[0].keys=1 | (i>=turn && i<turn+36?8:0)
                g.step()
                if(i>n-55)v.draw(g,0,1/60)
            }
            return measure(g)
        }
        const g=new Game(8,false,true)
        window.burst=stage=>{
            if(stage===0){
                v.reset=true
                v.first=false
                g.status='race'
                g.tick=240
                for(const b of g.bikes){
                    const i=b.id
                    b.p.set(-24+(i===0?0:8+6*(i%4)),-14,i===0?0:(i%2?1:-1)*(2+i))
                    b.d.set(1,0,0)
                    for(let j=0;j<120;j++){
                        const p=b.p.clone()
                        p.x-=1.2+(119-j)*.2
                        if(i)p.z+=Math.sin(j*.045)*(i%2?2:-2)
                        b.trail.push({p,n:b.n.clone(),t:2+j*2})
                    }
                }
                v.draw(g,0,1/60)
            }else{
                for(const b of g.bikes)b.alive=false
                for(let i=0;i<(stage===1?10:85);i++)v.draw(g,0,1/60)
            }
            return measure(g)
        }
    }""")
    def capture(name, script):
        stats = page.evaluate(script)
        print(name, stats,flush=True)
        assert stats['clearance']>0,stats
        page.screenshot(path=out/(name+'.png'))
        assert not errors,errors
        return stats

    for first in ('false','true'):
        key='helmet' if first=='true' else 'chase'
        assert capture(key+'-bank','ride(1,191,147,'+first+')')['wall']
        assert capture(key+'-flight','ride(1,251,999,'+first+')')['air']
        assert not capture(key+'-return','ride(1,385,999,'+first+')')['air']
    race=capture('pack','ride(8,197,999,false)')
    assert race['trails']==race['alive']==8
    start=capture('position','burst(0)')
    crash=capture('crash','burst(1)')
    clear=capture('clear','burst(2)')
    assert start['alive']==start['trails']==crash['trails']==8 and crash['alive']==0
    assert crash['triangles']>=clear['triangles']+896*8 and crash['calls']==clear['calls']+2
    browser.close()
