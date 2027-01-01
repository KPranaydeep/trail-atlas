const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),root=path.resolve(__dirname,'..');
const scope='https://example.invalid/trail-atlas/',events={},stores=new Map(),requests=[];
let offline=false,wrongRelease=false,claimed=false,skip=false;
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const getCache=async n=>{if(!stores.has(n)){const data=new Map();stores.set(n,{put:async(k,r)=>data.set(typeof k==='string'?k:k.url,r.clone()),match:async k=>data.get(typeof k==='string'?k:k.url)?.clone()})}return stores.get(n)};
const caches={open:getCache,keys:async()=>[...stores.keys()],delete:async k=>stores.delete(k)};
const fakeFetch=async(req,opts)=>{if(offline)throw Error('offline');const url=typeof req==='string'?req:req.url;requests.push({url,cache:opts?.cache||req.cache});return new Response(url.includes('index.html')?(wrongRelease?'old shell':html):'new asset '+url)};
const self={registration:{scope},clients:{claim:async()=>{claimed=true}},skipWaiting:async()=>{skip=true},addEventListener:(n,fn)=>events[n]=fn};
vm.runInNewContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),{self,caches,fetch:fakeFetch,URL,Request,Response,console});
function event(n,request){let p;events[n]({request,waitUntil:v=>p=v,respondWith:v=>p=v});return p}
(async()=>{
 const old='trail-atlas-shell-v12:'+scope;await getCache(old);await getCache('unrelated-private-cache');
 await event('install');assert.equal(skip,true);assert.equal(requests.length,8);assert(requests.every(r=>r.cache==='reload'));await event('activate');assert.equal(claimed,true);assert(!stores.has(old));assert(stores.has('unrelated-private-cache'));
 offline=true;const nav=await event('fetch',{url:scope+'?v=13',mode:'navigate',method:'GET'});assert.match(await nav.text(),/trail-atlas-version" content="13"/);
 const js=await event('fetch',{url:scope+'route-preview.js?v=13',mode:'cors',method:'GET'});assert.match(await js.text(),/route-preview.js\?v=13/);
 assert.equal(event('fetch',{url:scope+'route-preview.js',method:'GET'}),undefined);
 assert.equal(event('fetch',{url:scope+'route-preview.js?v=14',method:'GET'}),undefined);
 assert.equal(event('fetch',{url:'https://worker.invalid/route',method:'POST'}),undefined);
 offline=false;wrongRelease=true;await assert.rejects(event('install'),/not published/);
 console.log('PASS: versioned assets, fresh installation, offline fallback, old-cache removal, unrelated cache preserved, stale release rejected');
})().catch(e=>{console.error(e);process.exit(1)})

