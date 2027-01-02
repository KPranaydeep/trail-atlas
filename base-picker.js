'use strict';
// Base profiles, GPS selection and geocoding cache remain local to this browser.
const BASE_PROFILE_KEY='trail-atlas-base-profiles-v1',BASE_SEARCH_CACHE='trail-atlas-base-search-v1';
let baseProfiles=[],baseSearchCache={},baseResults=[],baseSearchBusy=false,baseReturnTab='',baseMap=null,baseMapMarker=null,baseMapPicked=null,baseMapLibrary=null,baseTileLoaded=false;
function baseStatus(message){$('baseStatus').textContent=message}
function validBase(lat,lon){return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180}
function baseId(lat,lon){return lat.toFixed(6)+','+lon.toFixed(6)}
function normalizeBase(label,lat,lon){if(!validBase(lat,lon))throw Error('Choose valid coordinates.');return {id:baseId(lat,lon),label:String(label||'Selected location').trim().slice(0,100)||'Selected location',lat:+lat.toFixed(6),lon:+lon.toFixed(6)}}
function currentBase(){
 try{const [lon,lat]=validLatLon($('homeCoords').value);return normalizeBase($('home').value,lat,lon)}catch(_){return null}
}
function loadBaseProfiles(){
 try{const data=JSON.parse(localStorage.getItem(BASE_PROFILE_KEY)||'[]');if(Array.isArray(data))baseProfiles=data.filter(x=>x&&typeof x.label==='string'&&validBase(x.lat,x.lon)).map(x=>({...normalizeBase(x.label,x.lat,x.lon),used:Number(x.used)||0})).slice(0,100)}catch(_){}
 try{const data=JSON.parse(localStorage.getItem(BASE_SEARCH_CACHE)||'{}');if(data&&typeof data==='object'&&!Array.isArray(data))baseSearchCache=data}catch(_){}
}
function persistBases(){try{localStorage.setItem(BASE_PROFILE_KEY,JSON.stringify(baseProfiles));return true}catch(_){return false}}
function saveBaseProfile(base){
 const i=baseProfiles.findIndex(v=>v.id===base.id),x={...base,used:Date.now()};
 if(i>=0)baseProfiles.splice(i,1);
 else if(baseProfiles.length>=100){baseStatus('Saved-base list is full. Remove an unused base to add another.');return false}
 baseProfiles.unshift(x);return persistBases();
}
function renderBasePicker(){
 const cur=currentBase(),saved=cur&&baseProfiles.some(x=>x.id===cur.id);
 $('baseCurrent').textContent=cur?cur.label:'Choose your base';
 $('baseCurrentHint').textContent=cur?(saved?'Saved on this device':'Selected base · save it for next time'):'Search a town, use GPS or pick a point.';
 $('baseSaved').innerHTML='<option value="">Choose a saved base</option>'+baseProfiles.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label)+'</option>').join('');
 $('baseSaved').value=saved?cur.id:'';
 $('baseSavedRow').classList.toggle('hide',baseProfiles.length===0);
 $('baseSaveCurrent').classList.toggle('hide',!cur||!!saved);
 $('baseRemoveCurrent').classList.toggle('hide',!saved||$('baseOptions').classList.contains('hide'));
 for(const id of ['baseToggle','baseSaved','baseSaveCurrent','baseRemoveCurrent','baseSearchInput','baseMapOpen','baseMapConfirm','baseMapName','baseManualApply'])$(id).disabled=running;
 $('baseSearchButton').disabled=running||baseSearchBusy;
 // Map confirmation requires a deliberately tapped point on a loaded map.
 $('baseMapConfirm').disabled=running||!baseMapPicked||!baseTileLoaded;
}
function baseOpenPicker(returnTab=''){
 baseReturnTab=returnTab||'';
 if(['budget','hikes'].includes(returnTab))nav('planner');
 $('baseOptions').classList.remove('hide');$('baseToggle').textContent='Close picker';
 renderBasePicker();
 if(['budget','hikes'].includes(returnTab))$('basePicker').scrollIntoView({block:'start',behavior:'smooth'});
}
function baseClosePicker(){
 $('baseOptions').classList.add('hide');$('baseToggle').textContent='Change base';
 if(baseMap){baseMap.remove();baseMap=null;baseMapMarker=null;baseMapPicked=null;baseTileLoaded=false}
 $('baseMapPanel').classList.add('hide');$('baseMapOpen').textContent='Choose on map';renderBasePicker();
}
function applyBase(base,save=true){
 if(running){baseStatus('Pause the current analysis before changing base.');return false}
 const b=normalizeBase(base.label,base.lat,base.lon);
 $('home').value=b.label;$('homeCoords').value=b.lat.toFixed(6)+', '+b.lon.toFixed(6);
 const saved=!save||saveBaseProfile(b);
 // Existing route cache remains intact; all queries are already keyed by base coordinates.
 resetView();renderBasePicker();
 baseStatus(saved?'Selected '+b.label+'.':'Selected '+b.label+'; browser could not save this base.');
 baseClosePicker();
 const next=baseReturnTab;baseReturnTab='';
 if(['budget','hikes'].includes(next)){nav(next);window.scrollTo(0,0)}else $('basePicker').scrollIntoView({block:'start',behavior:'smooth'});
 return true
}
async function baseSearch(){
 if(running||baseSearchBusy)return;
 const query=$('baseSearchInput').value.trim().slice(0,120);
 if(query.length<2){baseStatus('Enter a city, town or village name.');return}
 // Cache explicit, user-initiated city queries; no autocomplete, no background lookup,
 // no coordinates or private address are sent to the place search.
 const key=query.toLowerCase().replace(/\s+/g,' ');
 baseSearchBusy=true;renderBasePicker();baseStatus('Searching public place names…');
 try{
  const previous=baseSearchCache[key];
  if(previous&&Date.now()-previous.time<30*864e5&&Array.isArray(previous.results)){
   baseResults=previous.results;
  }else{
   const endpoint=new URL('https://geocoding-api.open-meteo.com/v1/search');
   endpoint.search=new URLSearchParams({name:query,count:'8',language:'en',format:'json',countryCode:'IN'}).toString();
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
   try{
    const res=await fetch(endpoint.href,{signal:controller.signal});
    if(!res.ok)throw Error('Place search unavailable ('+res.status+')');
    const data=await res.json();
    baseResults=(Array.isArray(data.results)?data.results:[]).filter(r=>r&&typeof r.name==='string'&&validBase(r.latitude,r.longitude)).slice(0,8).map(r=>({label:r.name,lat:r.latitude,lon:r.longitude,description:[r.admin2,r.admin1,r.country].filter((v,i,a)=>v&&a.indexOf(v)===i).join(', ')}));
    baseSearchCache[key]={time:Date.now(),results:baseResults};
    const entries=Object.entries(baseSearchCache).sort((a,b)=>b[1].time-a[1].time).slice(0,60);baseSearchCache=Object.fromEntries(entries);
    try{localStorage.setItem(BASE_SEARCH_CACHE,JSON.stringify(baseSearchCache))}catch(_){}
   }finally{clearTimeout(timer)}
  }
  $('baseSearchResults').innerHTML=baseResults.map((r,i)=>'<button type="button" class="base-result" data-base-result="'+i+'"><strong>'+esc(r.label)+'</strong><span>'+esc(r.description||'India')+'</span></button>').join('');
  baseStatus(baseResults.length?'Select a matching town. For an exact address, refine it on the map or use phone GPS.':'No matching town. Try another spelling, use GPS or choose on map.');
 }catch(e){baseResults=[];$('baseSearchResults').innerHTML='';baseStatus('Place search could not load. Use saved bases, GPS, map or manual coordinates.')}
 finally{baseSearchBusy=false;renderBasePicker()}
}
function gpsBasePick(){
 if(running)return;
 if(!navigator.geolocation){baseStatus('Phone location is unavailable. Choose a town or map point.');return}
 baseStatus('Requesting phone location…');
 navigator.geolocation.getCurrentPosition(pos=>{
  if(running)return;
  const label=baseProfiles.find(b=>b.id===baseId(pos.coords.latitude,pos.coords.longitude))?.label||'Current location';
  try{applyBase(normalizeBase(label,pos.coords.latitude,pos.coords.longitude))}catch(e){baseStatus(e.message)}
 },e=>baseStatus('Could not access your location. Check location permission, or use search/map.'),{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
}
function loadBaseMapLibrary(){
 if(window.L)return Promise.resolve(window.L);
 if(baseMapLibrary)return baseMapLibrary;
 baseMapLibrary=new Promise((resolve,reject)=>{
  // Leaflet's published v1.9.4 integrity hashes; load only when the user opens a map.
  const css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';css.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';css.crossOrigin='anonymous';
  const script=document.createElement('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';
  const timer=setTimeout(()=>{script.remove();css.remove();reject(Error('Map did not load'))},15000);
  script.onload=()=>{clearTimeout(timer);window.L?resolve(window.L):reject(Error('Map library unavailable'))};
  script.onerror=()=>{clearTimeout(timer);script.remove();css.remove();reject(Error('Map library unavailable'))};
  document.head.append(css,script);
 });
 baseMapLibrary.catch(()=>{baseMapLibrary=null});return baseMapLibrary;
}
async function openBaseMap(){
 if(running)return;
 if(!$('baseMapPanel').classList.contains('hide')){
  if(baseMap){baseMap.remove();baseMap=null;baseMapMarker=null}
  $('baseMapPanel').classList.add('hide');$('baseMapOpen').textContent='Choose on map';baseMapPicked=null;baseTileLoaded=false;renderBasePicker();return
 }
 $('baseMapPanel').classList.remove('hide');$('baseMapOpen').textContent='Close map';
 $('baseMapConfirm').disabled=true;$('baseMapSelection').textContent='Loading interactive map…';
 try{
  const L=await loadBaseMapLibrary();
  if($('baseMapPanel').classList.contains('hide'))return;
  const cur=currentBase();baseMapPicked=null;baseTileLoaded=false;
  baseMap=L.map('baseMap',{scrollWheelZoom:false,zoomControl:true}).setView(cur?[cur.lat,cur.lon]:[22.5,79.0],cur?14:5);
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',updateWhenIdle:true,keepBuffer:1});
  tiles.on('tileload',()=>{if(!baseMap)return;baseTileLoaded=true;$('baseMapSelection').textContent=baseMapPicked?'Point selected. Confirm to use it.':'Tap the exact starting point on the map.';renderBasePicker()});
  tiles.on('tileerror',()=>{if(!baseTileLoaded)$('baseMapSelection').textContent='Map tiles unavailable. Try town search, GPS or manual coordinates.'});
  tiles.addTo(baseMap);
  baseMap.on('click',e=>{
   if(!baseTileLoaded||running)return;
   const lat=e.latlng.lat,lon=((e.latlng.lng+180)%360+360)%360-180;if(!validBase(lat,lon))return;
   baseMapPicked={lat,lon};if(baseMapMarker)baseMapMarker.setLatLng([lat,lon]);else baseMapMarker=L.circleMarker([lat,lon],{radius:9,color:'#fff',weight:3,fillColor:'#176448',fillOpacity:1}).addTo(baseMap);
   $('baseMapSelection').textContent='Point selected · '+lat.toFixed(5)+', '+lon.toFixed(5);renderBasePicker();
  });
  $('baseMapName').value=cur?cur.label+' pin':'';
  setTimeout(()=>baseMap?.invalidateSize(),100)
 }catch(e){$('baseMapSelection').textContent='Map unavailable. Use town search or phone GPS.';baseStatus(e.message)}
}
function initBasePicker(){
 loadBaseProfiles();const cur=currentBase();if(cur&&!baseProfiles.some(x=>x.id===cur.id))saveBaseProfile(cur);
 $('baseToggle').onclick=()=>{if(running)return;if($('baseOptions').classList.contains('hide'))baseOpenPicker();else baseClosePicker()};
 $('baseSaved').onchange=()=>{const b=baseProfiles.find(r=>r.id===$('baseSaved').value);if(b)applyBase(b)};
 $('baseSaveCurrent').onclick=()=>{const b=currentBase();if(b){saveBaseProfile(b);renderBasePicker();baseStatus('Base saved on this device.')}};
 $('baseRemoveCurrent').onclick=()=>{const b=currentBase();if(!b||!confirm('Remove this saved base? The current coordinates and road cache are unchanged.'))return;baseProfiles=baseProfiles.filter(r=>r.id!==b.id);persistBases();renderBasePicker();baseStatus('Saved base removed. Current route settings kept.')};
 $('baseSearchButton').onclick=baseSearch;
 $('baseSearchInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void baseSearch()}});
 $('baseSearchResults').addEventListener('click',e=>{const b=e.target.closest('button[data-base-result]');if(!b)return;const x=baseResults[Number(b.dataset.baseResult)];if(x)applyBase(x)});
 $('gpsBase').onclick=gpsBasePick;$('baseMapOpen').onclick=openBaseMap;
 $('baseMapConfirm').onclick=()=>{if(!baseMapPicked||!baseTileLoaded)return;applyBase({label:$('baseMapName').value.trim()||'Map pin',...baseMapPicked})};
 $('baseManualApply').onclick=()=>{const b=currentBase();if(!b){baseStatus('Enter a valid latitude and longitude.');return}applyBase(b)};
 if(!cur)baseOpenPicker();else renderBasePicker();
}
initBasePicker();
