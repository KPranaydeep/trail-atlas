const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..'),budget=fs.readFileSync(path.join(root,'distance-planner.js'),'utf8').replace(/initBudget\(\);\s*$/,''),roads=fs.readFileSync(path.join(root,'road-details.js'),'utf8');
const calls=[],db=new Map(),elements=new Map();let rejectStatus=0;
const context=vm.createContext({console,AbortController,setTimeout,clearTimeout,
 $:id=>{if(!elements.has(id))elements.set(id,{value:'',disabled:false,textContent:''});return elements.get(id)},
 dbGet:async k=>db.get(k),dbPut:async(k,v)=>db.set(k,v),localStorage:{setItem(){}},
 fetch:async(url,init)=>{const q=JSON.parse(init.body);calls.push(q);if(rejectStatus)return {ok:false,status:rejectStatus,json:async()=>({error:'ORS failure'})};return {ok:true,json:async()=>({details_version:1,distance_km:12,duration_min:30,geometry:[q.from,q.to],steps:[{instruction:'Turn right',distance_m:1000,duration_s:120,way_points:[0,1]}]})}}
});
vm.runInContext(`
const TTL=86400000,c={worker:'https://test.invalid',home:[80,17],hours:6},opts={km:400,month:0,partial:true,daily:150};
const routeKey=(c,a,b)=>JSON.stringify([c.worker,a,b]),validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite),validLeg=x=>x&&Number.isFinite(x.distance_km)&&x.distance_km>=0&&Number.isFinite(x.duration_min)&&x.duration_min>=0,geo=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*111,samePoint=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const sleep=async()=>{},routeCache={},readLeg=(c,a,b)=>samePoint(a,b)?{distance_km:0,duration_min:0}:routeCache[routeKey(c,a,b)],writeCache=()=>{},config=()=>c,saveSettings=()=>{},stampConnections=()=>'',repairs={},all=()=>[{id:'trail'}],idOf=x=>x.id,roadIndices=(p,code)=>[0,1],makePlan=()=>({pairs:[[c.home,[80.1,17]],[[80.2,17],c.home]]}),getAccess=()=>null;
let running=false,paused=false,archiveBusy=false,lastRequest=0,batchController=null;
const lock=on=>{running=on};
let optionRows=[],taskRows=[];
`+roads+budget+`
budgetSettings=()=>opts;allBudgetOptions=()=>optionRows;renderBudget=()=>{};buildBudgetRun=async()=>({key:budgetKey(c,opts),rows:[],work:taskRows,failed:new Set(),indexed:1,indexTotal:1,persisted:true});
const S=[80.1,17],F=[80.2,17],N=[80.3,17],addSummary=(a,b)=>{routeCache[routeKey(c,a,b)]={distance_km:12,duration_min:30,cached_at:Date.now()}};
addSummary(c.home,S);addSummary(F,c.home);
const partial={kind:'partial',id:'trail',name:'Trail',entry:S,exit:F,coverage:30,total:54,road:24};
optionRows=[partial,{...partial}];taskRows=[{a:c.home,b:N,key:routeKey(c,c.home,N),label:'New road'}];
`,context);
(async()=>{
 const rank=vm.runInContext(`[{roadMin:120,total:80,coverage:40},{roadMin:45,total:95,coverage:20},{roadMin:45,total:90,coverage:25},{total:50,coverage:10}].sort((a,b)=>budgetOrder(a,b,'road-hours')).map(r=>r.total)`,context);
 assert.deepEqual(Array.from(rank),[90,95,80,50]);
 assert(vm.runInContext("BUDGET_SORTS.includes('road-hours')",context));
 assert.equal(calls.length,0,'sort never makes road requests');
 await vm.runInContext('runBudget()',context);
 assert.equal(calls.length,3,'two existing summary legs plus a new road, one request each');
 assert(calls.every(q=>q.details===true));
 assert.equal(db.size,3);
 const summary=vm.runInContext('readLeg(c,c.home,N)',context);
 assert.equal(summary.distance_km,12);assert.equal(summary.geometry,undefined);
 assert.equal(vm.runInContext('budgetDetailsPending.count',context),0);
 await vm.runInContext('roadDetailMemory.clear();runBudget()',context);
 assert.equal(calls.length,3,'repeat search reads saved details rather than ORS');
 // Budget changes do not require new road detail calls; plans reuse directional keys.
 assert.equal(vm.runInContext('budgetRoadRefs(c,opts).size',context),2);
 // Full and connected preview road refs use their directional transfers.
 const refs=vm.runInContext(`optionRows=[{kind:'full',id:'trail',pattern:'A',name:'Trail',total:40,coverage:16,road:24},{kind:'combined',id:'trail',pattern:'A',name:'Trail',total:50,coverage:30,road:20,preview:{qs:[{j:0,entry:N,exit:S}]}}];addSummary(S,S);[...budgetRoadRefs(c,opts).values()].map(r=>[r.a,r.b])`,context);
 assert.equal(refs.length,3);
 // All routing work shares the cap. Remaining roads can be resumed.
 vm.runInContext(`optionRows=[];taskRows=Array.from({length:40},(_,i)=>{const a=c.home,b=[81+i/100,17];return {a,b,key:routeKey(c,a,b),label:'Candidate'}});budgetRun=null`,context);
 await vm.runInContext('runBudget()',context);assert.equal(calls.length,35);
 await vm.runInContext('runBudget()',context);assert.equal(calls.length,43);
 // A rate limit stops the whole batch, no repeated failing requests.
 rejectStatus=429;vm.runInContext(`taskRows=[{a:c.home,b:[82,17],label:'Rate limit',key:routeKey(c,c.home,[82,17])},{a:c.home,b:[83,17],label:'Another',key:routeKey(c,c.home,[83,17])}];budgetRun=null`,context);
 await vm.runInContext('runBudget()',context);assert.equal(calls.length,44);assert.match(elements.get('budgetStatus').textContent,/Search stopped/);
 console.log('PASS: old summary backfill, new road single request, directional deduplication, reuse, batch cap, rate limit stop');
})().catch(e=>{console.error(e);process.exit(1)});
