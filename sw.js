// Versioned shell URLs avoid mixed old/new scripts in an already installed PWA.
// This cache contains only public app files, never GPS, routing data or API responses.
const version='14',scope=self.registration.scope;
const name='trail-atlas-shell-v'+version+':'+scope;
const shell=new URL('index.html?v='+version,scope).href;
const scripts=['distance-planner.js','base-picker.js','road-details.js','route-preview.js','hikes-data.js','hikes.js','hikes.css'].map(p=>p+'?v='+version);
const assets=[shell,...scripts.map(p=>new URL(p,scope).href),...['manifest.webmanifest','icon-192.png','icon-512.png'].map(p=>new URL(p,scope).href)];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(name);
 const html=await fetch(new Request(shell,{cache:'reload'}));
 if(!html.ok||!(await html.clone().text()).includes('<meta name="trail-atlas-version" content="'+version+'">'))throw Error('New app shell is not published yet');
 // Cache only a matching HTML release and fresh versioned module URLs.
 const responses=await Promise.all(assets.slice(1).map(async url=>{const r=await fetch(new Request(url,{cache:'reload'}));if(!r.ok)throw Error('App asset unavailable: '+url);return [url,r]}));
 await cache.put(shell,html);await Promise.all(responses.map(([url,r])=>cache.put(url,r)));await self.skipWaiting()
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('trail-atlas-shell-')&&k.endsWith(':'+scope)&&k!==name)await caches.delete(k);
 await self.clients.claim()
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const u=new URL(event.request.url);if(!u.href.startsWith(scope))return;
 if(event.request.mode==='navigate'){
  event.respondWith((async()=>{const cache=await caches.open(name);
   try{const r=await fetch(event.request,{cache:'no-cache'});if(r.ok)return r;return (await cache.match(shell))||r}
   catch(_){return (await cache.match(shell))||new Response('Trail Atlas is not yet cached. Open online once.',{status:503})}
  })());return
 }
 // Only exact release URLs are cache-first. Untagged/newer scripts go to the network.
 if(assets.includes(u.href))event.respondWith((async()=>{const cache=await caches.open(name);return (await cache.match(u.href))||fetch(event.request,{cache:'no-cache'})})())
});

