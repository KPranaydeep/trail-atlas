'use strict';
// Distance-budget planning. Geometry and preferences remain on this device.
// Straight-line distances are lower bounds for candidate selection only;
// every displayed road transfer must have an ORS result.
const BUDGET_BATCH_CALLS=32;
const BUDGET_MIN_SECTION=.05;
let budgetRun=null,budgetBusy=false,budgetVisibleResults=[],budgetShown=40;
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
   rows.push({id:r.primary,name:primary.name||primary.state,state:primary.state,season:primary.published_season||'Season unknown',kind:'combined',title:'Connected · '+r.pattern,pattern:r.pattern,total:r.total,road:r.roadKm,gps,coverage:original+r.trail,roadMin:r.roadMin,days:r.days,quality:'ORS road legs',secondary:r.qs.map(q=>search.records.get(q.secondary)?.name||q.secondary).join(' + ')});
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
function budgetSection(points,home,limit,section){
 if(points.length<2)return null;
 const spacing=Math.min(2,Math.max(.2,limit/150));
 let cumulative=0,minDistance=Infinity,nearestPoint=null,lastSample=0;
 const samples=[{p:points[0],i:0,k:0,d:geo(home,points[0])}];
 for(let i=0;i<points.length;i++){
  if(i)cumulative+=geo(points[i-1],points[i]);
  const d=geo(home,points[i]);
  if(d<minDistance){minDistance=d;nearestPoint={p:points[i],i,k:cumulative,d}}
  if(i&&((cumulative-lastSample>=spacing)||i===points.length-1)){samples.push({p:points[i],i,k:cumulative,d});lastSample=cumulative}
 }
 if(cumulative<BUDGET_MIN_SECTION||minDistance*2>limit+1e-9)return null;
 // Include the actual closest recorded vertex, not only sampled vertices.
 if(!samples.some(x=>x.i===nearestPoint.i))samples.push(nearestPoint);
 samples.sort((a,b)=>a.i-b.i);
 const feasible=samples.filter(x=>x.d*2<=limit+1e-9),chosen=[];
 const add=x=>{if(x&&!chosen.some(v=>v.i===x.i))chosen.push(x)};
 add(nearestPoint);
 // Broad spread plus near-base coverage: up to 24 distinct access anchors per section.
 const edge=(p,q)=>Math.abs(p.k-q.k);
 const partners=feasible.filter(x=>budgetFits(nearestPoint.d+x.d+edge(x,nearestPoint),limit));
 add(partners.slice().sort((a,b)=>edge(b,nearestPoint)-edge(a,nearestPoint))[0]);
 for(let i=0;i<8;i++)add(feasible[Math.round(i*(feasible.length-1)/7)]);
 const near=feasible.slice().sort((a,b)=>a.d-b.d),sep=Math.max(.5,Math.min(30,limit/30));
 for(const q of near){if(chosen.length>=18)break;if(chosen.every(x=>edge(q,x)>=sep))add(q)}
 for(const q of near){if(chosen.length>=24)break;add(q)}
 return {section,total:cumulative,samples,anchors:chosen,nearest:minDistance}
}
async function buildBudgetRun(c,opts){
 const rows=[],errors=[];let n=0;
 if(opts.partial){
  const records=all().filter(x=>budgetMonthOK(x,opts.month));
  for(const r of records){
   if(paused)throw Error('Paused');
   budgetStatus('Reading recorded trails '+(++n)+' / '+records.length+' · '+(r.name||r.state));
   try{
    const raw=await rawConnectedTrack(r),sections=coordsFromTrack(raw.text,raw.ext,false),indexed=[];
    for(let i=0;i<sections.length;i++){const sec=budgetSection(sections[i],c.home,opts.km,i);if(sec)indexed.push(sec)}
    if(indexed.length)rows.push({id:idOf(r),sections:indexed})
   }catch(e){errors.push({name:r.name||r.state,error:e.message})}
   await sleep(0)
  }
 }
 const byId=new Map(all().map(x=>[idOf(x),x]));
 const sectionQueue=[];
 for(const row of rows)for(const sec of row.sections)sectionQueue.push({row,sec});
 sectionQueue.sort((a,b)=>a.sec.nearest-b.sec.nearest);
 const full=fullBudgetTasks(c,opts),work=[],seen=new Set();
 const add=(a,b,label)=>{const key=routeKey(c,a,b);if(!seen.has(key)){seen.add(key);work.push({a,b,key,label})}};
 // First check a feasible anchor for each section; then complete promising full patterns
 // and other anchor pairs. All requests are directional and reuse the same ORS cache.
 for(const {row,sec} of sectionQueue){const v=sec.anchors[0];if(v){const label=byId.get(row.id)?.name||row.id;add(c.home,v.p,label);add(v.p,c.home,label)}}
 for(const t of full)add(t.a,t.b,t.label);
 for(let i=1;i<24;i++)for(const {row,sec} of sectionQueue){const v=sec.anchors[i];if(v){const label=byId.get(row.id)?.name||row.id;add(c.home,v.p,label);add(v.p,c.home,label)}}
 return {key:budgetKey(c,opts),rows,work,failed:new Set(),errors}
}
function partialBudgetOptions(c,opts,run){
 if(!opts.partial||!run||run.key!==budgetKey(c,opts))return [];
 const records=new Map(all().map(x=>[idOf(x),x])),results=[];
 for(const row of run.rows){
  const x=records.get(row.id);if(!x)continue;
  const common={kind:'partial',id:row.id,name:x.name||x.state,state:x.state,season:x.published_season||'Season unknown',quality:'ORS road legs',repair:false};
  const picks=[];
  for(const sec of row.sections){
   const anchors=sec.anchors.map(v=>({...v,out:readLeg(c,c.home,v.p),back:readLeg(c,v.p,c.home)}));
   const build=(a,b,out,back,retrace)=>{
    if(!validLeg(out)||!validLeg(back)||a.i===b.i)return;
    const coverage=Math.abs(a.k-b.k),gps=coverage*(retrace?2:1),road=out.distance_km+back.distance_km,total=road+gps;
    // Do not imply an unrecorded jump between different original GPX sections.
    if(coverage<BUDGET_MIN_SECTION||!budgetFits(total,opts.km))return;
    const roadMin=out.duration_min+back.duration_min,exit=retrace?a:b;
    picks.push({...common,section:sec.section,start:a.i,end:b.i,retrace,title:retrace?'Partial · out and back':'Partial · cross section',pattern:retrace?'Out and back':'Single pass',total,road,gps,coverage,roadMin,days:[budgetDays(c,roadMin,gps,opts.daily)],entry:a.p,exit:exit.p,turn:retrace?b.p:null,outbound:out.distance_km,returnKm:back.distance_km});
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
    let left=null,right=null;
    for(const b of sec.samples)if(Math.abs(a.k-b.k)<=remaining+1e-9){
     if(b.i<a.i&&(!left||b.k<left.k))left=b;
     if(b.i>a.i&&(!right||b.k>right.k))right=b;
    }
    if(left)build(a,left,a.out,a.back,true);if(right)build(a,right,a.out,a.back,true);
   }
  }
  // Keep useful alternatives per trail and mode, not hundreds of nearly identical clips.
  // Three objectives retain distance coverage, closest match and shortest option.
  const seen=new Set();
  for(const mode of [false,true])for(const sort of ['coverage','closest','shortest']){
   const best=picks.filter(v=>v.retrace===mode).sort((a,b)=>budgetOrder(a,b,sort))[0];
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
  return '<article class="trip-card"><div class="trip-top"><div><h3>'+esc(r.name)+'</h3><div class="muted">'+esc(r.title)+' · '+esc(r.season)+'</div></div><div class="trip-km">'+fmt(r.total)+' km</div></div><p class="tie">'+fmt(Math.max(0,opts.km-r.total))+' km remaining</p><div class="journey-row"><strong>'+fmt(r.coverage)+' km recorded trail coverage</strong><div>'+fmt(r.road)+' road km · '+fmt(r.gps)+' GPX riding km</div><div class="muted">'+fmt(r.roadMin/60)+' road hours · '+esc(days)+'</div></div><p class="'+(r.quality.startsWith('GPS-assisted')||r.repair?'warn':'muted')+'">'+esc(r.quality)+(r.repair?' · inferred sequence; review':'')+'</p>'+(r.secondary?'<p>Added trail(s): '+esc(r.secondary)+'</p>':'')+coords+'</article>'
 }).join('')
}
function renderBudget(){
 let c,opts;try{c=config();opts=budgetSettings()}catch(e){$('budgetBase').textContent=$('home').value.trim()||'No base configured';$('budgetStats').innerHTML='';$('budgetResults').innerHTML='<p class="muted">'+esc(e.message)+'</p>';return}
 $('budgetBase').textContent=($('home').value.trim()||'Selected base')+' · '+c.home[1].toFixed(5)+', '+c.home[0].toFixed(5);
 const current=budgetRun?.key===budgetKey(c,opts)?budgetRun:null,rows=allBudgetOptions(c,opts),kind=$('budgetKind').value,sort=$('budgetSort').value;
 const filtered=rows.filter(r=>!kind||kind===r.kind).sort((a,b)=>budgetOrder(a,b,sort));
 const pending=current?current.work.filter(t=>!readLeg(c,t.a,t.b)&&!current.failed.has(t.key)).length:null;
 $('budgetStats').innerHTML=[['Matching trails',new Set(rows.map(r=>r.id)).size],['Full options',rows.filter(r=>r.kind==='full').length],['Partial options',rows.filter(r=>r.kind==='partial').length],['Most trail coverage',rows.length?fmt(Math.max(...rows.map(r=>r.coverage)))+' km':'—']].map(([k,v])=>'<div class="stat"><strong>'+esc(v)+'</strong><small>'+esc(k)+'</small></div>').join('');
 $('budgetCount').textContent=filtered.length+' option(s) within '+fmt(opts.km)+' km'+(pending===null?' · cached full/connected trips first': ' · '+pending+' candidate road connection(s) still to check')+(current?.errors.length?' · '+current.errors.length+' track reading error(s)':'')+'.';
 budgetVisibleResults=filtered.slice(0,budgetShown);
 $('budgetResults').innerHTML=budgetRowsHtml(budgetVisibleResults,opts)||(current?'<p class="muted">No computed trip fits this budget yet. Search more candidates, increase kilometres, select another base or clear the month filter.</p>':'<p class="muted">Tap Find trips to check reachable recorded sections and missing road connections.</p>');
 $('budgetShowMore').classList.toggle('hide',filtered.length<=budgetShown);
 $('budgetMore').disabled=running||!current||pending===0;
 $('budgetFind').disabled=running;
 $('budgetPause').disabled=!budgetBusy;
}
async function runBudget(rebuild=false){
 if(running||archiveBusy||budgetBusy)return;
 let c,opts;try{c=config();opts=budgetSettings()}catch(e){budgetStatus(e.message);return}
 if(!all().length){budgetStatus('Import the trail library first.');return}
 try{localStorage.setItem('trail-atlas-budget-settings-v1',JSON.stringify({km:opts.km,month:opts.month,partial:opts.partial,sort:$('budgetSort').value,kind:$('budgetKind').value}))}catch(_){}
 saveSettings();paused=false;budgetBusy=true;lock(true);BUDGET_CONTROLS.forEach(id=>$(id).disabled=true);$('budgetPause').disabled=false;let status='',calls=0;
 try{
  if(rebuild||!budgetRun||budgetRun.key!==budgetKey(c,opts))budgetRun=await buildBudgetRun(c,opts);
  renderBudget();
  for(const t of budgetRun.work){
   if(paused||calls>=BUDGET_BATCH_CALLS)break;
   if(readLeg(c,t.a,t.b)||budgetRun.failed.has(t.key))continue;
   budgetStatus('Checking '+(calls+1)+' / '+BUDGET_BATCH_CALLS+' · '+t.label);calls++;
   try{await requestLeg(c,t.a,t.b)}catch(e){if(e.stop)throw e;budgetRun.failed.add(t.key)}
   if(calls%4===0)renderBudget();
  }
  const left=budgetRun.work.filter(t=>!readLeg(c,t.a,t.b)&&!budgetRun.failed.has(t.key)).length;
  status=(paused?'Paused. ':'Search finished. ')+calls+' new ORS request(s); '+budgetRun.failed.size+' unavailable connection(s); '+left+' shortlisted road connection(s) remain. '+(left?'Search next batch to check more.':'No more candidates in this shortlist.');
 }catch(e){status=(paused?'Paused. ':'Search stopped: '+e.message+'. ')+'Successful road legs stay cached.'}
 finally{budgetBusy=false;lock(false);BUDGET_CONTROLS.forEach(id=>$(id).disabled=false);$('budgetPause').disabled=true;budgetStatus(status||'Search complete');renderBudget()}
}
async function budgetDownload(r,button){
 if(!r||r.kind!=='partial')return;
 button.disabled=true;
 try{
  const x=all().find(x=>idOf(x)===r.id);if(!x)throw Error('Trail no longer in library.');
  const raw=await rawConnectedTrack(x),sections=coordsFromTrack(raw.text,raw.ext,false),sec=sections[r.section];if(!sec||Math.max(r.start,r.end)>=sec.length)throw Error('Track changed; search again.');
  let clip=sec.slice(Math.min(r.start,r.end),Math.max(r.start,r.end)+1);if(r.end<r.start)clip.reverse();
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
function budgetChange(){
 budgetShown=40;renderBudget();
 if(!budgetBusy)budgetStatus('Budget changed. Current cached matches shown; find trips to search recorded sections for this distance.');
}
function initBudget(){
 months.forEach((m,i)=>$('budgetMonth').add(new Option(m,String(i+1))));
 try{const s=JSON.parse(localStorage.getItem('trail-atlas-budget-settings-v1')||'{}');if(Number.isFinite(s.km)&&s.km>=10&&s.km<=50000&&s.km%10===0)$('budgetKm').value=s.km;if(Number.isInteger(s.month)&&s.month>=0&&s.month<=12)$('budgetMonth').value=String(s.month||'');if(typeof s.partial==='boolean')$('budgetPartial').checked=s.partial;if(['coverage','closest','shortest'].includes(s.sort))$('budgetSort').value=s.sort;if(['','full','partial','combined'].includes(s.kind))$('budgetKind').value=s.kind}catch(_){}
 $('openBudget').onclick=()=>{nav('budget');window.scrollTo(0,0)};
 $('budgetEditBase').onclick=()=>{nav('planner');window.scrollTo(0,0)};
 for(const [id,delta] of [['budgetMinus',-10],['budgetPlus',10]])$(id).onclick=()=>{let km=Number($('budgetKm').value)||500;$('budgetKm').value=Math.max(10,Math.min(50000,Math.round(km/10)*10+delta));budgetChange()};
 ['budgetKm','budgetMonth','budgetPartial'].forEach(id=>$(id).addEventListener('change',budgetChange));
 ['budgetSort','budgetKind'].forEach(id=>$(id).addEventListener('change',()=>{budgetShown=40;renderBudget()}));
 $('budgetFind').onclick=()=>runBudget(true);$('budgetMore').onclick=()=>runBudget(false);
 $('budgetPause').onclick=()=>{paused=true;batchController?.abort();budgetStatus('Pausing…')};
 $('budgetCsv').onclick=budgetCsv;$('budgetShowMore').onclick=()=>{budgetShown+=40;renderBudget()};
 $('budgetResults').addEventListener('click',e=>{const b=e.target.closest('button.budgetClip');if(b)budgetDownload(budgetVisibleResults[Number(b.dataset.budgetRow)],b)});
}
initBudget();
