"""Run with Python Playwright and Chromium. All routing is simulated locally."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os, threading
from playwright.sync_api import sync_playwright, expect

os.chdir(Path(__file__).resolve().parent.parent)
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None)
    context = browser.new_context(viewport={'width':390,'height':900},
        geolocation={'latitude':13.3582,'longitude':77.998},permissions=['geolocation'])
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('pageerror',lambda e: print(e.stack))
    q=page.locator
    page.goto(url+'#hikes')
    expect(q('#hCards article')).to_have_count(8)
    page.evaluate('navigator.serviceWorker.ready.then(()=>true)')
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    assert q('#hCards [data-h=ride]').count()==4
    assert 'Cradle' not in q('#hCards').inner_text()
    q('[data-h=hoodi]').click()
    expect(q('#hBase')).to_have_text('Hoodi Circle')
    q('[data-h=settings]').click()
    q('#orsWorker').fill('https://test.invalid')
    q('[data-tab=hikes]').click()
    page.evaluate("""() => {
        window.calls=[];
        const real=window.fetch;
        window.fetch=async (u,o)=>{
            if(u!=='https://test.invalid/route')return real(u,o);
            const {from,to,details}=JSON.parse(o.body);
            calls.push([from,to,details]);
            return new Response(JSON.stringify({details_version:1,distance_km:calls.length===1?50:60,
              duration_min:60,geometry:[from,to],steps:[{instruction:'Go straight',distance_m:20,duration_s:30}]}));
        };
    }""")
    q('#hQuery').fill('Kaiwara')
    q('[data-h=ride]').click()
    expect(q('.h-plan')).to_contain_text('5h 30m total · 110 road km')
    calls=page.evaluate('calls')
    assert calls==[[[77.71518,12.99189],[77.9980025,13.3581859],True],
                   [[77.9980025,13.3581859],[77.71518,12.99189],True]]
    q('.h-road summary').first.click()
    q('.route-turn-list summary').first.click()
    q('.route-turn-leg summary').first.click()
    expect(q('.route-turn-content').first).to_contain_text('Go straight')
    with page.expect_download() as d:
        q('.route-export-gpx').click()
    assert d.value.path().read_text().count('<trkseg>')==2
    q('#hLimits summary').click()
    q('#hKm').fill('100')
    expect(q('#hCards article')).to_have_count(0)
    q('#hKm').fill('110')
    q('#hHours').fill('5')
    expect(q('#hCards article')).to_have_count(0)
    q('#hHours').fill('5.5')
    expect(q('#hCards article')).to_have_count(1)
    assert page.evaluate('calls.length')==2
    q('#hCards details.h-fold summary').last.click()
    q('[data-h=visit]').click()
    expect(q('#hCount')).to_have_text('1 / 8 visited')
    q('#hCards details.h-fold summary').nth(1).click()
    gpx={'name':'walk.gpx','mimeType':'application/gpx+xml','buffer':b'<gpx><trk><trkseg><trkpt lat="13.358" lon="77.998"/><trkpt lat="13.36" lon="78.0"/></trkseg></trk></gpx>'}
    q('#hCards input[type=file]').set_input_files(gpx)
    q('[data-h=attach]').click()
    q('[data-h=gps]').click()
    expect(q('.h-gps')).to_contain_text('nearest recorded point')
    q('[data-h=gps]').click()
    expect(q('.h-gps')).to_have_text('GPS stopped.')
    assert page.evaluate('all().length')==0
    backup=page.evaluate('createBackup()')
    assert len(backup['hiking']['kaiwara']['visits'])==1
    context.set_offline(True)
    page.reload()
    expect(q('#hCount')).to_have_text('1 / 8 visited')
    expect(q('.h-plan')).to_contain_text('110 road km')
    q('.h-track summary').first.click()
    expect(q('.h-track canvas')).to_be_visible()
    q('[data-h=new]').click()
    q('#hAdd [name=title]').fill('Test walk')
    q('#hAdd [name=minutes]').fill('45')
    q('#hAdd input[type=file]').set_input_files({**gpx,'buffer':gpx['buffer'].replace(b'13.36',b'13.37')})
    q('#hAdd button').click()
    expect(q('#hCount')).to_have_text('1 / 9 visited')
    assert page.evaluate('all().length')==0
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    context.set_offline(False)
    page.evaluate("async()=>{await dbPut('hikes-v1',{})}")
    page.reload()
    expect(q('#hCount')).to_have_text('0 / 8 visited')
    page.evaluate('data=>Hikes.restore(data)',backup['hiking'])
    expect(q('#hCount')).to_have_text('1 / 8 visited')
    q('[data-tab=planner]').click()
    expect(q('#hikes')).to_be_hidden()
    q('[data-tab=hikes]').click()
    q('#hFilters summary').click()
    q('#hCrowd').select_option(label='Quieter')
    expect(q('#hCards article')).to_have_count(1)
    q('.h-pin').fill('12.9, 77.3')
    q('[data-h=pin]').click()
    expect(q('#hCards [data-h=ride]')).to_have_count(1)
    assert not errors,errors
    print('Hikes browser checks passed')
    browser.close()
server.shutdown()
