const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..'),src=fs.readFileSync(path.join(root,'road-details.js'),'utf8');
const calls=[],db=new Map();let oldWorker=false;
const context=vm.createContext({console,AbortController,setTimeout,clearTimeout,
 fetch:async(url,init)=>{
  const q=JSON.parse(init.body);calls.push({url,body:q});const a=q.from,b=q.to;
  return {ok:true,json:async()=>oldWorker?{distance_km:12,duration_min:30}:{details_version:1,distance_km:12,duration_min:30,geometry:[a,[(a[0]+b[0])/2,(a[1]+b[1])/2+.02],b],steps:[{instruction:'Turn right',distance_m:1000,duration_s:120,way_points:[0,1]},{instruction:'Arrive',distance_m:0,duration_s:0,way_points:[2,2]}]}};
 },dbGet:async k=>db.get(k),dbPut:async(k,v)=>db.set(k,v)});
vm.runInContext(`
const routeKey=(c,a,b)=>JSON.stringify([c.worker,a,b]),validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite),validLeg=x=>x&&Number.isFinite(x.distance_km)&&x.distance_km>=0&&Number.isFinite(x.duration_min)&&x.duration_min>=0,geo=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*111;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;'),fmt=x=>String(x),sleep=async()=>{};
let running=false,lastRequest=0;
`+src,context);
(async()=>{
 const r=await vm.runInContext(`(async()=>{
 const H=[80,17],S=[80.1,17.1],F=[80.2,17.2],ref=(a,b)=>({worker:'https://test.invalid',a,b,expectedKm:12,expectedMin:30});
 const model={title:'Test trip',pattern:'A',lines:[{kind:'road',label:'Out',points:[H,S],ref:ref(H,S)},{kind:'primary',label:'GPX',points:[S,[80.15,17.18],F]},{kind:'road',label:'Back',points:[F,H],ref:ref(F,H)}],unmapped:false};
 await roadHydrate(model);const before=roadCounts(model);const blocked=!roadExportReady(model);
 const job={stop:false};for(const ref of before.missing.values())await roadFetch(ref,job);
 await roadHydrate(model);const ready=roadExportReady(model),gpx=roadBuildGpx(model);
 // Simulate a new browser session; both directional details are in IndexedDB.
 roadDetailMemory.clear();const cloned={...model,lines:model.lines.map(l=>l.ref?{kind:'road',label:l.label,points:[l.ref.a,l.ref.b],ref:l.ref}:l)};
 await roadHydrate(cloned);const persisted=roadCounts(cloned).done.length;
 const again=await roadFetch(ref(H,S),job);
 const snap={...cloned.lines[0],ref:{...cloned.lines[0].ref,expectedKm:10}};roadAttach(snap,{...again,geometry:[[80.0005,17],...again.geometry.slice(1)]});
 const snapShown=roadMapLines({lines:[snap]}).some(l=>l.kind==='snap');
 roadStopPreview(undefined);
 const incomplete={...model,lines:[...model.lines,{kind:'unknown',points:[S,F]}]};
 return {before:before.missing.size,blocked,ready,persisted,completeSegments:(gpx.match(/<trkseg>/g)||[]).length,order:gpx.indexOf('lat="17" lon="80"')<gpx.indexOf('lat="17.18" lon="80.15"'),solid:model.lines.filter(l=>l.kind==='road-real').length,snapShown,changed:snap.changed,blockedUnknown:!roadExportReady(incomplete),steps:model.lines[0].detail.steps.length}
 })()`,context);
 assert.deepEqual(JSON.parse(JSON.stringify(r)),{before:2,blocked:true,ready:true,persisted:2,completeSegments:3,order:true,solid:2,snapShown:true,changed:true,blockedUnknown:true,steps:2});assert.equal(calls.length,2);
 oldWorker=true;await assert.rejects(vm.runInContext(`roadFetch({worker:'https://old.invalid',a:[80,17],b:[80.2,17.2],expectedKm:12,expectedMin:30},{stop:false})`,context),/Worker upgrade required/);
 assert.equal(calls.length,3);console.log(JSON.stringify({...r,newRequests:2,reusedWithoutRequests:true,oldWorkerHandled:true}));
})().catch(e=>{console.error(e);process.exit(1)})
