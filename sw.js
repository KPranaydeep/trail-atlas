// Cache only the application shell, never the private archive or API calls.
const name='trail-atlas-shell-v10:'+self.registration.scope;
const assets=['./index.html','./distance-planner.js','./base-picker.js','./route-preview.js','./road-details.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(name);await cache.addAll(assets.map(p=>new URL(p,self.registration.scope).href));await self.skipWaiting()})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const scope=self.registration.scope;for(const k of await caches.keys()){if(k.startsWith('trail-atlas-shell-')&&k.endsWith(':'+scope)&&k!==name)await caches.delete(k)}await self.clients.claim()})()));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET')return;const u=new URL(event.request.url),scope=self.registration.scope;if(!u.href.startsWith(scope))return;const canonical=new URL('index.html',scope).href;if(event.request.mode==='navigate'){event.respondWith((async()=>{try{const r=await fetch(event.request);if(r.ok)return r;return (await caches.match(canonical))||r}catch(_){return (await caches.match(canonical))||new Response('Trail Atlas is not yet cached. Open online once.',{status:503})}})());return}if(assets.some(p=>new URL(p,scope).href===u.href))event.respondWith((async()=>await caches.match(u.href)||fetch(event.request))())});


