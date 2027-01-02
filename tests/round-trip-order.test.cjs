const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const start=html.indexOf('function displayedPlan('),end=html.indexOf('function renderPlanner()',start);
assert(start>0&&end>start);
const context=vm.createContext({esc:String});
vm.runInContext(html.slice(start,end),context);
const quick={x:{name:'Short',distance_km:1100},gaps:[{}],repair:{},done:4,required:6,
 complete:false,access:[{code:'B',total:2293.3,days:[15,17],roadMin:300,access:9.7451}],
 legStatus:Array.from({length:6},(_,j)=>j<4?{j,road:{}}:{j,access:{kind:'gps-junction'}})};
const long={x:{name:'Long',distance_km:2400},complete:true,chosen:{code:'A',total:8939.1,days:[28,43],roadMin:4416}};
const missing={x:{name:'Unknown',distance_km:3000},complete:false,access:[]};
const order=sort=>context.orderTrips([missing,long,quick],sort).map(r=>r.x.name);
for(const sort of ['distance','days','road','trail'])assert.deepEqual(order(sort),['Short','Long','Unknown']);
assert.deepEqual(order('complete'),['Long','Short','Unknown']);
assert.deepEqual(order('name'),['Long','Short','Unknown']);
assert.match(context.linkSummary(quick),/4 ORS \+ 2 GPS-assisted/);
assert.match(context.linkSummary(quick),/9.75 km/);
quick.legStatus[4]={j:4};
assert.match(context.linkSummary(quick),/1 unresolved/);
assert.doesNotMatch(context.linkSummary(quick),/both directions/);
console.log('Round-trip sorting and GPS labels passed');
