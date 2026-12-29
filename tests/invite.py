"""Open a private link in a second clean browser context.
Only the guest's WebSocket passes through an ordered variable-delay relay.
"""
import asyncio,os,json,re
from shutil import which
from playwright.async_api import async_playwright
from urllib.parse import urlsplit

async def main():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or which('chromium'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        url=os.getenv('GAME_URL','http://localhost:3000')
        errors=[]
        async def rider():
            page=await browser.new_page(bypass_csp=True,viewport={'width':720,'height':480})
            page.set_default_timeout(90000)
            page.on('pageerror',lambda e:errors.append(str(e)))
            await page.add_init_script("""localStorage.sound='off';localStorage.quality='low';
              Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copied=s}})""")
            return page
        host,guest=await rider(),await rider()
        timers=[]
        states=[]
        def delayed(ws):
            upstream=ws.connect_to_server()
            loop=asyncio.get_running_loop()
            def relay(target,inbound):
                deadline=0
                count=0
                def accept(packet):
                    nonlocal deadline,count
                    if inbound:
                        frame=json.loads(packet)
                        if frame['type']=='state':states.append(frame)
                    # TCP orders messages. Hold and then release bursts of updates.
                    lag=[.035,.090,.160,.052,.046,.100,.045][count%7]
                    deadline=max(deadline+.0001,loop.time()+lag)
                    timers.append(loop.call_at(deadline,target.send,packet))
                    count+=1
                return accept
            ws.on_message(relay(upstream,False))
            upstream.on_message(relay(ws,True))
        await guest.route_web_socket('**/play',delayed)
        await host.goto(url)
        await host.wait_for_selector('#loading',state='hidden')
        for id in ('select','mode5','pickEvent','sumo','map-helix','play','beginSumo','invite'):
            await host.click('#'+id)
        link=await host.evaluate('window.copied')
        assert urlsplit(link).netloc==urlsplit(url).netloc and re.fullmatch(r'room=[A-F0-9]{8}',urlsplit(link).query),link
        await guest.goto(link)
        await guest.wait_for_selector('#ready')
        assert (await guest.inner_text('#caption'))==(await host.inner_text('#caption'))
        await host.click('#fill')
        await guest.wait_for_function("document.querySelector('#content').textContent.includes('6 bots')")
        await guest.click('#ready')
        await host.click('#ready')
        async def second_dome(page):
            await page.wait_for_selector('#domeHud')
            await page.wait_for_function("document.querySelector('#stage').textContent==='01'")
            await page.wait_for_function("document.querySelector('#stage').textContent==='02'")
            await page.wait_for_function("document.querySelector('#callout').textContent.includes('WATCHING')")
            return await page.inner_text('#riders')
        totals=await asyncio.gather(second_dome(host),second_dome(guest))
        assert totals[0]==totals[1] and totals[0].split()[0] in ('2','3','4','5','6')
        assert all(not b['alive'] for b in next(s for s in states if s['tick']==1200)['bikes'][:2])
        assert not errors,errors
        print('Fresh invite, two isolated clients, 35–160 ms simulated one-way delays and matching second dome passed',totals)
        for timer in timers:timer.cancel()
        await browser.close()

asyncio.run(main())
