"""Count calls and triangles at fixed points of a real Sumo ride using Vite.
These are rendering workloads, not estimates of hardware frame rate.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
from shutil import which
import os,json
out=Path(os.getenv('RENDER_DIR','scratch/sumo-render'))
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'), args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    p=b.new_page(bypass_csp=True,viewport={'width':1120,'height':700})
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
    p.goto(os.getenv('DEV_URL','http://localhost:5173/'))
    p.wait_for_selector('#loading',state='hidden',timeout=90000)
    p.evaluate("""async()=>{
      const {View}=await import('/src/view.ts')
      const {Game}=await import('/src/sim.ts')
      document.body.innerHTML=''
      const v=new View(), render=v.renderer.render.bind(v.renderer)
      v.renderer.render=()=>{}
      v.uniforms.night.value=1
      const g=new Game(8,true,false,4,277401)
      g.status='race'
      g.bikes[0].bot=true
      window.ride=(tick,scale)=>{
        if(v.scale!==scale){v.scale=scale;v.resize()}
        while(g.tick<tick){g.step();v.draw(g,0,1/60)}
        v.draw(g,0,0)
        render(v.scene,v.camera)
        const {triangles,calls}=v.renderer.info.render
        return {scale,tick,triangles,calls,alive:g.bikes.filter(b=>b.alive).length,dome:g.sumo.index+1}
      }
    }""")
    stats=[]
    for tick in [50,230,236,360,594,1089,1175,1206,1407]:
        for scale in [1,.65]:
            row=p.evaluate('ride(%d,%s)'%(tick,scale))
            assert row['dome']==1+(tick>=1200) and row['alive']==8-(tick>=1200),row
            print(row,flush=True)
            stats.append(row)
            p.screenshot(path=out/('%s-%d.jpg'%(scale,tick)),quality=92)
            assert not errors,errors
    (out/'render.json').write_text(json.dumps(stats,indent=2))
    b.close()
