// Trail Atlas routing Worker, v3. Keep ORS_API_KEY as a Cloudflare secret.
// ALLOWED_ORIGIN is the exact HTTPS origin of the existing Trail Atlas site.
// No private data or credentials belong in this file.
const pointOK=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
const finiteNonnegative=n=>Number.isFinite(n)&&n>=0;
const ORS_ROOT='https://api.heigit.org/openrouteservice/v2/directions/driving-car/';
function allowedOrigin(env){try{const u=new URL(String(env.ALLOWED_ORIGIN||''));return u.protocol==='https:'&&!u.username&&!u.password?u.origin:null}catch{return null}}
function response(status,data,origin){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','Vary':'Origin',...(origin?{'Access-Control-Allow-Origin':origin}: {})}})}
async function routeORS(env,from,to,details,fetcher=fetch){
 const res=await fetcher(ORS_ROOT+(details?'geojson':'json'),{method:'POST',headers:{'Authorization':env.ORS_API_KEY,'Content-Type':'application/json','Accept':'application/json, application/geo+json'},body:JSON.stringify({coordinates:[from,to],geometry:details,instructions:details,language:'en',instructions_format:'text'}),signal:AbortSignal.timeout(26000)});
 const data=await res.json().catch(()=>({}));
 if(!res.ok){
  const code=data.error?.code;let message;
  if(res.status===429)message='ORS rate limit reached (429). Retry later.';
  else if(res.status===410)message='ORS endpoint retired (410). Check the current HeiGIT API endpoint in the Worker.';
  else if(res.status===401||res.status===403)message='ORS authorization failed ('+res.status+'). Check the Worker secret.';
  else if(code===2010||code===2009||res.status===404)message='No drivable road route found';
  else message='ORS request failed ('+res.status+')'+(Number.isInteger(code)?' · code '+code:'');
  return {status:res.status===404?422:res.status,data:{error:message}};
 }
 const route=details?data.features?.[0]:data.routes?.[0],props=details?route?.properties:route,summary=props?.summary;
 if(!finiteNonnegative(summary?.distance)||!finiteNonnegative(summary?.duration))return {status:502,data:{error:'Invalid ORS summary'}};
 const out={distance_km:summary.distance/1000,duration_min:summary.duration/60,source:'OpenRouteService driving-car'};
 if(details){
  const coords=route?.geometry?.coordinates;
  if(route?.geometry?.type!=='LineString'||!Array.isArray(coords)||coords.length<2||coords.length>250000||coords.some(p=>!pointOK(p)))return {status:502,data:{error:'ORS did not return valid road geometry'}};
  const raw=Array.isArray(props.segments)?props.segments.flatMap(s=>Array.isArray(s.steps)?s.steps:[]):[];
  if(!raw.length||raw.length>25000||raw.some(s=>typeof s.instruction!=='string'||!finiteNonnegative(s.distance)||!finiteNonnegative(s.duration)))return {status:502,data:{error:'ORS did not return valid turn-by-turn steps'}};
  out.details_version=1;out.geometry=coords;
  out.steps=raw.map(s=>({instruction:s.instruction.slice(0,500),name:String(s.name||'').slice(0,200),distance_m:s.distance,duration_s:s.duration,way_points:Array.isArray(s.way_points)&&s.way_points.length===2&&s.way_points.every(i=>Number.isInteger(i)&&i>=0&&i<coords.length)?s.way_points:null}));
  out.attribution='© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors';
 }
 return {status:200,data:out}
}
export default {
 async fetch(request,env){
  const url=new URL(request.url),origin=request.headers.get('Origin'),allowed=allowedOrigin(env);
  if(request.method==='GET'&&url.pathname==='/')return response(200,{service:'Trail Atlas routing',details_version:1},origin===allowed?allowed:null);
  if(!allowed||origin!==allowed)return response(403,{error:'Origin not allowed'},null);
  if(request.method==='OPTIONS'){
   if(url.pathname!=='/route')return response(404,{error:'Not found'},allowed);
   return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600','Vary':'Origin'}});
  }
  if(url.pathname!=='/route'||request.method!=='POST')return response(404,{error:'Not found'},allowed);
  if(!env.ORS_API_KEY)return response(503,{error:'ORS_API_KEY secret missing'},allowed);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return response(415,{error:'JSON required'},allowed);
  // Optional Cloudflare rate limiting binding; keep any additional protection on the existing Worker.
  if(env.ROUTE_RATE_LIMITER&&typeof env.ROUTE_RATE_LIMITER.limit==='function'){
   try{const limit=await env.ROUTE_RATE_LIMITER.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'});if(!limit.success)return response(429,{error:'Worker rate limit reached'},allowed)}catch{return response(503,{error:'Rate limiter unavailable'},allowed)}
  }
  let body;try{
   if(Number(request.headers.get('Content-Length'))>4096)return response(413,{error:'Request too large'},allowed);
   // Bound the stream even when Content-Length is missing.
   const reader=request.body?.getReader();if(!reader)return response(400,{error:'JSON body required'},allowed);
   let total=0;const decoder=new TextDecoder();let txt='';
   for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096){await reader.cancel();return response(413,{error:'Request too large'},allowed)}txt+=decoder.decode(value,{stream:true})}
   txt+=decoder.decode();body=JSON.parse(txt)
  }catch{return response(400,{error:'Invalid JSON'},allowed)}
  if(!body||!pointOK(body.from)||!pointOK(body.to)||('details' in body&&typeof body.details!=='boolean'))return response(400,{error:'Use [longitude, latitude] from/to coordinates'},allowed);
  try{
   const result=await routeORS(env,body.from,body.to,body.details===true);
   return response(result.status,result.data,allowed)
  }catch{return response(502,{error:'ORS connection failed or timed out'},allowed)}
 }
};
