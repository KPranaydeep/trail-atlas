'use strict';
// Shared, directional IndexedDB cache. Never bloats the existing summary/localStorage cache.
const ROAD_DETAIL_PREFIX='route-detail-v1:';
const roadDetailMemory=new Map();let roadDetailRun=null;
function roadDetailKey(ref){return ROAD_DETAIL_PREFIX+routeKey({worker:ref.worker},ref.a,ref.b)}
function roadDetailValid(data){
 return data?.details_version===1&&validLeg(data)&&Array.isArray(data.geometry)&&data.geometry.length>=2&&data.geometry.length<=250000&&data.geometry.every(validPoint)&&Array.isArray(data.steps)&&data.steps.length>0&&data.steps.length<=25000&&data.steps.every(s=>typeof s.instruction==='string'&&s.instruction.length<=500&&Number.isFinite(s.distance_m)&&s.distance_m>=0&&Number.isFinite(s.duration_s)&&s.duration_s>=0)
}
function roadDetailMatches(ref,data){return roadDetailValid(data)&&validPoint(data.from)&&validPoint(data.to)&&geo(ref.a,data.from)<=.003&&geo(ref.b,data.to)<=.003&&geo(ref.a,data.geometry[0])<=5&&geo(ref.b,data.geometry.at(-1))<=5}
function roadRemember(key,data){roadDetailMemory.delete(key);roadDetailMemory.set(key,data);while(roadDetailMemory.size>16)roadDetailMemory.delete(roadDetailMemory.keys().next().value)}
async function roadRead(ref){
 const key=roadDetailKey(ref),m=roadDetailMemory.get(key);if(roadDetailMatches(ref,m)){roadRemember(key,m);return m}
 try{const data=await dbGet(key);if(roadDetailMatches(ref,data)){data.persisted=true;roadRemember(key,data);return data}}catch(_){}
 return null
}
async function roadFetch(ref,job){
 const existing=job.force?null:await roadRead(ref);if(existing&&(!job.batch||!job.freshSummary||Date.now()-existing.cached_at<=TTL))return existing;
 if(job.stop||(job.batch?paused:running))throw Object.assign(Error('Road detail loading paused; saved results are kept.'),{stop:true});
 if(job.requests>=job.limit)throw Object.assign(Error("Request limit reached."),{stop:true});
 const delay=Math.max(0,1750-(Date.now()-lastRequest));if(delay)await sleep(delay);
 if(job.stop||(job.batch?paused:running))throw Object.assign(Error('Road detail loading paused; saved results are kept.'),{stop:true});
 lastRequest=Date.now();const controller=new AbortController();job.controller=controller;if(job.batch)batchController=controller;
 const timer=setTimeout(()=>controller.abort(),30000);
 try{
  if(job.batch)job.requests++;
  let res;try{res=await fetch(ref.worker+'/route',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from:ref.a,to:ref.b,details:true}),signal:controller.signal})}catch(e){if(job.batch)e.stop=true;throw e}
  const x=await res.json().catch(()=>({}));if(!res.ok){const msg=x.error||'Detailed road request failed (HTTP '+res.status+').';throw Object.assign(Error(msg),{stop:[401,403,410,429,503].includes(res.status)||/rate.limit|secret|origin not allowed|\((401|403|410)\)/i.test(msg)})}
  if(!roadDetailValid(x)){
   if(validLeg(x)&&!x.details_version)throw Object.assign(Error('Worker upgrade required: the current Worker returns distance and time only. Install the updated Worker before loading road details.'),{stop:true});
   throw Error('Worker did not return valid road geometry and turn-by-turn directions.');
  }
  // A stale, swapped or unrelated line is not accepted. Snapped road endpoints are
  // allowed within five km, but their actual access gaps are separately displayed.
  if(geo(ref.a,x.geometry[0])>5||geo(ref.b,x.geometry.at(-1))>5)throw Error('Returned road geometry does not match these endpoints.');
  const data={details_version:1,distance_km:x.distance_km,duration_min:x.duration_min,geometry:x.geometry,steps:x.steps.map(s=>({instruction:s.instruction,name:String(s.name||'').slice(0,200),distance_m:s.distance_m,duration_s:s.duration_s,way_points:Array.isArray(s.way_points)&&s.way_points.length===2&&s.way_points.every(i=>Number.isInteger(i)&&i>=0&&i<x.geometry.length)?s.way_points:null})),from:ref.a,to:ref.b,cached_at:Date.now(),persisted:false};
  const key=roadDetailKey(ref);try{await dbPut(key,{...data,persisted:true});data.persisted=true}catch(_){}
  roadRemember(key,data);return data
 }catch(e){if(controller.signal.aborted)throw Object.assign(Error('Route detail request stopped or timed out. Previously saved road details are kept.'),{stop:true});throw e}
 finally{clearTimeout(timer);job.controller=null;if(job.batch&&batchController===controller)batchController=null}
}
function roadAttach(line,data){
 line.kind='road-real';line.points=data.geometry;line.detail=data;
 line.snapStart=geo(line.ref.a,data.geometry[0]);line.snapEnd=geo(line.ref.b,data.geometry.at(-1));
 line.changed=Math.abs(data.distance_km-line.ref.expectedKm)>Math.max(.1,line.ref.expectedKm*.005)||Math.abs(data.duration_min-line.ref.expectedMin)>Math.max(2,line.ref.expectedMin*.02);
}
async function roadHydrate(model){
 const groups=new Map();
 for(const l of model.lines){if(!l.ref)continue;const k=roadDetailKey(l.ref);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(l)}
 await Promise.all([...groups.values()].map(async ls=>{const d=await roadRead(ls[0].ref);if(d)ls.forEach(l=>roadAttach(l,d))}));return model
}
function roadMapLines(model){
 const ls=[];
 for(const l of model.lines){
  if(l.detail&&l.snapStart>.02)ls.push({kind:'snap',label:'Unrouted access to mapped road',points:[l.ref.a,l.points[0]],km:null});
  ls.push(l);
  if(l.detail&&l.snapEnd>.02)ls.push({kind:'snap',label:'Unrouted access from mapped road',points:[l.points.at(-1),l.ref.b],km:null});
 }
 return ls
}
function roadCounts(model){
 const legs=model.lines.filter(l=>l.ref),done=legs.filter(l=>l.detail),missing=new Map();
 for(const l of legs)if(!l.detail)missing.set(roadDetailKey(l.ref),l.ref);
 return {legs,done,missing,unresolved:model.unmapped||model.lines.some(l=>l.kind==='unknown'),changed:done.filter(l=>l.changed),snap:done.reduce((v,l)=>v+l.snapStart+l.snapEnd,0)}
}
function roadExportReady(model){const a=roadCounts(model);return !a.unresolved&&a.missing.size===0&&model.lines.length>0&&model.lines.every(l=>l.kind==='road-real'||['primary','secondary','access'].includes(l.kind))}
function roadBuildGpx(model){
 if(!roadExportReady(model))throw Error('Load all road details and resolve unmapped connections before exporting.');
 const a=roadCounts(model),desc='Ordered home-to-home journey. Road geometry from openrouteservice driving-car; recorded GPX sections are not navigation instructions. '+(a.changed.length?'Road details differ from saved analysis. ':'')+(a.snap>.02?'Road-network snapping leaves unrouted access gaps; track segments do not bridge them. ':'')+'Road data: openrouteservice.org by HeiGIT; map data © OpenStreetMap contributors. Review direction, access, restrictions and permits.';
 return ['<?xml version="1.0" encoding="UTF-8"?>','<gpx version="1.1" creator="Trail Atlas" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>'+esc(desc)+'</desc></metadata><trk><name>'+esc(model.title+' · '+model.pattern)+'</name>',...model.lines.map(l=>'<trkseg>'+l.points.map(p=>'<trkpt lat="'+p[1]+'" lon="'+p[0]+'"/>').join('')+'</trkseg>'),'</trk></gpx>'].join('\n')
}
function roadDetailPanelHtml(model){
 const a=roadCounts(model);if(!a.legs.length&&!a.unresolved)return '<div class="route-road-panel"><p class="muted route-fine">No road transfer is needed for this journey.</p><button class="route-export-gpx" type="button">Download journey GPX</button></div>';
 const warning=a.changed.length?'<p class="warn route-fine">Road details differ from the cached comparison for '+a.changed.length+' leg(s). The map shows these fetched road shapes; the existing distance ranking is unchanged. Detailed road km '+fmt(a.done.reduce((n,l)=>n+l.detail.distance_km,0))+' vs '+fmt(a.done.reduce((n,l)=>n+l.ref.expectedKm,0))+' km in the original calculation. Refresh the analysis if you need updated ranking.</p>':'';
 const snap=a.snap>.02?'<p class="warn route-fine">Road network snapping leaves '+fmt(a.snap)+' km total straight-line access offset. Small dotted links are not ORS-routed; verify access. GPX export keeps segments separate.</p>':'';
 const missing=a.missing.size,ready=roadExportReady(model);
 return '<div class="route-road-panel"><div class="trip-top"><strong>Turn-by-turn roads</strong><span class="muted route-fine">'+a.done.length+'/'+a.legs.length+' legs saved</span></div>'+
 (missing?'<button class="primary route-load-roads" type="button">Retry missing directions · '+missing+' new request'+(missing===1?'':'s')+'</button><p class="muted route-fine">Run Analyze all trails to fill missing directions across the library, or retry this journey here.</p>':'')+
 '<p class="route-detail-status muted route-fine" role="status" aria-live="polite"></p>'+warning+snap+
 (a.done.length?'<details class="route-turn-list"><summary>Turn-by-turn instructions · '+a.done.reduce((n,l)=>n+l.detail.steps.length,0)+' steps</summary>'+a.legs.map((l,i)=>l.detail?'<details class="route-turn-leg" data-turn-leg="'+i+'"><summary>'+esc(l.label)+' · '+fmt(l.detail.distance_km)+' km</summary><div class="route-turn-content"></div></details>':'').join('')+'</details><p class="muted route-fine">Road routing: <a href="https://openrouteservice.org/" target="_blank" rel="noopener">openrouteservice.org</a> (driving-car) · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>. Recorded trail riding is not turn-by-turn road navigation.</p>':'')+
 (a.done.some(l=>!l.detail.persisted)?'<p class="warn route-fine">Storage unavailable: some details are saved for this session only.</p>':'')+
 '<button class="route-export-gpx" type="button" '+(ready?'':'disabled')+'>Download full journey GPX</button>'+
 (!ready?'<p class="muted route-fine">'+(a.unresolved?'Resolve recorded breaks or failed road connections first.':'Load all road directions to export the complete journey.')+'</p>':'<p class="muted route-fine">One GPX, in travel order, carrying separate road and recorded-track segments. No straight-line road substitutes.</p>')+'</div>'
}
function roadRenderTurnLeg(el,leg){
 const div=el.querySelector('.route-turn-content');if(div.dataset.rendered)return;div.dataset.rendered='1';
 const steps=leg.detail.steps;let count=0;const list=document.createElement('ol');list.className='route-steps';div.append(list);
 const more=document.createElement('button');more.type='button';more.textContent='Show more turns';
 const append=()=>{const upto=Math.min(steps.length,count+80);for(;count<upto;count++){const s=steps[count];const li=document.createElement('li'),label=document.createElement('span'),distance=document.createElement('small');label.textContent=s.instruction;distance.textContent=s.distance_m>=1000?fmt(s.distance_m/1000)+' km':Math.round(s.distance_m)+' m';li.append(label,distance);list.append(li)}more.hidden=count>=steps.length};
 more.onclick=append;div.append(more);append()
}
function roadPanelWire(state){
 const root=state.detail.querySelector('.route-preview-body'),model=state.model,btn=root.querySelector('.route-load-roads'),exp=root.querySelector('.route-export-gpx');
 if(btn)btn.onclick=()=>roadLoadForPreview(state);
 if(exp)exp.onclick=()=>{try{const xml=roadBuildGpx(model),name=String(model.title).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80);download(new Blob([xml],{type:'application/gpx+xml'}),'Trail_Atlas_'+(name||'Journey')+'_'+model.pattern+'_full.gpx')}catch(e){alert(e.message)}};
 const roadLegs=model.lines.filter(l=>l.ref);
 for(const el of root.querySelectorAll('.route-turn-leg'))el.addEventListener('toggle',()=>{if(el.open)roadRenderTurnLeg(el,roadLegs[Number(el.dataset.turnLeg)])});
}
function roadActive(state){return state.detail.isConnected&&state.detail.open&&previewStates.get(state.detail)===state}
async function roadLoadForPreview(state){
 const root=state.detail.querySelector('.route-preview-body'),status=root.querySelector('.route-detail-status'),btn=root.querySelector('.route-load-roads');
 if(roadDetailRun||running){status.textContent='Another routing task is running. Wait and retry.';return}
 let finish;const job={state,stop:false,controller:null,done:new Promise(r=>{finish=r})};roadDetailRun=job;btn.disabled=true;
 let note='',count=0;const refs=[...roadCounts(state.model).missing.values()];
 const wasStreet=!!state.map;
 try{
  for(const ref of refs){
   if(!roadActive(state)||job.stop||running){note='Paused. Previously saved directions are kept.';break}
   status.textContent='Loading road geometry '+(count+1)+' / '+refs.length+'…';
   const d=await roadFetch(ref,job);
   for(const l of state.model.lines)if(l.ref&&roadDetailKey(l.ref)===roadDetailKey(ref))roadAttach(l,d);
   count++;
  }
  if(!note)note=count+' road connection(s) loaded; directions and geometry reused next time.';
 }catch(e){note=e.message||'Road detail request failed.'}
 finally{
  roadDetailRun=null;finish();
  if(roadActive(state)){
   previewCleanup(state);previewRender(state.detail,state.model);
   const next=previewStates.get(state.detail),s=state.detail.querySelector('.route-detail-status');if(s)s.textContent=note;
   if(wasStreet&&next)void previewStreet(next);
  }
 }
}
function roadStopPreview(state){if(roadDetailRun&&roadDetailRun.state===state){roadDetailRun.stop=true;roadDetailRun.controller?.abort()}}

