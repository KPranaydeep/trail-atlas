'use strict';
(() => {
 const root=$('hikes'), key='hikes-v1', levels=['Easy','Moderate','Hard'], crowds=['Quieter','Popular','Unknown'];
 const scenery=[...new Set(hikeCatalogue.flatMap(x=>x.scenery))].sort();
 const options=a=>a.map(s=>'<option>'+esc(s)+'</option>').join('');
 const linkTo=(url,label)=>`<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${label}</a>`;
 const time=m=>[Math.floor(m/60)?Math.floor(m/60)+'h':'',m%60?m%60+'m':''].filter(Boolean).join(' ')||'0m';
 const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
 const known=id=>hikeCatalogue.find(x=>x.id===id);
 const rows=()=>[...hikeCatalogue,...Object.values(entries).filter(e=>e.personal)];
 const entry=id=>entries[id]||{};
 const point=x=>entry(x.id).pin||x.pin;
 const pinString=p=>p?p[1]+', '+p[0]:'';
 const accessLink='https://aranyavihaara.karnataka.gov.in/';
 let entries={}, visible=[], roads=new Map(), active=false, job=null, generation=0, watch=null;
 let loaded=false,storageError='',writing=false;
 const ready=dbGet(key).then(data=>{entries=data||{};loaded=true}).catch(()=>{storageError='Hiking storage unavailable. Check browser storage before saving.'});
 function status(s){$('hStatus').textContent=s}
 function button(action,label,cls=''){return `<button type="button" class="${cls}" data-h="${action}">${label}</button>`}
 function install(){
  root.innerHTML=`<section class="panel">
   <div class="h-head"><h2>Ride &amp; hike</h2><strong id="hCount"></strong></div>
   <div class="h-head h-base"><div><small>Round trip from</small><br><strong id="hBase"></strong></div>
   <div class="h-row">${button('hoodi','Use Hoodi Circle')}${button('base','Change base')}${button('settings','Routing settings')}</div></div>
   <div class="h-row">
    <label class="h-search">Find a hike<input id="hQuery" type="search" placeholder="Hill, district or lake"></label></div>
   <details class="h-fold" id="hFilters"><summary>Difficulty, scenery, solitude &amp; history<span id="hFilterCount"></span></summary><div class="h-row">
    <label>Difficulty<select id="hLevel"><option value="">All levels</option>${options(levels)}</select></label>
    <label>Scenery<select id="hView"><option value="">All scenery</option>${options(scenery)}</select></label>
    <label>Solitude<select id="hCrowd"><option value="">Any</option>${options(crowds)}</select></label>
    <label>History<select id="hHistory"><option value="">All hikes</option><option>Unvisited</option><option>Visited</option><option>My GPX</option></select></label>
   </div></details>
   <details class="h-fold" id="hLimits"><summary>Trip limits<span id="hLimitCount"></span></summary><div class="h-row">
    <label>Road km · round trip<input type="number" min="10" step="10" placeholder="Any" id="hKm"></label>
    <label>Total hours<input type="number" min="0.5" step="0.5" placeholder="Any" id="hHours"></label>
    <label>Hiking hours<input type="number" min="0.5" step="0.5" placeholder="Any" id="hWalk"></label>
    <label>Breaks + transfers (min)<input type="number" min="0" step="5" value="30" id="hBuffer"></label>
   </div></details>
   <div class="actions">${button('batch','Check rides','primary')}${button('stop','Stop')}${button('clear','Reset filters')}${button('new','+ Add GPX hike')}</div>
   <p class="h-small">Checks send base and stops to your ORS Worker. Car routes may restrict bikes. Verify access and permits.</p>
   <div id="hStatus" role="status"></div>
   <form id="hAdd" class="hide h-fold"><h3>New private hike</h3>
    <div class="h-row"><label>Hike name<input name="title" required maxlength="90"></label><label>Full walk (min)<input type="number" required min="1" max="10080" name="minutes"></label>
    <label>Level<select name="level">${options(levels)}</select></label><label>Scenery<select name="view">${options([...scenery,'Other'])}</select></label>
    <label>Solitude<select name="crowd">${options(['Unknown','Quieter','Popular'])}</select></label></div>
    <p>Use a GPX you have permission to use. Enter the full walking time including return to your bike. Add a legal road stop separately.</p>
    <label>Walking track<input type="file" name="track" required accept=".gpx,application/gpx+xml"></label><button class="primary">Save hike</button>
   </form></section>
   <div class="h-head h-heading"><strong id="hSummary"></strong><select aria-label="Sort hikes" id="hSort"><option value="">Suggested</option><option>Least total time</option><option>Least road time</option><option>Fewest road km</option><option>Shortest walk</option></select></div>
   <div class="h-results" id="hCards"></div>
   <details class="h-fold"><summary>Access alerts · Cradle Lake excluded</summary>
    <p>The <a href="https://blrhikes.com/trail/117" target="_blank" rel="noopener">Cradle Lake listing</a> reports prohibited entry in a reserve forest. No pin, route or track is provided here. Check <a href="https://forests.tn.gov.in/pages/view/FAQs" target="_blank" rel="noopener">Tamil Nadu forest rules</a>.</p></details>
   <p class="h-small">Guide review · 2 Jan 2027. Difficulty, solitude and time are planning estimates. Check local conditions and booking availability. Public maps open online. Attach a permitted GPX to use a walking track offline. Use Backup to save tracks and visit history. Hoodi Circle location via <a href="https://mapcarta.com/N5631196665">Mapcarta</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>`;
  if(matchMedia('(min-width: 761px)').matches)$('hFilters').open=$('hLimits').open=true;
  $('hAdd').onsubmit=addHike;
  root.addEventListener('click',e=>{
   const b=e.target.closest('button[data-h]');
   if(b)act(b.dataset.h,b.closest('article'),b).catch(err=>report(err,b));
  });
  root.addEventListener('input',e=>{
   if(e.target.closest('#hCards, #hAdd'))return;
   if(!job)render();
  });
  root.addEventListener('toggle',e=>{
   const d=e.target;
   if(!d.dataset?.hmap||!d.isConnected)return;
   if(!d.open){if(d===watch?.detail)stopGps();previewCleanup(previewStates.get(d));previewStates.delete(d);return}
   const id=d.closest('article').dataset.id;
   previewRender(d,d.dataset.hmap==='road'?roadModel(id):walkModel(id));
  },true);
 }
 function report(err,b){
  status(err.message);
  const el=b?.closest('article')?.querySelector('.h-error');if(el)el.textContent=err.message;
 }
 function backup(){if(!loaded||writing)throw Error(storageError||'Wait for hiking storage to finish loading or saving.');return entries}
 async function save(next){
  if(!loaded||writing)throw Error(storageError||'Wait for the current save.');
  writing=true;
  try{await dbPut(key,next);entries=next}finally{writing=false}
 }
 async function patch(id,change){await save({...entries,[id]:{...entry(id),...change}})}
 function track(raw){
  if(typeof raw!=='string'||raw.length>8*1024*1024||/<!DOCTYPE/i.test(raw))throw Error('Use a GPX up to 8 MB without a document type.');
  const doc=new DOMParser().parseFromString(raw,'application/xml');
  if(doc.documentElement.localName!=='gpx'||doc.querySelector('parsererror'))throw Error('Invalid GPX document.');
  for(const el of doc.querySelectorAll('trkpt, rtept')){
   const lat=el.getAttribute('lat')?.trim(),lon=el.getAttribute('lon')?.trim();
   if(!lat||!lon||!validPoint([Number(lon),Number(lat)]))throw Error('Invalid walking coordinate.');
  }
  const parts=coordsFromTrack(raw,'gpx',false),km=parts.reduce((n,p)=>n+previewLength(p),0);
  if(!Number.isFinite(km)||km<.001)throw Error('No usable walking track found.');
  return {parts,km}
 }
 function validDate(v){return typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&v<=today()&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)}
 async function restore(data){
  await ready;
  const next={...entries};
  for(const [id,r] of Object.entries(data)){
   if(!r||(!known(id)&&!/^walk-[a-f0-9-]{36}$/.test(id)))continue;
   const old=entry(id), row={...old};
   if(!known(id)&&!old.personal){
    if(!levels.includes(r.level)||!crowds.includes(r.solitude)||!Number.isInteger(r.min)||r.min<1||r.min>10080)continue;
    const scene=r.scenery?.[0];
    Object.assign(row,{id,personal:true,name:String(r.name).slice(0,90),area:'Private hike',km:track(r.raw).km,min:r.min,level:r.level,solitude:r.solitude,access:'Check locally',scenery:[scenery.includes(scene)?scene:'Other']});
   }
   if(!row.raw&&r.raw){
    const {parts}=track(r.raw);
    if(known(id)?.pin&&geo(known(id).pin,parts[0][0])>10)throw Error('Check the walking track in this backup.');
    row.raw=r.raw;
   }
   if(!row.pin&&validPoint(r.pin)&&(!known(id)?.pin||geo(known(id).pin,r.pin)<=5))row.pin=r.pin;
   row.visits=[...new Set([...(old.visits||[]),...(Array.isArray(r.visits)?r.visits.filter(validDate):[])])].sort();
   next[id]=row;
  }
  await save(next);if(active)await refresh()
 }
 async function readFile(f){
  if(!f||!f.size||f.size>8*1024*1024)throw Error('Choose a walking GPX up to 8 MB.');
  const raw=await f.text();return {raw,...track(raw)}
 }
 async function addHike(ev){
  ev.preventDefault();const f=ev.target, data=new FormData(f);
  try{
   const {raw,km}=await readFile(data.get('track')),name=data.get('title').trim();
   if(!name)throw Error('Enter a name.');
   if(Object.values(entries).some(x=>x.raw===raw))throw Error('That track is already saved.');
   const id='walk-'+crypto.randomUUID();
   await patch(id,{id,name,area:'Private hike',personal:true,km,min:+data.get('minutes'),level:data.get('level'),solitude:data.get('crowd'),scenery:[data.get('view')],access:'Check locally',raw});
   f.reset();f.classList.add('hide');reset();$('hHistory').value='My GPX';await refresh();status('Saved on this device. Use Backup before clearing site data.');
  }catch(e){report(e)}
 }
 function reset(){
  for(const id of ['hQuery','hLevel','hView','hCrowd','hHistory','hKm','hHours','hWalk','hSort'])$(id).value='';
  $('hBuffer').value=30;
 }
 function limits(){
  const fields=['hKm','hHours','hWalk','hBuffer'].map($);
  if(!fields.every(el=>el.checkValidity()))return null;
  const [km,hours,walk,buffer]=fields.map(el=>Number(el.value));
  return {km:km||Infinity,hours:hours||Infinity,walk:walk||Infinity,buffer}
 }
 function match(x,limit){
  const history=$('hHistory').value,visited=!!entry(x.id).visits?.length;
  return [x.name,x.area,...x.scenery].join(' ').toLowerCase().includes($('hQuery').value.trim().toLowerCase())
   &&(!$('hLevel').value||$('hLevel').value===x.level)&&(!$('hCrowd').value||$('hCrowd').value===x.solitude)
   &&(!$('hView').value||x.scenery.includes($('hView').value))&&x.min<=limit.walk*60
   &&(!history||({Visited:visited,Unvisited:!visited,'My GPX':!!entry(x.id).raw})[history])
 }
 function refs(c,x){
  const p=point(x);
  return [{a:c.home,b:p,worker:c.worker},{a:p,b:c.home,worker:c.worker}];
 }
 function plan(x,L){
  const legs=roads.get(x.id);
  if(!legs?.every(v=>v.data))return null;
  const km=legs.reduce((n,v)=>n+v.data.distance_km,0);
  const ride=Math.ceil(legs.reduce((n,v)=>n+v.data.duration_min,0)),total=ride+x.min+L.buffer;
  const gap=legs.reduce((n,{ref,data})=>n+geo(ref.a,data.geometry[0])+geo(ref.b,data.geometry.at(-1)),0);
  return {km,ride,total,gap,within:km<=L.km&&total<=L.hours*60,legs}
 }
 function render(){
  stopGps();
  const L=limits(),list=rows(),sort=$('hSort').value;
  $('hBase').textContent=currentBase()?.label||'Choose a starting point';
  $('hCount').textContent=list.filter(x=>entry(x.id).visits?.length).length+' / '+list.length+' visited';
  $('hCards').innerHTML='';visible=[];
  const selectors=['hLevel','hView','hCrowd','hHistory'].map(id=>$(id).value).filter(Boolean);
  $('hFilterCount').textContent=selectors.length?' · '+selectors.join(' · '):'';
  const applied=[$('hKm').value&&$('hKm').value+' km',$('hHours').value&&$('hHours').value+'h total',$('hWalk').value&&$('hWalk').value+'h walk'].filter(Boolean);
  $('hLimitCount').textContent=applied.length?' · '+applied.join(' · '):'';
  if(!L){$('hSummary').textContent='Use steps of 10 km, ½ hour or 5 minutes.';controls();return}
  const found=list.filter(x=>match(x,L)),limited=isFinite(L.km)||isFinite(L.hours);
  let over=0, fits=0;
  const rank=(x,p)=>sort==='Shortest walk'?x.km:({'Least total time':p?.total,'Least road time':p?.ride,'Fewest road km':p?.km}[sort]??(sort?Infinity:0));
  for(const x of found){
   const p=plan(x,L);
   if((p&&!p.within)||(!p&&x.min+L.buffer>L.hours*60)){over++;continue}
   if(p?.within&&p.gap<=.1)fits++;
   visible.push({x,p,rank:rank(x,p)});
  }
  visible.sort((a,b)=>(limited?Number(!a.p)-Number(!b.p):0)||a.rank-b.rank);
  $('hSummary').textContent=limited?`${fits} fit · ${visible.length-fits} to verify · ${over} over limit`:`${visible.length} hikes · ${visible.filter(v=>v.p).length} rides cached`;
  $('hCards').innerHTML=visible.map(({x,p})=>card(x,p,L)).join('')||'<p>No hikes match. Try widening your limits.</p>';
  controls()
 }
 function mapBox(type,label){
  return `<details class="route-preview h-${type}" data-hmap="${type}"><summary>${label}</summary><div class="route-preview-body"></div></details>`
 }
 function card(x,p,L){
  const r=entry(x.id),visits=r.visits||[],pin=point(x);
  const links=[
   x.guide?linkTo('https://indiahikes.com/documented-trek/'+x.guide,'Indiahikes guide'):x.url?linkTo(x.url,'Official guide'):'',
   x.access==='Permit'?linkTo(accessLink,'Check permits'):x.permit?linkTo(x.permit,'Confirm booking'):'',
   x.map?linkTo('https://www.gaiagps.com/public/'+x.map+'/','Public trail map'):'',
   x.start?linkTo('https://maps.app.goo.gl/'+x.start,'Start point'):'',
   pin?linkTo('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(pinString(pin)),'Road pin'):''
  ].join('');
  return `<article data-id="${x.id}" class="card">
   <div class="h-head"><span class="h-small">${esc(x.area)}${visits.length?' · ✓ Visited':''}</span><span class="h-chip">${x.access}</span></div>
   <h3>${esc(x.name)}</h3>
   <div class="h-metrics"><span>${fmt(x.km)} km ${x.personal?'recorded':'walk'}</span><span>~${time(x.min)}</span><span>${x.level}</span></div>
   <div>${x.scenery.map(s=>'<span class="pill">'+esc(s)+'</span>').join(' ')} ${x.solitude!=='Unknown'?'<span class="pill">'+x.solitude+'</span>':''}</div>
   <p>${esc(x.note||'Confirm public access and a return route to the same parking point.')}</p>
   <div class="h-links">${links}</div>
   <p class="h-small">${r.pin?'Your road stop':esc(x.stop||'Parking')}${pin?' · '+pinString(pin):' · Add a confirmed road pin'}</p>
   ${p?`<div class="h-plan ${p.gap>.1?'over':''}"><strong>~${time(p.total)} total · ${fmt(p.km)} road km</strong><br>
    ${time(p.ride)} ride + ${time(x.min)} hike + ${time(L.buffer)} breaks
    <br><small>Out ${fmt(p.legs[0].data.distance_km)} km · Back ${fmt(p.legs[1].data.distance_km)} km · ${new Date(Math.min(...p.legs.map(l=>l.data.cached_at))).toLocaleDateString('en-IN')}</small>
    ${p.gap>.1?'<p>Verify '+fmt(p.gap)+' km of unrouted offsets. Totals exclude these gaps.</p>':''}
    ${p.legs.some(l=>!l.data.persisted)?'<p>Some directions are only in memory.</p>':''}</div>${mapBox('road','Ride map, directions &amp; road GPX')}`:
    pin?`<div class="actions">${button('ride','Check round trip','primary')}<small>Road time unverified</small></div>`:''}
   <details class="h-fold" ${!pin?'open':''}><summary>${pin?'Change road stop':'Set parking or meeting point'}</summary>
   <label>Legal road stop · latitude, longitude<input class="h-pin" placeholder="12.99189, 77.71518" value="${pinString(pin)}"></label>
   ${button('pin','Save pin')} ${r.pin?button('unpin',x.pin?'Use original':'Remove pin'):''}</details>
   <details class="h-fold" ${r.raw?'open':''}><summary>${r.raw?'✓ Offline walking track':'Attach walking GPX'}</summary>
   ${r.raw?`${mapBox('track','Walking map · offline')}<div class="actions">${button('gps','Locate me')}${button('download','Walking GPX')}${!x.personal?button('remove','Detach'):''}</div><p class="h-gps h-small" role="status"></p>`:
    '<p class="h-small">Save a permitted copy from your device. Road pins stay separate from the walking path.</p><input type="file" aria-label="Walking GPX" accept=".gpx,application/gpx+xml">'+button('attach','Save offline')}</details>
   <details class="h-fold"><summary>${visits.length?'Visits · '+visits.length+' · '+visits.at(-1):'Log a visit'}</summary>
   <div class="h-row"><label>Date in India<input type="date" max="${today()}" value="${today()}"></label>${button('visit','Log date')}</div>
   ${visits.slice().reverse().map(d=>'<div class="h-head">'+d+' '+button('forget','Remove '+d)+'</div>').join('')}</details>
   ${x.personal?'<div class="actions">'+button('delete','Delete private hike')+'</div>':''}
   <p role="status" class="warn h-error"></p></article>`
 }
 function roadModel(id){
  const x=rows().find(x=>x.id===id),list=roads.get(id);
  const m={title:x.name,pattern:'ride',lines:[],markers:[],sequence:'Base → road stop → base',notes:['Roads only. The walking track is separate. Check bike restrictions and access.']};
  previewMarker(m,list[0].ref.a,'Base','base');previewMarker(m,list[0].ref.b,'Road stop');
  list.forEach(({ref,data},i)=>{
   const l={label:i?'Back to base':'To road stop',km:data.distance_km,ref:{...ref,expectedKm:data.distance_km,expectedMin:data.duration_min}};
   roadAttach(l,data);m.lines.push(l);
  });
  return m
 }
 function walkModel(id){
  const x=rows().find(x=>x.id===id),{parts,km}=track(entry(id).raw);
  const m={title:x.name,pattern:'walk',lines:[],markers:[],walking:true,sequence:fmt(km)+' km recorded · '+parts.length+' segment(s)',notes:['Follow local signs. Segments can have gaps. Check the return to your bike separately.']};
  parts.forEach(p=>previewAdd(m,'primary',p,'Walk',previewLength(p)));
  previewMarker(m,parts[0][0],'Start');previewMarker(m,parts.at(-1).at(-1),'End');
  return m
 }
 function stopGps(){
  if(!watch)return;
  navigator.geolocation.clearWatch(watch.id);
  watch.btn.textContent='Locate me';watch.label.textContent='GPS stopped.';watch=null;
 }
 function locate(a,b){
  if(watch?.btn===b){stopGps();return}
  stopGps();
  if(!navigator.geolocation)throw Error('GPS unavailable in this browser.');
  const d=a.querySelector('.h-track'),label=a.querySelector('.h-gps');
  if(!d.open){d.open=true;d.addEventListener('toggle',()=>{if(d.open&&active&&d.isConnected)locate(a,b)},{once:true});return}
  d.open=true;label.textContent='Waiting for GPS…';b.textContent='Stop GPS';
  const token={detail:d,btn:b,label};
  watch=token;
  token.id=navigator.geolocation.watchPosition(pos=>{
   if(watch!==token)return;
   const state=previewStates.get(d);
   if(!state?.model)return;
   const p=[pos.coords.longitude,pos.coords.latitude],m=state.model;
   let nearest=Infinity;
   for(const l of m.lines)for(const q of l.points)nearest=Math.min(nearest,geo(q,p));
   m.markers=m.markers.filter(v=>v.kind!=='secondary');
   m.markers.push({kind:'secondary',labels:['You'],p});
   if(!token.fixed||p[0]<state.bounds.west||p[0]>state.bounds.east||p[1]<state.bounds.south||p[1]>state.bounds.north){
    state.bounds=previewBounds(m);token.fixed=true;
   }
   previewDraw(state);
   if(state.map){
    if(token.marker&&token.map===state.map)token.marker.setLatLng([p[1],p[0]]);
    else{token.map=state.map;token.marker=L.circleMarker([p[1],p[0]],{radius:7,color:'#8b48c2'}).addTo(state.map)}
   }
   label.textContent='GPS ±'+Math.round(pos.coords.accuracy)+' m · '+Math.round(nearest*1000)+' m to nearest recorded point · '+new Date(pos.timestamp).toLocaleTimeString()+'.';
  },err=>{if(watch===token){stopGps();label.textContent=err.message}},{enableHighAccuracy:true,maximumAge:5000,timeout:30000});
 }
 async function refresh(){
  const n=++generation;
  await ready;if(!active||n!==generation)return;
  let c;try{c=config()}catch(_){}
  const next=new Map();
  if(c)await Promise.all(rows().filter(point).map(async x=>{
   const pair=await Promise.all(refs(c,x).map(async ref=>({ref,data:await roadRead(ref)})));
   next.set(x.id,pair);
  }));
  if(!active||n!==generation)return;
  roads=next;render();
  if(storageError)status(storageError);
  else if(!job)status(!c?(currentBase()?'Set your HTTPS Worker in Routing settings.':'Select a base to calculate rides.'):'');
 }
 function controls(){
  const btn=root.querySelector('[data-h=batch]'),count=visible.filter(v=>point(v.x)&&!v.p).length;
  btn.textContent=count?'Check missing rides · '+count:'No pending rides';
  root.querySelectorAll('button[data-h],input,select,#hAdd button').forEach(el=>el.disabled=!!job);
  btn.disabled=!!job||!count;
  root.querySelector('[data-h=stop]').hidden=!job;
  root.querySelector('[data-h=stop]').disabled=!job;
  root.querySelector('[data-h=hoodi]').hidden=currentBase()?.id===baseId(12.99189,77.71518);
 }
 function stop(){if(job){job.stop=true;job.controller?.abort()}}
 async function check(items){
  if(job||running||roadDetailRun)throw Error('Another route is loading. Try again when it finishes.');
  if(!limits())throw Error('Check trip limits first.');
  const c=config();
  stopGps();
  let finish;
  job={controller:null,stop:false,done:new Promise(resolve=>{finish=resolve})};
  roadDetailRun=job;controls();
  const failures=[];let count=0;
  try{
   for(const x of items){
    if(job.stop||running)break;
    try{
     const pair=refs(c,x);
     if(samePoint(c.home,point(x)))throw Error('Choose a different stop from your base.');
     for(const [i,ref] of pair.entries()){
      if(job.stop||running)break;
      status(`${x.name} · ${i?'return':'outbound'} · ${count+1} of ${items.length}`);
      const data=await roadFetch(ref,job);
      routeCache[routeKey(c,ref.a,ref.b)]={distance_km:data.distance_km,duration_min:data.duration_min,cached_at:data.cached_at};
     }
     if(!job.stop&&!running)count++;
    }catch(e){if(!job.stop)failures.push(x.name+' · '+e.message);if(e.stop)break}
   }
  }finally{
   const stopped=job.stop||running;
   writeCache();job=null;roadDetailRun=null;finish();
   await refresh();
   if(active)status((stopped?'Paused. ':'')+count+' of '+items.length+' checked. '+failures.join(' · '));
  }
 }
 async function act(action,a,b){
  const id=a?.dataset.id,r=entry(id),x=rows().find(v=>v.id===id);
  if(action==='stop')return stop();
  if(action==='new'){
   if(!$('hAdd').classList.toggle('hide'))$('hAdd').elements.title.focus();
   return;
  }
  if(action==='base')return baseOpenPicker('hikes');
  if(action==='hoodi'){
   if(running)throw Error('Wait for routing to finish.');
   baseReturnTab='hikes';return applyBase(normalizeBase('Hoodi Circle',12.99189,77.71518))
  }
  if(action==='settings'){nav('planner');$('routingSettings').open=true;$('orsWorker').focus();return}
  if(action==='clear'){reset();return refresh()}
  if(action==='batch')return check(visible.filter(v=>!v.p&&point(v.x)).map(v=>v.x));
  if(action==='ride'){
   try{await check([x])}finally{
    const el=root.querySelector('article[data-id="'+id+'"]');
    if(el&&!el.querySelector('.h-plan'))el.querySelector('.h-error').textContent=$('hStatus').textContent;
    if(active&&!el)$('hSummary').scrollIntoView({block:'center'});
   }
   return;
  }
  if(action==='gps')return locate(a,b);
  if(action==='download')return download(new Blob([r.raw],{type:'application/gpx+xml'}),id+'.gpx');
  if(action==='pin'){
   const pin=validLatLon(a.querySelector('.h-pin').value);
   if(x.pin&&geo(x.pin,pin)>5)throw Error('That stop is over 5 km from the listed base. Check the pin.');
   await patch(id,{pin});
  }
  if(action==='unpin')await patch(id,{pin:null});
  if(action==='attach'){
   const {raw,parts}=await readFile(a.querySelector('[type=file]').files[0]);
   if(point(x)&&geo(point(x),parts[0][0])>5)throw Error('Track starts over 5 km from this road stop. Check the GPX or pin.');
   await patch(id,{raw});
  }
  if(action==='remove'&&confirm('Detach this walking GPX from the hike?'))await patch(id,{raw:null});
  if(action==='delete'&&confirm('Remove this private hike, its GPX and visits from this device?')){
   const next={...entries};delete next[id];await save(next);
  }
  if(action==='visit'){
   const date=a.querySelector('[type=date]').value;if(!validDate(date))throw Error('Choose a date up to today.');
   await patch(id,{visits:[...new Set([...(r.visits||[]),date])].sort()});
  }
  if(action==='forget')await patch(id,{visits:r.visits.filter(d=>d!==b.textContent.slice(-10))});
  const top=a.getBoundingClientRect().top,opened=[...a.querySelectorAll('details.h-fold')].map(el=>el.open);
  await refresh();
  const updated=root.querySelector('article[data-id="'+id+'"]');
  if(updated){
   updated.querySelectorAll('details.h-fold').forEach((el,i)=>{el.open=opened[i]});
   window.scrollBy(0,updated.getBoundingClientRect().top-top);
  }
 }
 function onTab(tab){
  active=tab==='hikes';
  if(!active){stopGps();stop();generation++;return}
  refresh().catch(report);
 }
 install();window.Hikes={backup,restore,onTab};
 if(location.hash==='#hikes'){nav('hikes');window.addEventListener('load',()=>requestAnimationFrame(()=>window.scrollTo(0,0)),{once:true})}
 window.addEventListener('hashchange',()=>{if(location.hash==='#hikes')nav('hikes')});
 window.addEventListener('pagehide',stopGps);
})();
