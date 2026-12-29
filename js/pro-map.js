// Pro mode, the map (29 Dec 2026): other pros around the business, the glow where Yoodle members are, and the "N other pros" chip.
// Same map object, ring and zoom limits as the regular map (js/map.js); same data as the map on pro.yoodle.ca.
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix pmm.
//
//  * loadJobs() (js/map-data.js) and renderMapPins() (js/map-pins.js) hand over to pmmLoad() / pmmPins() while Pro mode is on.
//  * Opens at the business address. The regular map's saved place (localStorage yoodle_map) isn't touched and comes back after.
//  * Glow: get_pro_opportunity_glow() gives ~2 km cells, never homes, and it fades out when zoomed in to street level.

let PMM={rows:[],at:0,area:null,glow:null,glowAt:0,glowKm:0,want:null,back:null,home:'',started:0,seq:0,err:false};
const PMM_FRESH_MS=60000, PMM_GLOW_MS=10*60000;

(function(){
  const s=document.createElement('style');
  s.textContent=`
#pmm-chip,#pmm-home,.pm-yes{display:none}
body.pro-mode .pm-yes{display:inline}
body.pro-mode .pm-no,body.pro-mode #map-counts,body.pro-mode #map-idv-cta,body.pro-mode #hs-btn,body.pro-mode #browse-toggle{display:none!important}
body.pro-mode #pmm-chip:not(:empty){display:block;position:absolute;top:16px;left:16px;right:16px;margin:0 auto;width:fit-content;max-width:calc(100% - 32px);z-index:10;pointer-events:none;
  padding:9px 16px;border-radius:16px;background:var(--surface);border:1px solid var(--border);box-shadow:0 4px 16px rgba(0,0,0,.14);text-align:center;font-size:14px;font-weight:800;color:var(--text);line-height:1.4}
#pmm-chip .o{display:block;color:var(--purple)}
#pmm-chip small{display:block;font-size:12px;font-weight:700;color:var(--muted)}
body.pro-mode #pmm-home{display:flex;position:absolute;right:16px;bottom:74px;z-index:10;width:44px;height:44px;border-radius:50%;align-items:center;justify-content:center;padding:0;cursor:pointer;background:rgba(255,255,255,.95);border:1.5px solid #E1E7EC;color:#C4560B;box-shadow:0 2px 10px rgba(0,0,0,.2)}
body.pro-mode #map-overlay-ring{border-color:rgba(234,106,18,.6)!important}
.pmm-pin{position:relative;width:38px;height:38px;border-radius:50%;background:${PRO_PIN};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font-size:17px;cursor:pointer}
.pmm-pin.me{background:#0F2A3D;box-shadow:0 0 0 2px #EA6A12,0 2px 8px rgba(0,0,0,.3)}
.pmm-pin.off{opacity:.55}
.pmm-pin .v{position:absolute;right:-5px;bottom:-5px;width:17px;height:17px;border-radius:50%;background:#1F8E5A;color:#fff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #fff}
.pmm-pin .you{position:absolute;bottom:-11px;left:50%;transform:translateX(-50%);background:#000;color:#fff;font:900 10px/14px 'Nunito',sans-serif;padding:0 5px;border-radius:6px}`;
  document.head.appendChild(s);
})();

function pmmHasHome(){return PM.pro&&PM.pro.lat!=null&&PM.pro.lng!=null;}
function pmmKm(){return Math.min(25,Math.max(1,+PM.pro?.service_radius_km||25));} // the ring goes from 1 to 25 km
function pmmVisible(){return !!map&&!!document.getElementById('app-map')?.classList.contains('active')&&getPixelRadius()>=50;}

// ── Entering and leaving Pro mode ──
function pmmEnter(){ // the Pro profile is loaded and Pro mode is on; again after the business address changed
  if(!pmmHasHome()){pmmPins();return;}
  const home=PM.pro.lat+','+PM.pro.lng;
  if(PMM.home===home)return;
  PMM.home=home;PMM.want='home';
  userLat=+PM.pro.lat;userLng=+PM.pro.lng;RADIUS_KM=pmmKm();
  // showApp() sets the regular map view 150, 600 and 700 ms after it starts: go to the business after those
  setTimeout(pmmShown,Math.max(0,900-(Date.now()-PMM.started)));
}
function pmmLeave(){
  const saved=_pmmSavedView();
  PMM={rows:[],at:0,area:null,glow:null,glowAt:0,glowKm:0,want:saved?'regular':null,back:saved,home:'',started:PMM.started,seq:PMM.seq+1,err:false};
  if(saved){userLat=saved.lat;userLng=saved.lng;}
  _lastJobsLoad=null;
  pmmGlow();
  const c=document.getElementById('pmm-chip');if(c)c.innerHTML='';
  if(pmmVisible())pmmShown();
}
function _pmmSavedView(){try{const v=JSON.parse(localStorage.getItem('yoodle_map')||'null');return v&&v.lat!=null&&v.lng!=null?v:null;}catch(e){return null;}}
// The map is on screen (js/navigation.js after a tab change): do the move that was waiting. A hidden map can't be measured.
function pmmShown(){
  if(!PMM.want||!pmmVisible())return;
  const w=PMM.want;PMM.want=null;
  if(w==='home'&&pmOn()&&pmmHasHome())pmmGoHome(true);
  else if(w==='regular'&&!pmOn()){const v=PMM.back;if(v)_mapSetView(v.lat,v.lng,(v.zoom||13)-ZOFF);}
}
function pmmGoHome(jump){
  if(!map||!pmmHasHome())return;
  const o={center:[+PM.pro.lng,+PM.pro.lat],zoom:kmToZoom(pmmKm(),+PM.pro.lat)};
  try{map.setMinZoom(null);if(jump)map.jumpTo(o);else map.easeTo({...o,duration:500});}catch(e){}
}

// ── Data ──
// Called instead of loadJobs(). Pros are loaded around the map centre with room past the ring, so small moves only redraw.
async function pmmLoad(){
  if(!sb||!me||!pmmHasHome()||userLat==null){pmmPins();return;}
  const uid=me.id,a=PMM.area;
  _pmmLoadGlow(uid);
  if(a&&!PMM.err&&Date.now()-PMM.at<PMM_FRESH_MS&&haversineKm(userLat,userLng,a.lat,a.lng)+RADIUS_KM<=a.r*0.9){pmmPins();return;}
  const area={lat:userLat,lng:userLng,r:Math.min(75,Math.max(30,Math.ceil(RADIUS_KM*2)))},seq=++PMM.seq;
  const{data,error}=await sb.rpc('get_pros_near',{user_lat:area.lat,user_lng:area.lng,radius_km:area.r,lim:300}); // the database hides test accounts from everyone else
  if(seq!==PMM.seq||me?.id!==uid||!pmOn())return; // a newer load, another account, or Pro mode turned off meanwhile
  PMM.err=!!error;
  if(error)console.warn('[pro map]',error.message);
  else{PMM.rows=(data||[]).filter(p=>p.profile_id!==uid&&!hiddenUserIds.has(p.profile_id)&&p.lat!=null&&p.lng!=null);PMM.at=Date.now();PMM.area=area;}
  pmmPins();
}
async function _pmmLoadGlow(uid){
  const km=Math.min(150,Math.max(30,(+PM.pro.service_radius_km||25)*3));
  if(PMM.glowKm===km&&Date.now()-PMM.glowAt<PMM_GLOW_MS)return;
  PMM.glowAt=Date.now();PMM.glowKm=km;
  const{data,error}=await sb.rpc('get_pro_opportunity_glow',{p_radius_km:km});
  if(me?.id!==uid||!pmOn())return;
  if(error){PMM.glowAt=0;console.warn('[pro map] glow',error.message);return;}
  PMM.glow=data;pmmGlow();pmmChip();
}

// ── Drawing ──
// The glow layer. Also called on every style.load (js/map.js): light/dark replaces the whole map style, layers included.
function pmmGlow(){
  if(!map)return;
  try{
    const on=pmOn()&&PMM.glow;
    if(!on){if(map.getLayer('pmm-heat'))map.removeLayer('pmm-heat');if(map.getSource('pmm-opp'))map.removeSource('pmm-opp');return;}
    const data={type:'FeatureCollection',features:(PMM.glow.cells||[]).map(c=>({type:'Feature',properties:{w:+c.w||0},geometry:{type:'Point',coordinates:[+c.lng,+c.lat]}}))};
    if(map.getSource('pmm-opp')){map.getSource('pmm-opp').setData(data);return;}
    map.addSource('pmm-opp',{type:'geojson',data});
    map.addLayer({id:'pmm-heat',type:'heatmap',source:'pmm-opp',paint:{
      'heatmap-weight':['interpolate',['linear'],['get','w'],0,0,2,0.6,10,0.9,30,1],
      'heatmap-intensity':['interpolate',['linear'],['zoom'],7,1.4,10,2,13,2.6],
      'heatmap-radius':['interpolate',['exponential',2],['zoom'],7,16,9,30,11,60,14,200],
      'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(234,106,18,0)',0.12,'rgba(253,186,116,0.35)',0.4,'rgba(249,140,60,0.55)',0.75,'rgba(234,106,18,0.7)',1,'rgba(196,86,11,0.82)'],
      'heatmap-opacity':['interpolate',['linear'],['zoom'],11.5,0.85,13,0]}});
  }catch(e){} // the style is still loading: style.load calls this again
}
// Called by renderMapPins() and after each Pro load. Uses proMarkers, so the regular map clears these pins too.
function pmmPins(){
  pmmChip();
  if(!map)return;
  [jobMarkers,helperMarkers,bizMarkers,proMarkers].forEach(a=>{a.forEach(m=>m.remove());a.length=0;}); // pmmLoad() also comes here directly, with the regular pins still up
  PMM.rows.forEach(p=>proMarkers.push(_htmlMarker(_pmmPin(p,false),38,38,+p.lat,+p.lng,{z:3,onClick:()=>openOtherProfile(p.profile_id,'pro')}))); // business addresses are public: exact pins
  if(pmmHasHome())proMarkers.push(_htmlMarker(_pmmPin(PM.pro,true),38,38,+PM.pro.lat,+PM.pro.lng,{z:5,onClick:()=>nav('profile')}));
}
function _pmmPin(p,mine){
  const t=proTrade((p.trades||[])[0]);
  return `<div class="pmm-pin${mine?' me':''}${mine&&(p.visible===false||p.status!=='approved')?' off':''}" title="${esc(mine?'You':p.business_name||t.label)}">${esc(t.emoji)}${p.licence_verified_at?'<span class="v">✓</span>':''}${isIdVerified(p.profile_id)?'<span class="idv-tick" style="left:-5px;right:auto">✓</span>':''}${mine?'<span class="you">You</span>':''}</div>`;
}
function pmmChip(){
  const el=document.getElementById('pmm-chip');if(!el)return;
  let h='';
  if(pmOn()){
    if(PM.failed)h='Couldn\u2019t load your Pro profile<small>Check your connection, then open Profile and tap Try again</small>';
    else if(PM.pro&&!pmmHasHome())h='No business address yet<small>Add it on the Yoodle Pros website to see pros near you</small>';
    else if(PM.pro&&PMM.err)h='Couldn\u2019t load pros<small>Move the map to try again</small>';
    else if(PM.pro&&PMM.area&&userLat!=null){
      const n=PMM.rows.filter(p=>haversineKm(userLat,userLng,p.lat,p.lng)<=RADIUS_KM).length,mem=+PMM.glow?.members||0;
      h=(mem?`<span class="o">${mem.toLocaleString('en-CA')}+ Yoodle members in your area</span>`:(PMM.glow?.cells||[]).length?'<span class="o">Yoodle members in your area</span>':'')
        +`${n} other ${n===1?'pro':'pros'} within ${RADIUS_KM} km`;
    }
  }
  el.innerHTML=h;
}
