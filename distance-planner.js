'use strict';
// Distance-budget planning. Geometry and preferences remain on this device.
// Straight-line distances are lower bounds for candidate selection only;
// every displayed road transfer must have an ORS result.
const BUDGET_BATCH_CALLS=32;
const BUDGET_MIN_SECTION=.05;
const BUDGET_SORTS=['coverage','closest','shortest','road-hours'];
let budgetRun=null,budgetBusy=false,budgetVisibleResults=[],budgetShown=40,budgetDetailsPending=null;
const BUDGET_CONTROLS=['budgetKm','budgetMinus','budgetPlus','budgetMonth','budgetFind','budgetMore','budgetPartial'];
function budgetStatus(s){$('budgetStatus').textContent=s}
function budgetSettings(){
 const km=Number($('budgetKm').value),month=Number($('budgetMonth').value)||0,partial=$('budgetPartial').checked;
 if(!Number.isFinite(km)||km<10||km>50000||km%10!==0)throw Error('Enter 10–50,000 km in steps of 10 km.');
 const daily=Math.max(20,Math.min(600,Number($('connDaily').value)||150));
 return {km,month,partial,daily}
}
function budgetKey(c,opts){return JSON.stringify([c.worker,c.home,c.hours,opts.km,opts.month,opts.partial,opts.daily,stampConnections(),JSON.stringify(repairs)])}
function budgetMonthOK(x,month){return !month||(x.months||[]).includes(month)}
function budgetFits(v,limit){return Number.isFinite(v)&&v>=0&&v<=limit+1e-9}
function budgetDays(c,roadMin,gpsKm,daily){return Math.max(1,Math.ceil(roadMin/60/c.hours+gpsKm/daily))}
function budgetOrder(a,b,sort='coverage'){
 if(sort==='closest')return b.total-a.total||b.coverage-a.coverage||a.road-b.road;
 if(sort==='shortest')return a.total-b.total||b.coverage-a.coverage;
 if(sort==='road-hours'){
  const time=r=>Number.isFinite(r.roadMin)&&r.roadMin>=0?r.roadMin:Infinity;
  return (time(a)===time(b)?0:time(a)<time(b)?-1:1)||a.total-b.total||b.coverage-a.coverage;
 }
 return b.coverage-a.coverage||a.total-b.total||a.road-b.road;
}
function fullBudgetOptions(c,opts){
 const rows=[];
 for(const r of allResults(c)){
  if(!budgetMonthOK(r.x,opts.month))continue;
  const common={id:idOf(r.x),name:r.x.name||r.x.state,state:r.x.state,season:r.x.published_season||'Season unknown',coverage:Number(r.x.distance_km),kind:'full',repair:!!r.repair};
  for(const o of r.options||[])if(o.available&&budgetFits(o.total,opts.km))rows.push({...common,pattern:o.code,title:'Full trail · '+o.code,total:o.total,road:o.road,gps:o.trail,roadMin:o.roadMin,days:o.days,quality:'ORS road legs'});
  for(const o of r.access||[])if(budgetFits(o.total,opts.km))rows.push({...common,pattern:o.code,title:'Full trail · '+o.code,total:o.total,road:o.road,gps:o.trail+o.access,roadMin:o.roadMin,days:o.days,quality:'GPS-assisted · verify access'});
 }
 return rows
}
function combinedBudgetOptions(c,opts){
 // Already verified connected journeys for this exact base/settings; no extra road calls.
 if(!connectionRun||connectionRun.key!==connectionKey(c))return [];
 try{
  const search=connectionRun.search,found=evaluateConnections(c,search,'total').results;
  const rows=[];
  for(const result of found)for(const r of [result,...result.alternatives]){
   const primary=search.records.get(r.primary);
   if(!primary||!budgetMonthOK(primary,opts.month)||r.qs.some(q=>!budgetMonthOK(search.records.get(q.secondary)||{},opts.month))||!budgetFits(r.total,opts.km))continue;
   const original=Number(primary.distance_km),gps=r.total-r.roadKm;
   rows.push({id:r.primary,name:primary.name||primary.state,state:primary.state,season:primary.published_season||'Season unknown',kind:'combined',title:'Connected · '+r.pattern,pattern:r.pattern,total:r.total,road:r.roadKm,gps,coverage:original+r.trail,roadMin:r.roadMin,days:r.days,quality:'ORS road legs',secondary:r.qs.map(q=>search.records.get(q.secondary)?.name||q.secondary).join(' + '),preview:typeof previewConnectionSpec==='function'?previewConnectionSpec(r):null});
  }
  return rows
 }catch(_){return []}
}
function fullBudgetTasks(c,opts){
 const tasks=[];
 for(const x of all()){
  if(!budgetMonthOK(x,opts.month))continue;
  let p;try{p=makePlan(c,x)}catch(_){continue}
  for(const code of codes){
   const inds=roadIndices(p,code),passes=code==='A'||code==='B'?1:2;
   // Directional saved road distance is a stronger bound when available.
   let lower=Number(x.distance_km)*passes;
   for(const j of inds){const [a,b]=p.pairs[j],known=readLeg(c,a,b);lower+=known?known.distance_km:geo(a,b)}
   if(!budgetFits(lower,opts.km))continue;
   for(const j of inds){const [a,b]=p.pairs[j];if(!readLeg(c,a,b)&&!getAccess(c,x,a,b))tasks.push({a,b,label:x.name||x.state,lower})}
  }
 }
 return tasks.sort((a,b)=>a.lower-b.lower)
}
// Persistent exact GPX geometry: independent of home, month or distance budget.
// Store longitude, latitude, cumulative GPX kilometres as packed Float64 values.
const BUDGET_INDEX_KEY='distance-geometry-v1';
let budgetGeometry=null,budgetGeometryPromise=null,budgetReplanSerial=0,budgetFailureBase='',budgetFailed=new Set();
function budgetRecordStamp(r){
 const path=r.gpx||r.kml||'';
 return JSON.stringify([idOf(r),path,privateIndex?.get(path)?.crc??null,r.raw?.length??null,r.signature||'',r.first,r.last,r.ext||'']);
}
function packBudgetGeometry(points,section){
 const packed=new Float64Array(points.length*3);let km=0;
 for(let i=0;i<points.length;i++){if(i)km+=geo(points[i-1],points[i]);packed[3*i]=points[i][0];packed[3*i+1]=points[i][1];packed[3*i+2]=km}
 return {section,packed,total:km};
}
function budgetIndexPoint(sec,i,d){
 const k=3*i;return {p:[sec.packed[k],sec.packed[k+1]],i,k:sec.packed[k+2],...(d===undefined?{}:{d})}
}
async function getBudgetGeometry(buildMissing=false){
 if(budgetGeometryPromise)await budgetGeometryPromise;
 const stamp=stampConnections(),records=all().slice();
 if(budgetGeometry?.stamp===stamp&&(!buildMissing||budgetGeometry.rows.length===records.length))return budgetGeometry;
 const work=(async()=>{
  let old=budgetGeometry;
  if(!old){try{old=await dbGet(BUDGET_INDEX_KEY)}catch(_){}}
  const prior=new Map((Array.isArray(old?.rows)?old.rows:[]).map(r=>[r.id,r])),rows=[],errors=[];
  let parsed=0,reused=0;
  for(const r of records){
   const id=idOf(r),signature=budgetRecordStamp(r),prev=prior.get(id);
   if(prev?.signature===signature&&Array.isArray(prev.sections)&&prev.sections.every(s=>s.packed instanceof Float64Array)){rows.push(prev);reused++;continue}
   if(!buildMissing||paused)continue;
   budgetStatus('Indexing GPS files once · '+(rows.length+1)+' / '+records.length+' · '+(r.name||r.state));
   try{const raw=await rawConnectedTrack(r),segments=coordsFromTrack(raw.text,raw.ext,false),sections=segments.map(packBudgetGeometry).filter(s=>s.total>=BUDGET_MIN_SECTION);rows.push({id,signature,sections});parsed++}
   catch(e){errors.push({name:r.name||r.state,error:e.message})}
   await sleep(0)
  }
  const next={stamp,rows,errors,parsed,reused,total:records.length,persisted:old?.persisted??false};
  if(buildMissing){try{next.persisted=true;await dbPut(BUDGET_INDEX_KEY,next)}catch(_){next.persisted=false}}
  budgetGeometry=next;return next;
 })();
 budgetGeometryPromise=work;
 try{return await work}finally{if(budgetGeometryPromise===work)budgetGeometryPromise=null}
}
function roundedBudgetPoint(p){return p.map(x=>+x.toFixed(5)).join(',')}
function cachedBudgetAnchors(c){
 const known=new Set(),home=roundedBudgetPoint(c.home),worker=c.worker.replace(/\/$/,'');
 for(const [key,value] of Object.entries(routeCache)){
  if(!validLeg(value)||value.cached_at&&Date.now()-value.cached_at>TTL)continue;
  try{const [w,a,b]=JSON.parse(key);if(typeof w!=='string'||w.replace(/\/$/,'')!==worker||!validPoint(a)||!validPoint(b))continue;
   const x=roundedBudgetPoint(a),y=roundedBudgetPoint(b);
   if(x===home)known.add(y);if(y===home)known.add(x)
  }catch(_){}
 }
 return known;
}
function budgetSectionIndexed(source,home,limit,known){
 const n=source.packed.length/3;if(n<2||source.total<BUDGET_MIN_SECTION)return null;
 let nearestPoint=null,minDistance=Infinity,lastSample=-Infinity;
 const samples=[],cached=new Map();
 for(let i=0;i<n;i++){
  const a=budgetIndexPoint(source,i),d=geo(home,a.p);a.d=d;
  if(d<minDistance){minDistance=d;nearestPoint=a}
  if(a.k-lastSample>=1||i===n-1){samples.push(a);lastSample=a.k}
  if(d*2<=limit+1e-9){const k=roundedBudgetPoint(a.p);if(known.has(k)&&!cached.has(k))cached.set(k,a)}
 }
 if(minDistance*2>limit+1e-9)return null;
 if(!samples.some(x=>x.i===nearestPoint.i))samples.push(nearestPoint);
 samples.sort((a,b)=>a.i-b.i);
 const feasible=samples.filter(x=>x.d*2<=limit+1e-9),chosen=[];
 const add=x=>{if(x&&!chosen.some(v=>v.i===x.i))chosen.push(x)};
 add(nearestPoint);
 const edge=(p,q)=>Math.abs(p.k-q.k);
 const partners=feasible.filter(x=>budgetFits(nearestPoint.d+x.d+edge(x,nearestPoint),limit));
 add(partners.slice().sort((a,b)=>edge(b,nearestPoint)-edge(a,nearestPoint))[0]);
 for(let i=0;i<8;i++)add(feasible[Math.round(i*(feasible.length-1)/7)]);
 const near=feasible.slice().sort((a,b)=>a.d-b.d),sep=Math.max(.5,Math.min(30,limit/30));
 for(const q of near){if(chosen.length>=18)break;if(chosen.every(x=>edge(q,x)>=sep))add(q)}
 for(const q of near){if(chosen.length>=24)break;add(q)}
 // Keep road access points verified in ANY earlier budget, even if they are
 // not among the new shortlist. Their road legs remain usable offline.
 const checkedAnchors=chosen.slice();for(const p of cached.values())add(p);
 return {...source,anchors:chosen,checkedAnchors,nearest:minDistance}
}
function budgetTurnpoints(sec,a,remaining){
 // Exact cumulative point index, binary searched instead of parsing the GPX
 // again or rounding the requested budget to the anchor sample spacing.
 const n=sec.packed.length/3,at=i=>sec.packed[i*3+2];
 let lo=0,hi=a.i;while(lo<hi){const m=(lo+hi)>>1;if(at(m)<a.k-remaining-1e-9)lo=m+1;else hi=m}
 const left=lo<a.i?budgetIndexPoint(sec,lo):null;lo=a.i;hi=n-1;
 while(lo<hi){const m=Math.ceil((lo+hi)/2);if(at(m)>a.k+remaining+1e-9)hi=m-1;else lo=m}
 return [left,lo>a.i?budgetIndexPoint(sec,lo):null]
}
async function buildBudgetRun(c,opts,buildMissing=true){
 const rows=[],indexed=opts.partial?await getBudgetGeometry(buildMissing):null;
 const known=cachedBudgetAnchors(c),byId=new Map(all().map(x=>[idOf(x),x]));
 if(indexed)for(const r of indexed.rows){
  const x=byId.get(r.id);if(!x||!budgetMonthOK(x,opts.month))continue;
  const sections=[];for(const source of r.sections){const sec=budgetSectionIndexed(source,c.home,opts.km,known);if(sec)sections.push(sec)}
  if(sections.length)rows.push({id:r.id,sections});
  await sleep(0)
 }
 const baseKey=JSON.stringify([c.worker,c.home]);if(baseKey!==budgetFailureBase){budgetFailureBase=baseKey;budgetFailed=new Set()}
 const sectionQueue=[];
 for(const row of rows)for(const sec of row.sections)sectionQueue.push({row,sec});
 sectionQueue.sort((a,b)=>a.sec.nearest-b.sec.nearest);
 const full=fullBudgetTasks(c,opts),work=[],seen=new Set();
 const add=(a,b,label)=>{const key=routeKey(c,a,b);if(!seen.has(key)){seen.add(key);work.push({a,b,key,label})}};
 for(const {row,sec} of sectionQueue){const v=sec.checkedAnchors[0];if(v){const label=byId.get(row.id)?.name||row.id;add(c.home,v.p,label);add(v.p,c.home,label)}}
 for(const t of full)add(t.a,t.b,t.label);
 for(let i=1;i<24;i++)for(const {row,sec} of sectionQueue){const v=sec.checkedAnchors[i];if(v){const label=byId.get(row.id)?.name||row.id;add(c.home,v.p,label);add(v.p,c.home,label)}}
 // Include already verified access points outside the new shortlist, including
 // any missing opposite direction; known road legs themselves will not be fetched.
 for(const {row,sec} of sectionQueue)for(const v of sec.anchors){const label=byId.get(row.id)?.name||row.id;add(c.home,v.p,label);add(v.p,c.home,label)}
 return {key:budgetKey(c,opts),rows,work,failed:budgetFailed,errors:indexed?.errors||[],indexed:indexed?.rows.length||0,indexTotal:indexed?.total||all().length,persisted:indexed?.persisted??false}
}
async function replanBudget(){
 const serial=++budgetReplanSerial;
 if(running||archiveBusy||budgetBusy)return;
 let c,opts;try{c=config();opts=budgetSettings()}catch(e){renderBudget();budgetStatus(e.message);return}
 if(!all().length){renderBudget();budgetStatus('Import the trail library first.');return}
 const key=budgetKey(c,opts);renderBudget();
 if(!budgetRun||budgetRun.key!==key){
  budgetStatus('Recalculating from saved GPS geometry and road cache · no new ORS requests.');
  try{const result=await buildBudgetRun(c,opts,false);if(serial!==budgetReplanSerial||running||budgetKey(config(),budgetSettings())!==key)return;budgetRun=result}
  catch(e){if(serial===budgetReplanSerial)budgetStatus('Local recalculation unavailable: '+e.message);return}
 }
 if(serial!==budgetReplanSerial||running)return;
 renderBudget();
 const n=budgetRun.indexed,t=budgetRun.indexTotal;
 budgetStatus((opts.partial?(n===t?'Reused '+n+'/'+t+' indexed GPX files. ':n+'/'+t+' GPS files indexed. Tap Find trips once to index the rest. '):'Full and previously checked connected trips only. ')+'0 new ORS requests. Check new roads to include turn-by-turn directions and additional options.');
}
function partialBudgetOptions(c,opts,run){
 if(!opts.partial||!run||run.key!==budgetKey(c,opts))return [];
 const records=new Map(all().map(x=>[idOf(x),x])),results=[];
 for(const row of run.rows){
  const x=records.get(row.id);if(!x)continue;
  const common={kind:'partial',id:row.id,name:x.name||x.state,state:x.state,season:x.published_season||'Season unknown',quality:'ORS road legs',repair:false};
  const bestByMode=new Map();
  for(const sec of row.sections){
   const anchors=sec.anchors.map(v=>({...v,out:readLeg(c,c.home,v.p),back:readLeg(c,v.p,c.home)}));
   const build=(a,b,out,back,retrace)=>{
    if(!validLeg(out)||!validLeg(back)||a.i===b.i)return;
    const coverage=Math.abs(a.k-b.k),gps=coverage*(retrace?2:1),road=out.distance_km+back.distance_km,total=road+gps;
    // Do not imply an unrecorded jump between different original GPX sections.
    if(coverage<BUDGET_MIN_SECTION||!budgetFits(total,opts.km))return;
    const roadMin=out.duration_min+back.duration_min,exit=retrace?a:b;
    const candidate={...common,section:sec.section,start:a.i,end:b.i,retrace,title:retrace?'Partial · out and back':'Partial · cross section',pattern:retrace?'Out and back':'Single pass',total,road,gps,coverage,roadMin,days:[budgetDays(c,roadMin,gps,opts.daily)],entry:a.p,exit:exit.p,turn:retrace?b.p:null,outbound:out.distance_km,returnKm:back.distance_km};for(const sort of BUDGET_SORTS){const key=retrace+':'+sort,prev=bestByMode.get(key);if(!prev||budgetOrder(candidate,prev,sort)<0)bestByMode.set(key,candidate)}
   };
   for(const a of anchors){
    if(!validLeg(a.out))continue;
    // Road to one end, original recorded track to the other, road back.
    for(const b of anchors)if(a.i!==b.i&&validLeg(b.back))build(a,b,a.out,b.back,false);
    // For a loop with one verified access point, use the longest actual recorded
    // subsection available in each direction and retrace it. No road to turnaround needed.
    if(!validLeg(a.back))continue;
    const remaining=(opts.km-a.out.distance_km-a.back.distance_km)/2;
    if(remaining<BUDGET_MIN_SECTION)continue;
    const [left,right]=budgetTurnpoints(sec,a,remaining);
    if(left)build(a,left,a.out,a.back,true);if(right)build(a,right,a.out,a.back,true);
   }
  }
  // Keep useful alternatives per trail and mode, not hundreds of nearly identical clips.
  // Three objectives retain distance coverage, closest match and shortest option.
  const seen=new Set();
  for(const mode of [false,true])for(const sort of BUDGET_SORTS){
   const best=bestByMode.get(mode+':'+sort);
   if(best){const key=JSON.stringify([best.section,best.start,best.end,best.retrace]);if(!seen.has(key)){seen.add(key);results.push(best)}}
  }
 }
 return results
}
function allBudgetOptions(c,opts){
 const rows=[...fullBudgetOptions(c,opts),...partialBudgetOptions(c,opts,budgetRun),...combinedBudgetOptions(c,opts)];
 const seen=new Set();
 return rows.filter(x=>{const key=JSON.stringify([x.kind,x.id,x.pattern,x.section,x.start,x.end,x.total,x.secondary]);if(seen.has(key)||!budgetFits(x.total,opts.km))return false;seen.add(key);return true})
}
function budgetRowsHtml(rows,opts){
 return rows.map((r,i)=>{
  const days=r.days?.length?r.days.join('–')+' est. days':'Days unknown',isPartial=r.kind==='partial';
  const coords=isPartial?'<details><summary>Road access and recorded section</summary><p>Outbound '+fmt(r.outbound)+' km · return '+fmt(r.returnKm)+' km</p><p>Entry: '+r.entry[1].toFixed(6)+', '+r.entry[0].toFixed(6)+'<br>Exit: '+r.exit[1].toFixed(6)+', '+r.exit[0].toFixed(6)+(r.turn?'<br>Turnaround: '+r.turn[1].toFixed(6)+', '+r.turn[0].toFixed(6):'')+'</p><p>Continuous recorded section '+(r.section+1)+'. '+(r.retrace?'The return repeats the same GPS track.':'Check that the travel direction is permitted.')+'</p><button class="budgetClip" data-budget-row="'+i+'">Download selected GPX</button></details>':'';
  return '<article class="trip-card"><div class="trip-top"><div><h3>'+esc(r.name)+'</h3><div class="muted">'+esc(r.title)+' · '+esc(r.season)+'</div></div><div class="trip-km">'+fmt(r.total)+' km</div></div><p class="tie">'+fmt(Math.max(0,opts.km-r.total))+' km remaining</p><div class="journey-row"><strong>'+fmt(r.coverage)+' km recorded trail coverage</strong><div>'+fmt(r.road)+' road km · '+fmt(r.gps)+' GPX riding km</div><div class="muted">'+fmt(r.roadMin/60)+' road hours · '+esc(days)+'</div></div><p class="'+(r.quality.startsWith('GPS-assisted')||r.repair?'warn':'muted')+'">'+esc(r.quality)+(r.repair?' · inferred sequence; review':'')+'</p>'+(r.secondary?'<p>Added trail(s): '+esc(r.secondary)+'</p>':'')+coords+(typeof journeyPreviewHtml==='function'&&previewBudgetSpec(r)?journeyPreviewHtml(previewBudgetSpec(r)):'')+'</article>'
 }).join('')
}
function renderBudget(){
 let c,opts;try{c=config();opts=budgetSettings()}catch(e){$('budgetBase').textContent=$('home').value.trim()||'No base configured';$('budgetStats').innerHTML='';$('budgetResults').innerHTML='<p class="muted">'+esc(e.message)+'</p>';return}
 $('budgetBase').textContent=($('home').value.trim()||'Selected base')+' · '+c.home[1].toFixed(5)+', '+c.home[0].toFixed(5);
 const current=budgetRun?.key===budgetKey(c,opts)?budgetRun:null,rows=allBudgetOptions(c,opts),kind=$('budgetKind').value,sort=$('budgetSort').value;
 const filtered=rows.filter(r=>!kind||kind===r.kind).sort((a,b)=>budgetOrder(a,b,sort));
 const pending=current?current.work.filter(t=>!readLeg(c,t.a,t.b)&&!current.failed.has(t.key)).length:null;
 $('budgetStats').innerHTML=[['Matching trails',new Set(rows.map(r=>r.id)).size],['Full options',rows.filter(r=>r.kind==='full').length],['Partial options',rows.filter(r=>r.kind==='partial').length],['Most trail coverage',rows.length?fmt(Math.max(...rows.map(r=>r.coverage)))+' km':'—']].map(([k,v])=>'<div class="stat"><strong>'+esc(v)+'</strong><small>'+esc(k)+'</small></div>').join('');
 $('budgetCount').textContent=filtered.length+' option(s) within '+fmt(opts.km)+' km'+(pending===null?' · cached full/connected trips first': ' · '+current.indexed+'/'+current.indexTotal+' GPS files indexed · '+pending+' unchecked road connection(s)')+(current?.errors.length?' · '+current.errors.length+' track reading error(s)':'')+'.';
 budgetVisibleResults=filtered.slice(0,budgetShown);
 $('budgetResults').innerHTML=budgetRowsHtml(budgetVisibleResults,opts)||(current?'<p class="muted">No computed trip fits this budget yet. Search more candidates, increase kilometres, select another base or clear the month filter.</p>':'<p class="muted">Tap Find trips to check reachable recorded sections and missing road connections.</p>');
 $('budgetShowMore').classList.toggle('hide',filtered.length<=budgetShown);
 $('budgetMore').disabled=running||!current||(pending===0&&budgetDetailsPending?.key===current.key&&budgetDetailsPending.count===0);
 $('budgetFind').disabled=running; $('budgetFind').textContent=current&&(!opts.partial||current.indexed===current.indexTotal)?'Check new roads':'Find trips';
 $('budgetPause').disabled=!budgetBusy;
}
// Use the same directional road legs as the journey preview, without reading full GPX files.
function budgetRoadRefs(c,opts){
 const kind=$('budgetKind').value,sort=$('budgetSort').value,records=new Map(all().map(x=>[idOf(x),x]));
 const rows=allBudgetOptions(c,opts).sort((a,b)=>Number(!!kind&&a.kind!==kind)-Number(!!kind&&b.kind!==kind)||budgetOrder(a,b,sort));
 const refs=new Map(),add=(a,b,leg,label)=>{
  if(!validPoint(a)||!validPoint(b)||samePoint(a,b)||!validLeg(leg))return;
  const ref={worker:c.worker,a,b,expectedKm:leg.distance_km,expectedMin:leg.duration_min,label};
  const key=roadDetailKey(ref);if(!refs.has(key))refs.set(key,ref)
 };
 for(const r of rows){
  if(r.kind==='partial'){add(c.home,r.entry,readLeg(c,c.home,r.entry),r.name);add(r.exit,c.home,readLeg(c,r.exit,c.home),r.name);continue}
  const x=records.get(r.id);if(!x)continue;let p;try{p=makePlan(c,x)}catch(_){continue}
  const qs=new Map((r.kind==='combined'?r.preview?.qs||[]:[]).map(q=>[q.j,q]));
  for(const j of roadIndices(p,r.pattern)){
   const [a,b]=p.pairs[j],q=qs.get(j);
   if(q){add(a,q.entry,readLeg(c,a,q.entry),r.name);add(q.exit,b,readLeg(c,q.exit,b),r.name);continue}
   const l=readLeg(c,a,b);if(l){add(a,b,l,r.name);continue}
   const v=getAccess(c,x,a,b);if(v&&v.kind!=='gps-junction')add(v.route_from,v.route_to,v,r.name)
  }
 }
 return refs
}
async function budgetDetailedLeg(c,a,b,job){
 const known=readLeg(c,a,b);
 if(samePoint(a,b))return known;
 const ref={worker:c.worker,a,b};job.freshSummary=!known;
 const d=await roadFetch(ref,job);if(!d.persisted)job.sessionOnly=true;
 // Store only compact summary in the existing cache. Directions and geometry stay in IndexedDB.
 if(!known){
  routeCache[routeKey(c,a,b)]={distance_km:d.distance_km,duration_min:d.duration_min,source:'OpenRouteService driving-car',cached_at:d.cached_at};writeCache();
 }
 return d
}
async function budgetBackfill(c,opts,job,verified,failed,allowFetch=true){
 const refs=budgetRoadRefs(c,opts);let pending=0;
 for(const [key,ref] of refs){
  if(paused)break;
  if(verified.has(key))continue;
  const saved=await roadRead(ref);if(saved){if(!saved.persisted)job.sessionOnly=true;verified.add(key);continue}
  if(!allowFetch||job.requests>=BUDGET_BATCH_CALLS||failed.has(key)){pending++;continue}
  budgetStatus('Loading matching trip directions · '+(job.requests+1)+' / '+BUDGET_BATCH_CALLS+' · '+ref.label);
  try{job.freshSummary=false;const d=await roadFetch(ref,job);if(!d.persisted)job.sessionOnly=true;verified.add(key)}
  catch(e){if(e.stop)throw e;failed.add(key);pending++}
 }
 return {total:refs.size,pending}
}
async function runBudget(rebuild=false){
 if(running||archiveBusy||budgetBusy)return;
 let c,opts;try{c=config();opts=budgetSettings()}catch(e){budgetStatus(e.message);return}
 if(!all().length){budgetStatus('Import the trail library first.');return}
 try{localStorage.setItem('trail-atlas-budget-settings-v1',JSON.stringify({km:opts.km,month:opts.month,partial:opts.partial,sort:$('budgetSort').value,kind:$('budgetKind').value}))}catch(_){}
 saveSettings();paused=false;budgetReplanSerial++;budgetBusy=true;lock(true);BUDGET_CONTROLS.forEach(id=>$(id).disabled=true);$('budgetPause').disabled=false;
 const job={batch:true,stop:false,controller:null,requests:0,freshSummary:false},verified=new Set(),detailFailed=new Set();let status='',checked=0;
 try{
  // Do not overlap a manual preview load with search routing.
  if(roadDetailRun?.done)await roadDetailRun.done;
  if(!budgetRun||budgetRun.key!==budgetKey(c,opts)||(opts.partial&&budgetRun.indexed<budgetRun.indexTotal))budgetRun=await buildBudgetRun(c,opts,true);
  renderBudget();
  // Previously calculated trips may have distances but not directions. Complete those first.
  await budgetBackfill(c,opts,job,verified,detailFailed);
  for(const t of budgetRun.work){
   if(paused||job.requests>=BUDGET_BATCH_CALLS)break;
   if(readLeg(c,t.a,t.b)||budgetRun.failed.has(t.key))continue;
   budgetStatus('Checking roads + directions '+(job.requests+1)+' / '+BUDGET_BATCH_CALLS+' · '+t.label);
   try{const d=await budgetDetailedLeg(c,t.a,t.b,job);if(d?.details_version)verified.add(roadDetailKey({worker:c.worker,a:t.a,b:t.b}))}
   catch(e){if(e.stop)throw e;budgetRun.failed.add(t.key)}
   checked++;
   if(checked%4===0){renderBudget();await budgetBackfill(c,opts,job,verified,detailFailed)}
  }
  const left=budgetRun.work.filter(t=>!readLeg(c,t.a,t.b)&&!budgetRun.failed.has(t.key)).length;
  const details=await budgetBackfill(c,opts,job,verified,detailFailed,!paused);
  budgetDetailsPending={key:budgetRun.key,count:paused?null:details.pending};
  status=(paused?'Paused. ':'Search finished. ')+(opts.partial?budgetRun.indexed+'/'+budgetRun.indexTotal+' GPS files indexed'+(budgetRun.persisted?' and saved. ':'. '):'')+job.requests+' new ORS request(s); '+(paused?'saved road details kept. ':details.total-details.pending+' / '+details.total+' distinct matching road leg(s) have directions. ')+left+' unchecked road connection(s). '+(detailFailed.size?detailFailed.size+' direction request(s) failed; retry Check new roads. ':'')+(!paused&&(left||details.pending)?'Check new roads / Search next batch to continue.':'')+(job.sessionOnly?' Some directions could not be persisted; browser storage may be full.':'');
 }catch(e){budgetDetailsPending=null;status=(paused?'Paused. ':'Search stopped: '+e.message+'. ')+job.requests+' new ORS request(s). Successful road legs and directions stay cached.'}
 finally{budgetBusy=false;lock(false);BUDGET_CONTROLS.forEach(id=>$(id).disabled=false);$('budgetPause').disabled=true;budgetStatus(status||'Search complete');renderBudget()}
}
async function budgetDownload(r,button){
 if(!r||r.kind!=='partial')return;
 button.disabled=true;
 try{
  const x=all().find(x=>idOf(x)===r.id);if(!x)throw Error('Trail no longer in library.');
  const indexed=await getBudgetGeometry(false),sec=indexed.rows.find(v=>v.id===r.id)?.sections.find(v=>v.section===r.section);if(!sec||Math.max(r.start,r.end)>=sec.packed.length/3)throw Error('Track changed; find trips again.');
  let clip=[];for(let i=Math.min(r.start,r.end);i<=Math.max(r.start,r.end);i++)clip.push(budgetIndexPoint(sec,i).p);if(r.end<r.start)clip.reverse();
  if(r.retrace)clip=clip.concat(clip.slice(0,-1).reverse());
  const km=clip.slice(1).reduce((n,p,i)=>n+geo(clip[i],p),0);if(Math.abs(km-r.gps)>.001)throw Error('Track geometry changed; search again.');
  const xml='<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Trail Atlas" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>'+esc(r.name+' · '+r.title)+'</name><desc>Recorded GPS section only. Road connections are not included; verify access.</desc><trkseg>'+clip.map(p=>'<trkpt lat="'+p[1]+'" lon="'+p[0]+'"/>').join('')+'</trkseg></trk></gpx>';
  download(new Blob([xml],{type:'application/gpx+xml'}),'Trail_Atlas_'+r.id.replace(/[^a-zA-Z0-9_-]/g,'_')+'_budget_'+Math.round(r.total)+'km.gpx')
 }catch(e){budgetStatus(e.message)}finally{button.disabled=false}
}
function budgetCsv(){
 try{
  const c=config(),opts=budgetSettings(),kind=$('budgetKind').value;
  const rows=allBudgetOptions(c,opts).filter(r=>!kind||kind===r.kind).sort((a,b)=>budgetOrder(a,b,$('budgetSort').value));
  const quote=v=>'"'+String(v??'').replace(/^([=+@-])/,"'$1").replace(/"/g,'""')+'"';
  const header=['Base','Budget km','Trail','State','Type','Pattern','Total km','Remaining km','ORS road km','Recorded GPX riding km','Trail coverage km','Road hours','Estimated days','Quality','Added trails','Section','Entry lat','Entry lon','Exit lat','Exit lon','Turn lat','Turn lon'];
  const body=rows.map(r=>[$('home').value,opts.km,r.name,r.state,r.kind,r.pattern,r.total.toFixed(3),(opts.km-r.total).toFixed(3),r.road.toFixed(3),r.gps.toFixed(3),r.coverage.toFixed(3),(r.roadMin/60).toFixed(3),r.days?.join('–'),r.quality+(r.repair?' · inferred sequence':''),r.secondary,r.section===undefined?'':r.section+1,r.entry?.[1],r.entry?.[0],r.exit?.[1],r.exit?.[0],r.turn?.[1],r.turn?.[0]]);
  download(new Blob([[header,...body].map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'Trail_Atlas_Budget_'+opts.km+'km.csv')
 }catch(e){budgetStatus(e.message)}
}
function budgetPersistSettings(){try{const o=budgetSettings();localStorage.setItem('trail-atlas-budget-settings-v1',JSON.stringify({km:o.km,month:o.month,partial:o.partial,sort:$('budgetSort').value,kind:$('budgetKind').value}))}catch(_){}}
function budgetChange(){budgetShown=40;budgetPersistSettings();void replanBudget()}
function initBudget(){
 months.forEach((m,i)=>$('budgetMonth').add(new Option(m,String(i+1))));
 try{const s=JSON.parse(localStorage.getItem('trail-atlas-budget-settings-v1')||'{}');if(Number.isFinite(s.km)&&s.km>=10&&s.km<=50000&&s.km%10===0)$('budgetKm').value=s.km;if(Number.isInteger(s.month)&&s.month>=0&&s.month<=12)$('budgetMonth').value=String(s.month||'');if(typeof s.partial==='boolean')$('budgetPartial').checked=s.partial;if(BUDGET_SORTS.includes(s.sort))$('budgetSort').value=s.sort;if(['','full','partial','combined'].includes(s.kind))$('budgetKind').value=s.kind}catch(_){}
 $('openBudget').onclick=()=>{nav('budget');window.scrollTo(0,0)};
 $('budgetEditBase').onclick=()=>{if(typeof baseOpenPicker==='function')baseOpenPicker('budget');else{nav('planner');window.scrollTo(0,0)}};
 for(const [id,delta] of [['budgetMinus',-10],['budgetPlus',10]])$(id).onclick=()=>{let km=Number($('budgetKm').value)||500;$('budgetKm').value=Math.max(10,Math.min(50000,Math.round(km/10)*10+delta));budgetChange()};
 let budgetInputTimer; $('budgetKm').addEventListener('input',()=>{clearTimeout(budgetInputTimer);budgetInputTimer=setTimeout(budgetChange,180)});['budgetKm','budgetMonth','budgetPartial'].forEach(id=>$(id).addEventListener('change',budgetChange));
 ['budgetSort','budgetKind'].forEach(id=>$(id).addEventListener('change',()=>{budgetShown=40;budgetPersistSettings();renderBudget()}));
 $('budgetFind').onclick=()=>runBudget(true);$('budgetMore').onclick=()=>runBudget(false);
 $('budgetPause').onclick=()=>{paused=true;batchController?.abort();budgetStatus('Pausing…')};
 $('budgetCsv').onclick=budgetCsv;$('budgetShowMore').onclick=()=>{budgetShown+=40;renderBudget()};
 $('budgetResults').addEventListener('click',e=>{const b=e.target.closest('button.budgetClip');if(b)budgetDownload(budgetVisibleResults[Number(b.dataset.budgetRow)],b)});
}
initBudget();




