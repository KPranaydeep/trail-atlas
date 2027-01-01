const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
const path=require('path'),root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1],src=fs.readFileSync(path.join(root,'route-preview.js'),'utf8');
function span(a,b){const x=html.indexOf(a),y=html.indexOf(b,x+1);assert(x>=0&&y>x);return html.slice(x,y)}
const ctx=vm.createContext({
 console, setTimeout, devicePixelRatio:1,
 document:{addEventListener(){},body:{}},MutationObserver:class{observe(){}},
 $:()=>({classList:{contains:()=>true}}),
});
const code=`
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=x=>String(Math.round(x*10)/10),codes=['A','B','C','D'],names=['Home → Start → Finish → Home','Home → Finish → Start → Home','Home → Start → Finish → Start → Home','Home → Finish → Start → Finish → Home'];
const idOf=x=>x.id,trailLonLat=p=>[p[1],p[0]],all=()=>records;
${span('function hav(','function parseCoords(')}
${span('const xy=p=>','async function rawConnectedTrack(')}
${span('function roadIndices(','function legName(')}
${span('const GPS_BRIDGE_LIMIT_KM=','function storeGpsBridge(')}
${span('function pairLabel(','function legDiagnostics(')}
const samePoint=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const validLeg=x=>x&&Number.isFinite(x.distance_km)&&Number.isFinite(x.duration_min);
const readLeg=(c,a,b)=>unresolved&&samePoint(a,c.home)&&samePoint(b,first)?null:{distance_km:geo(a,b)*1.25,duration_min:geo(a,b)*1.5};
const getAccess=(c,x,a,b)=>accessOverride?.(a,b)||null,accessPreview=()=>[];
let unresolved=false,accessOverride=null;
const H=[79.95,17],first=[80.1,17.1],finish=[80.4,17.25],c={home:H};
const pts=[[first,[80.16,17.12],[80.2,17.14]],[[80.3,17.19],[80.34,17.21],finish]];
const spts=[[[79.98,17.05],[80.02,17.07],[80.08,17.08]]];
const make=(id,sections)=>({id,name:id,raw:'<gpx><trk>'+sections.map(s=>'<trkseg>'+s.map(p=>'<trkpt lon="'+p[0]+'" lat="'+p[1]+'"/>').join('')+'</trkseg>').join('')+'</trk></gpx>',ext:'gpx',sections});
const records=[make('Primary',pts),make('Secondary',spts)];
const rawConnectedTrack=async x=>({text:x.raw,ext:x.ext}),budgetRecordStamp=x=>x.id;
const makePlan=(c,x)=>{const s=x.sections[0][0],f=x.sections.at(-1).at(-1),gaps=x.sections.slice(1).map((ss,i)=>({from:xy(x.sections[i].at(-1)),to:xy(ss[0])})),pairs=[[H,s],[s,H],[H,f],[f,H]];for(const g of gaps)pairs.push([trailLonLat(g.from),trailLonLat(g.to)],[trailLonLat(g.to),trailLonLat(g.from)]);return {x,pairs,gaps,repair:null}};
const evaluate=()=>({options:codes.map(code=>({code,available:!unresolved,total:100}))});
`;
vm.runInContext(code+src,ctx);
(async()=>{
 const out=await vm.runInContext(`(async()=>{
 const full=await buildJourneyPreview({kind:'full',id:'Primary',pattern:'C'},c),partial=await buildJourneyPreview({kind:'partial',id:'Primary',section:0,start:0,end:2,retrace:true,entry:pts[0][0],exit:pts[0][0],turn:pts[0][2],gps:2*previewLength(pts[0])},c),combined=await buildJourneyPreview({kind:'combined',id:'Primary',pattern:'A',qs:[{j:0,secondary:'Secondary',section:0,start:0,end:2,entry:spts[0][0],exit:spts[0][2],trailKm:previewLength(spts[0])}]},c);
 unresolved=true;const missing=await buildJourneyPreview({kind:'full',id:'Primary',pattern:'A'},c);unresolved=false;
 let rejected=false;try{await buildJourneyPreview({kind:'partial',id:'Primary',section:0,start:0,end:2,entry:pts[0][0],exit:pts[0][2],gps:99},c)}catch(e){rejected=true}
 const dash=[],strokes=[],context=new Proxy({measureText:l=>({width:l.length*6}),setLineDash:a=>dash.push(a.join(',')),stroke(){strokes.push(this.strokeStyle)}},{get(o,k){return k in o?o[k]:(()=>{})},set(o,k,v){o[k]=v;return true}});
 previewDraw({model:full,canvas:{getBoundingClientRect:()=>({width:330,height:250}),getContext:()=>context},bounds:previewBounds(full),zoom:1,pan:[0,0]});
 return {full:full.lines.map(l=>l.kind),partial:partial.lines.map(l=>l.kind),combined:combined.lines.map(l=>l.kind),missing:missing.lines.map(l=>l.kind),turn:partial.markers.flatMap(m=>m.labels).includes('Turnaround'),fullTurn:full.markers.flatMap(m=>m.labels).includes('Turnaround'),partialPoints:partial.lines.find(l=>l.kind==='primary').points.length,rejected,dash:dash.includes('6,5'),solid:strokes.includes(PREVIEW_COLORS.primary),html:journeyPreviewHtml({id:'Primary',pattern:'A',kind:'full'}),table:routeTablePreviewHtml([{x:records[0],options:[{code:'A',available:true,total:100}]}])};
 })()`,ctx);
 assert.equal(out.full.filter(k=>k==='primary').length,4);assert.deepEqual([...out.full],['road','primary','road','primary','primary','road','primary','road']);assert.deepEqual([...out.partial],['road','primary','primary','road']);assert.deepEqual([...out.combined],['road','secondary','road','primary','road','primary','road']);assert.equal(out.fullTurn,true);assert.equal(out.turn,true);assert.equal(out.partialPoints,3);assert.equal(out.combined.filter(k=>k==='secondary').length,1);assert.equal(out.missing.includes('unknown'),true);assert.equal(out.rejected,true);assert.equal(out.dash,true);assert.equal(out.solid,true);assert.match(out.html,/^<details class="route-preview"/);assert.match(out.table,/route-table-select/);
 delete out.html;delete out.table;console.log(JSON.stringify(out))
})().catch(e=>{console.error(e);process.exit(1)})

