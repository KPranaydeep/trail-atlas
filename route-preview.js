'use strict';
// A private on-demand geographic preview. ORS details are explicitly requested and cached by road-details.js.
const PREVIEW_COLORS={primary:'#16805d',secondary:'#8b48c2',access:'#d07817',road:'#56778e','road-real':'#235fba',snap:'#ac762a',unknown:'#a33d42'};
const previewRawCache=new Map(),previewStates=new WeakMap(),previewOnline=new Set(),previewActive=new Set();
function previewSpec(x,pattern){return {id:idOf(x),pattern,kind:'full'}}
function journeyPreviewHtml(spec){
 return '<details class="route-preview" data-route-preview="'+esc(JSON.stringify(spec))+'"><summary>View route map</summary><div class="route-preview-body"><p class="muted">Expand to draw the recorded route.</p></div></details>'
}
function routeTablePreviewHtml(rows){
 const options=[];
 for(const r of rows)for(const code of [...new Set([r.chosen?.code||r.access?.[0]?.code,...codes])].filter(Boolean)){const o=r.options.find(v=>v.code===code),a=r.access?.find(v=>v.code===code);if(o?.available||a)options.push({id:idOf(r.x),pattern:code,kind:'full',label:(r.x.name||r.x.state)+' · '+code+' · '+fmt((o?.available?o:a).total)+' km'})}
 if(!options.length)return '';
 return '<details class="route-preview route-table-preview"><summary>View a route map from this table</summary><label>Trail and pattern</label><select class="route-table-select" aria-label="Trail and pattern">'+options.map(o=>'<option value="'+esc(JSON.stringify({id:o.id,pattern:o.pattern,kind:o.kind}))+'">'+esc(o.label)+'</option>').join('')+'</select><div class="route-preview-body"></div></details>'
}
function previewConnectionSpec(r){return {id:r.primary,kind:'combined',pattern:r.pattern,qs:r.qs.map(q=>({j:q.j,secondary:q.secondary,section:q.section,start:q.start,end:q.end,entry:q.entry,exit:q.exit,trailKm:q.trailKm}))}}
function previewBudgetSpec(r){return r.kind==='partial'?{kind:'partial',id:r.id,section:r.section,start:r.start,end:r.end,retrace:r.retrace,entry:r.entry,exit:r.exit,turn:r.turn,gps:r.gps}:r.kind==='combined'?r.preview: {id:r.id,kind:'full',pattern:r.pattern}}
function previewPointEq(a,b){return validPoint(a)&&validPoint(b)&&geo(a,b)<.002}
async function previewGeometry(x,merge=true){
 const key=JSON.stringify([budgetRecordStamp(x),merge]);
 if(previewRawCache.has(key)){const v=previewRawCache.get(key);previewRawCache.delete(key);previewRawCache.set(key,v);return v}
 const raw=await rawConnectedTrack(x),sections=coordsFromTrack(raw.text,raw.ext,merge);
 previewRawCache.set(key,sections);while(previewRawCache.size>3)previewRawCache.delete(previewRawCache.keys().next().value);return sections
}
function previewLength(pts){let km=0;for(let i=1;i<pts.length;i++)km+=geo(pts[i-1],pts[i]);return km}
function previewClip(pts,start,end,entry,exit,targetKm){
 if(!pts||!Number.isInteger(start)||!Number.isInteger(end)||Math.min(start,end)<0||Math.max(start,end)>=pts.length||start===end)throw Error('Recorded section changed. Recalculate this trip.');
 const clip=pts.slice(Math.min(start,end),Math.max(start,end)+1);if(start>end)clip.reverse();
 if(!previewPointEq(clip[0],entry)||!previewPointEq(clip.at(-1),exit)||Math.abs(previewLength(clip)-targetKm)>.02)throw Error('Recorded section no longer matches the calculated trip. Recalculate it.');
 return clip
}
function previewAdd(model,kind,points,label,km,extra={}){
 if(points.length<2||!points.every(validPoint)||points.every(p=>samePoint(p,points[0])))return;
 model.lines.push({kind,points,label,km,...extra});
}
function previewMarker(model,p,label,kind='primary'){if(!validPoint(p))return;const old=model.markers.find(m=>previewPointEq(m.p,p));if(old){if(!old.labels.includes(label))old.labels.push(label);return}model.markers.push({p,labels:[label],kind})}
function previewRoad(model,c,a,b,label,known=readLeg(c,a,b)){if(samePoint(a,b))return;const good=validLeg(known);previewAdd(model,good?'road':'unknown',[a,b],label,good?known.distance_km:null,good?{ref:{worker:c.worker,a,b,expectedKm:known.distance_km,expectedMin:known.duration_min}}:{})}
function previewRecordedAccess(model,sections,a,b,label,km,reverse=false){
 if(samePoint(a,b))return true;
 const hit=endpointPrefixes(sections,a,Math.max(0,km)+.01).get(pointKey(b));
 if(!hit||Math.abs(hit.km-km)>.025)return false;
 const s=sections[hit.section],pts=hit.reverse?s.slice(hit.at).reverse():s.slice(0,hit.at+1);
 previewAdd(model,'access',reverse?pts.slice().reverse():pts,label,hit.km);return true
}
function previewTrackPieces(sections){
 // Replicate the planner's <200 m merge groups, while keeping source sections
 // separate for drawing and GPX export. No artificial line across their gaps.
 const groups=[];
 for(const section of sections){const last=groups.at(-1);if(last&&geo(last.at(-1).at(-1),section[0])<.2)last.push(section);else groups.push([section])}
 return groups
}
function previewClipPieces(groups,section,start,end){
 const group=groups[section];if(!group)return [];
 const from=Math.min(start,end),to=Math.max(start,end);let offset=0,out=[];
 for(const p of group){const lo=Math.max(0,from-offset),hi=Math.min(p.length-1,to-offset);if(lo<=hi)out.push(p.slice(lo,hi+1));offset+=p.length}
 if(start>end)out=out.reverse().map(p=>p.slice().reverse());return out
}
function previewJoinPieces(model,kind,pieces,label){
 for(let i=0;i<pieces.length;i++){if(i&& !samePoint(pieces[i-1].at(-1),pieces[i][0])){
  const a=pieces[i-1].at(-1),b=pieces[i][0];previewAdd(model,'unknown',[a,b],'Unrouted break in recorded file',null);model.unmapped=true
 }previewAdd(model,kind,pieces[i],label,previewLength(pieces[i]))}
}
async function buildJourneyPreview(spec,c){
 if(!spec||!validPoint(c.home))throw Error('Select a base first.');
 const x=all().find(v=>idOf(v)===spec.id);if(!x)throw Error('Trail no longer in library.');
 const model={lines:[],markers:[],notes:[],title:x.name||x.state,sequence:'',gps:0,road:0,unmapped:false,pattern:spec.pattern||'partial'};
 const H=c.home;previewMarker(model,H,'Base','base');
 if(spec.kind==='partial'){
  const sections=await previewGeometry(x,false),end=spec.retrace?spec.turn:spec.exit,clip=previewClip(sections[spec.section],spec.start,spec.end,spec.entry,end,spec.gps/(spec.retrace?2:1));
  previewMarker(model,spec.entry,'Entry'+(spec.retrace?' / exit':''));previewMarker(model,end,spec.retrace?'Turnaround':'Exit');
  previewRoad(model,c,H,spec.entry,'Outbound road');previewAdd(model,'primary',clip,'Selected recorded section',previewLength(clip));
  if(spec.retrace)previewAdd(model,'primary',clip.slice().reverse(),'Recorded return section',previewLength(clip));
  previewRoad(model,c,spec.exit,H,'Return road');
  model.sequence=spec.retrace?'Base → Entry → Turnaround → Entry → Base':'Base → Entry → Exit → Base';
  if(spec.retrace)model.notes.push('The solid section is ridden twice, returning along the same recorded track.');
  return model
 }
 if(!codes.includes(spec.pattern))throw Error('Choose a journey pattern.');
 const p=makePlan(c,x),r=evaluate(c,p),roadOnly=r.options.find(o=>o.code===spec.pattern),access=accessPreview(c,p,r).find(o=>o.code===spec.pattern),combined=spec.kind==='combined';
 const source=await previewGeometry(x),groups=previewTrackPieces(await previewGeometry(x,false));
 if(groups.length!==source.length)throw Error('Recorded section geometry changed. Recalculate the journey.');
 const reverseGroups=g=>g.slice().reverse().map(parts=>parts.slice().reverse().map(s=>s.slice().reverse()));
 const primary=p.repair?p.repair.order.map(([i,d])=>{if(!groups[i])throw Error('Recorded section order changed.');return d?reverseGroups([groups[i]])[0]:groups[i]}):groups;
 const forward=spec.pattern==='A'||spec.pattern==='C',retrace=spec.pattern==='C'||spec.pattern==='D';
 previewMarker(model,p.pairs[forward?0:2][1],retrace?'Entry / exit':forward?'Entry / start':'Entry / finish');
 previewMarker(model,p.pairs[forward?3:1][0],retrace?'Turnaround':forward?'Exit / finish':'Exit / start');
 if(retrace)model.notes.push('Primary track is ridden twice; the far endpoint is the turnaround.');
 if(p.repair)model.notes.push('Preview uses the inferred section order shown in the result. Verify it before riding.');
 if(!roadOnly?.available&&!access)model.notes.push('Some road connections are unresolved. This is not a completed round trip.');
 const qByJ=new Map((combined?spec.qs||[]:[]).map(q=>[q.j,q])),expected=roadIndices(p,spec.pattern),used=new Set();
 async function transfer(j){
  used.add(j);const [a,b]=p.pairs[j],label=pairLabel(j),q=qByJ.get(j);
  if(q){
   const secondary=all().find(v=>idOf(v)===q.secondary);if(!secondary)throw Error('Added trail no longer in library.');
   const secs=await previewGeometry(secondary),clip=previewClip(secs[q.section],q.start,q.end,q.entry,q.exit,q.trailKm);
   const pieces=previewClipPieces(previewTrackPieces(await previewGeometry(secondary,false)),q.section,q.start,q.end);
   if(!pieces.length||!previewPointEq(pieces[0][0],clip[0])||!previewPointEq(pieces.at(-1).at(-1),clip.at(-1)))throw Error('Added trail sections changed; recalculate.');
   previewRoad(model,c,a,q.entry,label+' → added trail');previewJoinPieces(model,'secondary',pieces,secondary.name||secondary.state);previewRoad(model,c,q.exit,b,'Added trail → '+label);
   previewMarker(model,q.entry,'Added entry','secondary');previewMarker(model,q.exit,'Added exit','secondary');return
  }
  const leg=readLeg(c,a,b);if(leg){previewRoad(model,c,a,b,label,leg);return}
  const v=getAccess(c,x,a,b);if(!v){previewRoad(model,c,a,b,label,null);return}
  if(v.kind==='gps-junction'){
   const g=findGpsBridge(source,a,b);
   if(g&&previewPointEq(g.junction,v.route_from)&&Math.abs(g.km-v.access_km)<.025)previewAdd(model,'access',bridgePoints(source,g),'Recorded GPS gap connector',g.km);
   else{previewRoad(model,c,a,b,'Recorded connector unavailable',null);model.notes.push('A saved GPS junction could not be reconstructed from the current file.')}
  }else{
   const from=endpointPrefixes(source,a,6.3).get(pointKey(v.route_from)),to=endpointPrefixes(source,b,6.3).get(pointKey(v.route_to));
   const fromKm=samePoint(a,v.route_from)?0:from?.km,toKm=samePoint(b,v.route_to)?0:to?.km;
   const verified=Number.isFinite(fromKm)&&Number.isFinite(toKm)&&Math.abs(fromKm+toKm-v.access_km)<.025;
   if(verified)previewRecordedAccess(model,source,a,v.route_from,'Extra recorded access',fromKm);
   else previewRoad(model,c,a,v.route_from,'Unmapped access',null);
   previewRoad(model,c,v.route_from,v.route_to,label+' · access-assisted',v);
   if(verified)previewRecordedAccess(model,source,b,v.route_to,'Extra recorded access',toKm,true);
   else{previewRoad(model,c,v.route_to,b,'Unmapped access',null);model.notes.push('A saved extra access section could not be reconstructed.')}
  }
 }
 function verifyJoin(a,b,label){
  if(!previewPointEq(a,b)){previewAdd(model,'unknown',[a,b],label,null);model.unmapped=true}
 }
 async function pass(fwd){
  const ordered=fwd?primary:reverseGroups(primary);
  const start=p.pairs[fwd?0:2][1],end=p.pairs[fwd?3:1][0];verifyJoin(start,ordered[0][0][0],'Unmapped trail entry');
  for(let i=0;i<ordered.length;i++){
   previewJoinPieces(model,'primary',ordered[i],model.title+' recorded section');
   if(i===ordered.length-1)break;
   const a=ordered[i].at(-1).at(-1),b=ordered[i+1][0][0];
   const j=expected.find(j=>j>=4&&j%2===(fwd?0:1)&&!used.has(j)&&previewPointEq(p.pairs[j][0],a)&&previewPointEq(p.pairs[j][1],b));
   if(j!==undefined)await transfer(j);else verifyJoin(a,b,'Unmapped GPX segment break')
  }
  verifyJoin(ordered.at(-1).at(-1).at(-1),end,'Unmapped trail exit');
 }
 await transfer(forward?0:2);await pass(forward);if(retrace)await pass(!forward);await transfer(retrace?(forward?1:3):(forward?3:1));
 if(expected.some(j=>!used.has(j))){model.unmapped=true;model.notes.push('One or more planned GPX gap connections do not match the file geometry. Recheck section order; complete export is disabled.')}
 if(model.unmapped)model.notes.push('Recorded breaks are shown as unresolved links, not invented roads.');
 model.sequence=names[codes.indexOf(spec.pattern)].replaceAll('Home','Base')+(combined?' · includes added trail sections':'');
 return model
}
function previewBounds(model){
 const lines=typeof roadMapLines==='function'?roadMapLines(model):model.lines;
 let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
 for(const p of [...model.markers.map(m=>m.p),...lines.flatMap(l=>[l.points[0],l.points.at(-1)])]){west=Math.min(west,p[0]);east=Math.max(east,p[0]);south=Math.min(south,p[1]);north=Math.max(north,p[1])}
 for(const l of lines)for(const p of l.points){west=Math.min(west,p[0]);east=Math.max(east,p[0]);south=Math.min(south,p[1]);north=Math.max(north,p[1])}
 return {west,east,south,north}
}
function previewProjection(bounds,w,h,zoom=1,pan=[0,0]){
 const mid=[(bounds.west+bounds.east)/2,(bounds.south+bounds.north)/2],cos=Math.max(.02,Math.cos(mid[1]*Math.PI/180)),spanX=Math.max(.0001,(bounds.east-bounds.west)*cos),spanY=Math.max(.0001,bounds.north-bounds.south);
 const fit=Math.min(Math.max(20,w-82)/spanX,Math.max(20,h-82)/spanY),scale=fit*zoom;
 return {scale,mid,project:p=>[w/2+(p[0]-mid[0])*cos*scale+pan[0],h/2-(p[1]-mid[1])*scale+pan[1]]}
}
function previewDraw(state){
 const canvas=state.canvas,rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
 const w=rect.width,h=rect.height,dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#f3f7f3';ctx.fillRect(0,0,w,h);
 // A swipe through a map should not push the entire route off the screen.
 const {scale}=previewProjection(state.bounds,w,h,state.zoom);
 const b=state.bounds,cos=Math.max(.02,Math.cos((b.north+b.south)*Math.PI/360));
 const span=[(b.east-b.west)*cos,(b.north-b.south)];
 state.pan=state.pan.map((p,i)=>{
  const max=Math.max(0,(span[i]*scale-(i?h:w)+82)/2);
  return Math.min(max,Math.max(-max,p))
 });
 const {project}=previewProjection(b,w,h,state.zoom,state.pan);
 if(canvas.style)canvas.style.touchAction=state.zoom>1?'none':'pan-y';
 // Grid provides an unobstructed offline geographic view. North remains up.
 ctx.strokeStyle='#e2ebe3';ctx.lineWidth=1;
 for(let x=0;x<w;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}
 for(let y=0;y<h;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
 const sorted=(typeof roadMapLines==='function'?roadMapLines(state.model):state.model.lines).slice().sort((a,b)=>Number(!['road','road-real','unknown','snap'].includes(a.kind))-Number(!['road','road-real','unknown','snap'].includes(b.kind)));
 for(const l of sorted){ctx.strokeStyle=PREVIEW_COLORS[l.kind];ctx.lineWidth=['road','unknown','snap'].includes(l.kind)?2:3;ctx.setLineDash(['road','unknown','snap'].includes(l.kind)?[6,5]:[]);ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();let last=null;
  for(let i=0;i<l.points.length;i++){const p=project(l.points[i]);if(last&&i!==l.points.length-1&&Math.abs(p[0]-last[0])+Math.abs(p[1]-last[1])<.6)continue;if(!last)ctx.moveTo(...p);else ctx.lineTo(...p);last=p}ctx.stroke()
 }
 ctx.setLineDash([]);ctx.font='600 11px system-ui,sans-serif';
 const used=[];
 for(const m of state.model.markers){const [x,y]=project(m.p);if(x<0||x>w||y<0||y>h)continue;ctx.fillStyle=m.kind==='base'?'#18392f':PREVIEW_COLORS[m.kind]||PREVIEW_COLORS.primary;ctx.beginPath();ctx.arc(x,y,m.kind==='base'?6:4,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
  const label=m.labels.join(' / '),tw=Math.min(w-16,ctx.measureText(label).width+10),lx=Math.max(4,Math.min(w-tw-4,x+8));let ly=Math.max(6,Math.min(h-20,y-19));
  for(let t=0;t<4&&used.some(v=>lx<v.x+v.w&&lx+tw>v.x&&ly<v.y+17&&ly+17>v.y);t++)ly=Math.max(4,Math.min(h-21,ly+(ly>h-40?-20:20)));
  used.push({x:lx,y:ly,w:tw});ctx.fillStyle='#fffffff0';ctx.fillRect(lx,ly,tw,17);ctx.fillStyle='#17362b';ctx.fillText(label,lx+5,ly+12,tw-10);
 }
 ctx.fillStyle='#18392f';ctx.fillText('↑ N',9,15);
 const target=(w*.23)/scale*111.195,pow=10**Math.floor(Math.log10(Math.max(.00001,target))),km=[1,2,5,10].map(v=>v*pow).filter(v=>v<=target).at(-1)||pow,len=km/111.195*scale;
 ctx.strokeStyle='#18392f';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(12,h-14);ctx.lineTo(12+len,h-14);ctx.stroke();ctx.fillText(km>=1?Number(km.toPrecision(3))+' km':Math.round(km*1000)+' m',12,h-20)
}
function previewCleanup(state){if(typeof roadStopPreview==='function')roadStopPreview(state);if(state?.map){state.map.remove();state.map=null}if(state?.resize)state.resize.disconnect();if(state?.frame)cancelAnimationFrame(state.frame);previewOnline.delete(state);previewActive.delete(state)}
function previewRender(detail,model){
 const body=detail.querySelector('.route-preview-body'),kinds=new Set((typeof roadMapLines==='function'?roadMapLines(model):model.lines).map(l=>l.kind)),labels={primary:'Recorded trail',secondary:'Added recorded trail',access:'Extra recorded GPS access',road:'Road detail not loaded','road-real':'ORS road route',snap:'Unrouted access offset',unknown:'Unresolved / unmapped link'};
 body.innerHTML='<p class="route-sequence">'+esc(model.sequence)+'</p><div class="route-frame"><canvas class="route-canvas" role="img" aria-label="Geographic preview of the selected journey. Solid coloured lines show recorded GPS tracks and loaded ORS road routes. Dashed lines are unresolved or schematic connections."></canvas><div class="route-zoom"><button type="button" data-preview-zoom="in" aria-label="Zoom in">+</button><button type="button" data-preview-zoom="out" aria-label="Zoom out">−</button><button type="button" data-preview-zoom="fit">Fit</button></div></div><div class="route-legend">'+[...kinds].map(k=>'<span><i class="route-swatch '+(['road','unknown','snap'].includes(k)?'dashed':'')+'" style="--route-colour:'+PREVIEW_COLORS[k]+'"></i>'+esc(labels[k])+'</span>').join('')+'</div><p class="muted route-fine">Blue solid lines follow ORS road geometry. Dashed links are schematic or unrouted. Zoom in to drag on touchscreens. Fit resets the view.</p>'+model.notes.map(n=>'<p class="warn route-fine">'+esc(n)+'</p>').join('')+(!model.walking&&typeof roadDetailPanelHtml==='function'?roadDetailPanelHtml(model):'')+'<button type="button" class="route-street-toggle">Show street map (online)</button><div class="route-street hide"></div><p class="route-map-status muted route-fine" aria-live="polite"></p>';
 const state={detail,model,canvas:body.querySelector('canvas'),bounds:previewBounds(model),zoom:1,pan:[0,0],map:null,frame:null};
 previewStates.set(detail,state);previewActive.add(state);const draw=()=>{if(state.frame)cancelAnimationFrame(state.frame);state.frame=requestAnimationFrame(()=>{state.frame=null;previewDraw(state)})};
 state.resize=new ResizeObserver(draw);state.resize.observe(state.canvas);draw();
 body.querySelectorAll('[data-preview-zoom]').forEach(b=>b.onclick=()=>{const v=b.dataset.previewZoom;if(v==='fit'){state.zoom=1;state.pan=[0,0]}else{state.zoom=Math.max(.5,Math.min(40,state.zoom*(v==='in'?1.5:1/1.5)));}draw()});
 let drag=null;const cv=state.canvas;
 cv.addEventListener('pointerdown',e=>{if(state.zoom<=1)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,p:state.pan.slice()};cv.setPointerCapture(e.pointerId)});
 cv.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){state.pan=[drag.p[0]+e.clientX-drag.x,drag.p[1]+e.clientY-drag.y];draw()}});
 for(const t of ['pointerup','pointercancel','lostpointercapture'])cv.addEventListener(t,()=>{drag=null});
 body.querySelector('.route-street-toggle').onclick=()=>previewStreet(state);if(typeof roadPanelWire==='function')roadPanelWire(state);
}
async function previewStreet(state){
 const body=state.detail.querySelector('.route-preview-body'),el=body.querySelector('.route-street'),btn=body.querySelector('.route-street-toggle'),status=body.querySelector('.route-map-status');
 if(state.map){state.map.remove();state.map=null;previewOnline.delete(state);el.classList.add('hide');btn.textContent='Show street map (online)';status.textContent='';return}
 btn.disabled=true;status.textContent='Loading online map…';el.classList.remove('hide');
 try{
  const L=await loadBaseMapLibrary();if(!state.detail.isConnected||!state.detail.open||previewStates.get(state.detail)!==state)return;
  const map=L.map(el,{scrollWheelZoom:false,maxZoom:19});state.map=map;previewOnline.add(state);
  let loaded=false;const layer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',updateWhenIdle:true,keepBuffer:1});
  layer.on('tileload',()=>{loaded=true;status.textContent='Online background · dashed links are schematic. Map tiles reveal the viewed area; GPX stays local.'});layer.on('tileerror',()=>{if(!loaded)status.textContent='Background tiles unavailable. Recorded overlay and offline preview remain available.'});layer.addTo(map);
  for(const l of (typeof roadMapLines==='function'?roadMapLines(state.model):state.model.lines).slice().sort((a,b)=>Number(!['road','road-real','unknown','snap'].includes(a.kind))-Number(!['road','road-real','unknown','snap'].includes(b.kind)))){
   const line=L.polyline(l.points.map(p=>[p[1],p[0]]),{color:PREVIEW_COLORS[l.kind],weight:4,opacity:.9,dashArray:['road','unknown','snap'].includes(l.kind)?'7 7':null}).addTo(map);
   const tip=document.createElement('span');tip.textContent=l.label+(l.km!==null&&Number.isFinite(l.km)?' · '+fmt(l.km)+' km':'')+(['road','unknown','snap'].includes(l.kind)?' (schematic link)':'');line.bindTooltip(tip)
  }
  for(const m of state.model.markers){const tip=document.createElement('span');tip.textContent=m.labels.join(' / ');L.circleMarker([m.p[1],m.p[0]],{radius:m.kind==='base'?7:5,color:'#fff',weight:2,fillColor:m.kind==='base'?'#18392f':PREVIEW_COLORS[m.kind],fillOpacity:1}).addTo(map).bindTooltip(tip,{permanent:true,direction:'top'})}
  const b=state.bounds;map.fitBounds([[b.south,b.west],[b.north,b.east]],{padding:[22,22],maxZoom:15});btn.textContent='Hide street map';status.textContent='Online tiles show the area to OpenStreetMap; your GPX overlay stays in this browser.';setTimeout(()=>state.map?.invalidateSize(),100)
 }catch(e){if(state.map){state.map.remove();state.map=null}el.classList.add('hide');status.textContent='Street map unavailable. Use the offline preview.'}finally{btn.disabled=false}
}
async function openJourneyPreview(detail){
 const body=detail.querySelector('.route-preview-body');if(!body)return;
 previewCleanup(previewStates.get(detail));const token={detail};previewStates.set(detail,token);body.innerHTML='<p class="muted" role="status">Drawing recorded route…</p>';
 try{const spec=JSON.parse(detail.classList.contains('route-table-preview')?detail.querySelector('select').value:detail.dataset.routePreview),c=config(),model=await buildJourneyPreview(spec,c);
 if(typeof roadHydrate==='function')await roadHydrate(model);
 if(detail.isConnected&&detail.open&&previewStates.get(detail)===token)previewRender(detail,model)
 }catch(e){if(detail.isConnected&&detail.open&&previewStates.get(detail)===token)body.innerHTML='<p class="warn">'+esc(e.message||'Map preview unavailable.')+'</p>'}
}
document.addEventListener('toggle',e=>{const d=e.target;if(!d.matches?.('details.route-preview')||d.dataset?.hmap)return;if(d.open)openJourneyPreview(d);else{previewCleanup(previewStates.get(d));previewStates.delete(d)}},true);
document.addEventListener('change',e=>{if(e.target.matches?.('.route-table-select')){const d=e.target.closest('details.route-preview');if(d?.open)openJourneyPreview(d)}});
new MutationObserver(()=>{for(const st of previewActive)if(!st.detail.isConnected||!st.detail.open)previewCleanup(st)}).observe(document.body,{subtree:true,childList:true});

// Inline application initialization runs before this module; populate any already-computed visible cards.
if(!$('planner').classList.contains('hide'))renderPlanner();

