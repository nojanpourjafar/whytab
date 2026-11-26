import asyncio, json, subprocess, sys, tempfile, time, pathlib
from playwright.async_api import async_playwright
EXT = '/home/claude/whytab/extension'
OUT = pathlib.Path('/home/claude/whytab/test/shots'); OUT.mkdir(exist_ok=True)
results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f'  -> {detail}' if detail and not ok else ''))

async def launch(p, profile, extra=()):
    return await p.chromium.launch_persistent_context(profile, channel='chromium', headless=True, viewport={'width': 1100, 'height': 720},
        args=[*extra, f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--host-resolver-rules=MAP * 127.0.0.1:8443', '--ignore-certificate-errors'])

async def worker(ctx):
    sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
    return sw, sw.url.split('/')[2]

async def main():
    srv = subprocess.Popen([sys.executable, 'server.py'], cwd='/home/claude/whytab/test'); time.sleep(1)
    profile = tempfile.mkdtemp()
    try:
        async with async_playwright() as p:
            ctx = await launch(p, profile)
            sw, ext_id = await worker(ctx)
            ui = await ctx.new_page(); await ui.goto(f'chrome-extension://{ext_id}/popup.html')
            ask = lambda msg: ui.evaluate('m => chrome.runtime.sendMessage(m)', msg)
            async def rec_for(url_part):
                s = await ask({'type': 'whytab:get'})
                return next((t for t in s['tabs'] if url_part in t['url']), None), s

            # 1. a search
            g = await ctx.new_page(); await g.goto('https://www.google.com/search?q=quiet+keyboard+for+dorm'); await g.wait_for_timeout(400)
            r, s = await rec_for('google.com/search')
            check('search page recorded as a search', r and r['origin']['type'] == 'search' and r['origin']['query'] == 'quiet keyboard for dorm', json.dumps(r and r['origin']))
            trail = s['trails'].get(r['trailId']) if r else None
            check('search starts a trail named after the query', trail and trail['kind'] == 'search' and trail['label'] == 'quiet keyboard for dorm', json.dumps(trail))

            # 2. link that opens a new tab
            async with ctx.expect_page() as newp:
                await g.click('#r1')
            rt = await newp.value; await rt.wait_for_load_state(); await rt.wait_for_timeout(500)
            r2, s = await rec_for('rtings.test/keyboard')
            o = r2 and r2['origin']
            check('new tab remembers the link text', o and o.get('linkText', '').startswith('Keychron Q1 review'), json.dumps(o))
            check('new tab remembers the page it came from', o and o['type'] == 'link' and o.get('newTab') and 'google.com/search' in o.get('fromUrl', ''), json.dumps(o))
            check('new tab joins the search trail', r2 and r2['trailId'] == r['trailId'])

            # 3. in-tab navigation
            await rt.click('#next'); await rt.wait_for_load_state(); await rt.wait_for_timeout(500)
            r3, s = await rec_for('switch-comparison-chart')
            check('in-tab click updates the origin', r3 and r3['origin'].get('linkText') == 'Switch comparison chart' and 'keychron-q1' in r3['origin'].get('fromUrl', ''), json.dumps(r3 and r3['origin']))
            check('in-tab click keeps the hop and the trail', r3 and len(r3['hops']) == 1 and r3['trailId'] == r['trailId'] and r3['opened'].get('linkText', '').startswith('Keychron'), json.dumps(r3 and r3['hops']))

            # 4. generic "Read more" link resolves to its heading; background tab via ctrl+click
            await g.bring_to_front()
            async with ctx.expect_page() as bgp:
                await g.click('#r3', modifiers=['Control'])
            bg = await bgp.value; await bg.wait_for_load_state(); await bg.wait_for_timeout(500)
            r4, s = await rec_for('theverge.test')
            check('generic link text is replaced by its heading', r4 and r4['origin'].get('linkText') == 'The 7 best silent keyboards of 2026', json.dumps(r4 and r4['origin']))

            # 5. whisper when coming back to an old tab
            await ask({'type': 'whytab:settings', 'settings': {'staleHours': 0.0003}})  # ~1 second
            await g.bring_to_front(); await g.wait_for_timeout(1600)
            await rt.bring_to_front(); await rt.wait_for_timeout(1500)
            txt = await rt.evaluate("() => { const h = document.querySelector('whytab-whisper'); return h ? h.shadowRoot.querySelector('.why').textContent : null }")
            check('whisper appears on return to an old tab', bool(txt) and 'Switch comparison chart' in txt, str(txt))
            await rt.screenshot(path=str(OUT / 'whisper.png'))
            await rt.evaluate("() => document.querySelector('whytab-whisper').shadowRoot.querySelector('.keep').click()"); await rt.wait_for_timeout(500)
            check('Keep tab dismisses the whisper', await rt.evaluate("() => !document.querySelector('whytab-whisper')"))
            await ask({'type': 'whytab:settings', 'settings': {'staleHours': 12}})

            # 6. note
            await ask({'type': 'whytab:note', 'tabId': r3['tabId'], 'note': 'compare before Friday'})
            r3b, _ = await rec_for('switch-comparison-chart'); check('note is stored', r3b['note'] == 'compare before Friday')

            # 7. real popup render, light + dark
            for scheme in ('light', 'dark'):
                pop = await ctx.new_page(); await pop.emulate_media(color_scheme=scheme); await pop.set_viewport_size({'width': 392, 'height': 600})
                await pop.goto(f'chrome-extension://{ext_id}/popup.html?tab={r3["tabId"]}'); await pop.wait_for_timeout(1600)
                if scheme == 'light':
                    why = await pop.inner_text('#wt-why'); check('popup sentence reads correctly', 'by clicking' in why and 'Switch comparison chart' in why, why)
                    stations = await pop.locator('.wt-st').count(); check('popup draws the route', stations >= 3, str(stations))
                    font = await pop.evaluate("() => document.fonts.check('16px Overpass')"); check('bundled font loads', font)
                await pop.screenshot(path=str(OUT / f'popup-{scheme}.png'), full_page=True); await pop.close()

            # 8. shelve + reopen
            before = len(ctx.pages)
            res = await ask({'type': 'whytab:shelve', 'trailId': r['trailId']}); await ui.wait_for_timeout(700)
            s = await ask({'type': 'whytab:get'})
            check('shelving closes the trail’s tabs', res['count'] == 3 and len(ctx.pages) == before - 3 and len(s['shelf']) == 1, f"{res} pages {before}->{len(ctx.pages)}")
            res2 = await ask({'type': 'whytab:reopen', 'shelfId': res['shelfId']}); await ui.wait_for_timeout(1500)
            r5, s = await rec_for('switch-comparison-chart')
            check('reopening restores tabs with their story', res2['count'] == 3 and r5 and r5['origin'].get('linkText') == 'Switch comparison chart' and r5['note'] == 'compare before Friday' and len(s['shelf']) == 0, json.dumps(r5 and r5['origin']))

            # 9. typed address in an existing tab starts over
            await bg.close(); t = await ctx.new_page(); await t.goto('https://docs.example.test/getting-started'); await t.wait_for_timeout(400)
            r6, s = await rec_for('docs.example.test'); check('typed address recorded as typed with its own trail', r6 and r6['origin']['type'] == 'typed' and s['trails'][r6['trailId']]['kind'] == 'direct', json.dumps(r6 and r6['origin']))

            # 10. survive a browser restart (tab ids change): story re-adopted by URL
            await ctx.close()
            ctx = await launch(p, profile, ['--restore-last-session']); sw, ext_id = await worker(ctx)
            await asyncio.sleep(2.5)
            print('   restored pages:', [pg.url[:60] for pg in ctx.pages])
            ui = await ctx.new_page(); await ui.goto(f'chrome-extension://{ext_id}/popup.html')
            s = await ui.evaluate("() => chrome.runtime.sendMessage({type:'whytab:get'})")
            r7 = next((t for t in s['tabs'] if 'switch-comparison-chart' in t['url']), None)
            check('story survives a browser restart', r7 and r7['origin'].get('linkText') == 'Switch comparison chart' and r7['note'] == 'compare before Friday', json.dumps(r7 and r7['origin']))
            errs = await sw.evaluate('() => 1')
            await ctx.close()
    finally:
        srv.terminate()
    print(f'\n{sum(results)}/{len(results)} checks passed'); sys.exit(0 if all(results) else 1)
asyncio.run(main())
