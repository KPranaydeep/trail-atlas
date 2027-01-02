"""Run with Python Playwright and Chromium to verify all routing buttons. All routing is simulated locally."""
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
    page.on('dialog',lambda d:d.accept())
    ev=page.evaluate
    page.goto(url)
    expect(q('#archiveStatus')).to_contain_text('No private')
    ev("""()=>{
      window.calls=[]; window.hold=0; window.fail=false;
      const old=window.fetch;
      window.fetch=async (url,opts)=>{
        if(url!=='https://test.invalid/route')return old(url,opts);
        const {from,to,details}=JSON.parse(opts.body);
        calls.push({from,to,details});
        lastRequest=0; // no real network requests in this test
        if(hold===calls.length)return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('cancelled'))));
        if(fail)return new Response(JSON.stringify({error:'Rate limit'}),{status:429});
        const km=geo(from,to)*1.2;
        return new Response(JSON.stringify({details_version:1,distance_km:km,duration_min:km,
          geometry:[from,[(from[0]+to[0])/2,(from[1]+to[1])/2+.035],to],
          steps:[{instruction:'Turn right',distance_m:km*1000,duration_s:km*60}]}));
      };
      $('homeCoords').value='13, 77';$('home').value='Test';$('orsWorker').value='https://test.invalid';
      window.addTrail=(id,start)=>{
        const raw='<gpx><trk><trkseg>'+[0,1,2,3,4].map(i=>'<trkpt lat="13" lon="'+(start+i*.1)+'"/>').join('')+'</trkseg></trk></gpx>';
        custom.push({id,name:id,state:'Test',imported:true,raw,ext:'gpx',...parseCoords(raw,'gpx')});
        persist();
      };
      addTrail('Primary',78);
      for(const [a,b] of makePlan(config(),custom[0]).pairs)routeCache[routeKey(config(),a,b)]={distance_km:150,duration_min:110,cached_at:Date.now()};
      writeCache();nav('planner');
      window.clearDirections=async()=>{
        roadDetailMemory.clear();
        const db=await dbOpen(), tx=db.transaction('data','readwrite');
        const cursor=tx.objectStore('data').openCursor();
        cursor.onsuccess=()=>{const v=cursor.result;if(v){if(v.key.startsWith(ROAD_DETAIL_PREFIX))v.delete();v.continue()}};
        await new Promise(r=>tx.oncomplete=r);db.close()
      }
    }""")
    def run(btn):
        q('#'+btn).click()
        page.wait_for_function('!running && !connectionBusy')
        print(btn,ev('calls.length'),q('#connStatus' if btn=='analyzeWithConnections' else '#routingStatus').text_content(),flush=True)
    def check_map(parent):
        card=q(parent+' .trip-card').first
        card.locator('summary').first.click()
        detail=card.locator('.route-preview').first
        detail.locator('summary').first.click()
        expect(detail.locator('.route-export-gpx')).to_be_enabled()
        assert detail.locator('.route-load-roads').count()==0
        expect(detail.locator('.route-turn-list')).to_be_visible()
        page.wait_for_function("""()=>[...document.querySelectorAll('details[open] .route-canvas')].some(cv=>{
          const px=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
          let blue=0,green=0;
          for(let i=0;i<px.length;i+=4){
            if(px[i]===35&&px[i+1]===95&&px[i+2]===186)blue++;
            if(px[i]===22&&px[i+1]===128&&px[i+2]===93)green++;
          }
          return blue>12&&green>12
        })""")
    # Four old summaries and no geometry, as in a restored backup.
    run('autoRouteBtn')
    assert ev('calls.length===4 && calls.every(v=>v.details===true)')
    assert ev('Object.values(routeCache).every(x=>!x.geometry&&!x.steps)')
    check_map('#planResults')
    run('autoRouteBtn')
    assert ev('calls.length')==4
    ev('clearDirections()')
    run('recoverRoutes')
    assert ev('calls.length')==8
    check_map('#planResults')
    run('refreshBatch')
    assert ev('calls.length')==12
    ev("async()=>{await clearDirections();routeCache={};writeCache();hold=calls.length+2}")
    q('#autoRouteBtn').click()
    page.wait_for_function('calls.length===hold')
    q('#stopBatch').click()
    page.wait_for_function('!running')
    assert ev('calls.length===14 && Object.keys(routeCache).length===1')
    run('autoRouteBtn')
    assert ev('calls.length===17')
    ev("()=>{fail=true}")
    run('refreshBatch')
    assert ev('calls.length===18 && Object.keys(routeCache).length===4')
    ev("()=>{fail=false;addTrail('Secondary',77.2);$('connMin').value=10}")
    run('analyzeWithConnections')
    assert ev('calls.length>22 && calls.every(v=>v.details===true)')
    check_map('#connResults')
    n=ev('calls.length')
    q('[data-tab=planner]').click()
    run('analyzeWithConnections')
    assert ev('calls.length')==n
    ev('clearDirections()')
    q('[data-tab=planner]').click()
    run('analyzeWithConnections')
    check_map('#connResults')
    # Complete distance-only imports still need directions. Respect the recovery cap.
    ev("""async()=>{
      await clearDirections();custom=[];routeCache={};calls=[];hold=0;
      for(let i=0;i<11;i++)addTrail('Road '+i,78+i*.5);
      for(const x of all())for(const [a,b] of makePlan(config(),x).pairs)
        routeCache[routeKey(config(),a,b)]={distance_km:150,duration_min:110,cached_at:Date.now()};
      nav('planner');
    }""")
    run('recoverRoutes')
    assert ev('calls.length')==40
    run('recoverRoutes')
    assert ev('calls.length')==44
    assert not errors,errors
    print('Batch directions passed')
    browser.close()
server.shutdown()
