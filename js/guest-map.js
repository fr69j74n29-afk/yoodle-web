// Guest map (signed-out preview, iOS/landing redesign step 3, 27 Nov 2026): pins, tile sheet and action sheet for visitors who aren't signed in.
// Data: get_guest_map_preview() = the member map's own helpers/jobs around Toronto, no names, positions rounded to ~100 m.
// Wording: app_text rows "guest.*" (Supabase), with the same text built in as a fallback.
// Defines functions only: nothing runs on load. Used by the landing page preview (step 4) and the iOS guest mode (step 6).
// Never calls member functions (get_helpers_near / get_open_jobs_near are closed to signed-out visitors since step 0).

let _gmRows=null, _gmText={}, _gmLoading=null, _gmMarkers=[];

// Text from app_text, or the built-in fallback. {n} and {area} are filled in. Returned as plain text (escape before HTML).
function gT(key,fallback,vars){
  let t=(_gmText&&_gmText[key])||fallback||'';
  if(vars)Object.keys(vars).forEach(k=>{t=t.split('{'+k+'}').join(String(vars[k]));});
  return t;
}

// Loads the guest pins + guest wording once (later calls reuse the first result).
function guestMapLoad(){
  if(_gmRows)return Promise.resolve(_gmRows);
  if(_gmLoading)return _gmLoading;
  _gmLoading=Promise.all([
    sb.rpc('get_guest_map_preview'),
    sb.from('app_text').select('key,text').like('key','guest.%')
  ]).then(([pins,txt])=>{
    if(txt&&!txt.error)(txt.data||[]).forEach(r=>{_gmText[r.key]=r.text;});
    if(pins.error)throw pins.error;
    _gmRows=pins.data||[];
    return _gmRows;
  }).catch(e=>{console.warn('[guest-map] load: '+(e&&e.message||e));_gmLoading=null;return [];});
  return _gmLoading;
}

// Same look as the member map pins: green helpers (✓ ID tick, ⚡ ready), red neighbour jobs (category emoji), blue agency/employer jobs, white count badge on stacks.
const GM_HELPER='#5C8A6A', GM_JOB='#DC2626', GM_AGENCY=(typeof AGENCY_PIN!=='undefined'?AGENCY_PIN:'#2563EB');
function _gmPinHtml(group){
  const n=group.length, isHelper=group[0].kind==='helper';
  const badge=n>1?`<span style="position:absolute;top:-6px;right:-6px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#fff;color:#111;font:800 12px/20px 'Nunito',sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.25)">${n}</span>`:'';
  if(isHelper){
    const tick=n===1&&group[0].id_verified?'<span class="idv-tick">✓</span>':'';
    const bolt=group.some(r=>r.ready)?'<span class="rtw-in" title="Ready to work">⚡</span>':'';
    const label=n>1?`<span style="font:900 15px 'Nunito',sans-serif;color:#fff">${n}</span>`:'';
    return `<div style="position:relative;width:38px;height:38px;border-radius:50%;background:${GM_HELPER};border:3px solid rgba(255,255,255,.6);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.15);cursor:pointer">${label}${tick}${bolt}</div>`;
  }
  const agency=group.every(r=>r.kind==='job_listing');
  const color=agency?GM_AGENCY:GM_JOB;
  const cat=(group[0].categories||[])[0];
  const emoji=agency?'':(n>1?'📋':((typeof CAT_EMOJI!=='undefined'&&CAT_EMOJI[cat])||(window.ysEmoji&&ysEmoji(cat))||'📋'));
  return `<div style="position:relative;width:38px;height:38px;border-radius:50%;background:${color};border:3px solid rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 2px 8px rgba(0,0,0,.15);cursor:pointer">${emoji}${badge}</div>`;
}

// Draws the guest pins on a MapLibre map (the guest preview map, not the member map). Rows on the same spot become one stack.
function _gmPinZ(g){return g[0].kind==='helper'?(g.some(r=>r.ready)?'15':'10'):'20';}
function guestDrawPins(targetMap,rows){
  _gmMarkers.forEach(m=>m.remove());_gmMarkers=[];
  if(!targetMap||!rows)return;
  const groups={};
  rows.forEach(r=>{const k=(r.kind==='helper'?'h':'j')+(+r.lat).toFixed(4)+','+(+r.lng).toFixed(4);(groups[k]=groups[k]||[]).push(r);});
  Object.values(groups).forEach(g=>{
    const el=document.createElement('div');
    el.style.width='38px';el.style.height='38px';
    el.style.zIndex=_gmPinZ(g); // same order as the member map: jobs in front of helpers
    el.innerHTML=_gmPinHtml(g);
    el._gmGroup=g; // app guest Filter (Step 6) reads the stack's rows
    el.addEventListener('click',e=>{e.stopPropagation();guestOpenTiles(g);});
    _gmMarkers.push(new maplibregl.Marker({element:el,anchor:'center'}).setLngLat([+g[0].lng,+g[0].lat]).addTo(targetMap));
  });
}

// Guest tiles: same markup and classes as the member tiles (list-card for jobs, list-tile for helpers), without names or links.
function _gmJobTile(r){
  const agency=r.kind==='job_listing', color=agency?GM_AGENCY:GM_JOB;
  const pay=agency?(r.price!=null?`$${r.price}/hr`:'See posting'):`$${r.price??'?'}`;
  const poster=r.poster_label||'Neighbour';
  return `<div class="list-card" style="--jc:${color}" onclick="guestOpenActions()">
    <div class="lc-top"><span class="lc-title">${esc(r.title||'')}</span><div style="display:flex;align-items:center;gap:4px;flex-shrink:0"><span class="lc-budget">${esc(pay)}</span></div></div>
    <div class="lc-desc">${esc(r.snippet||'')}</div>
    <div class="lc-foot">
      <div class="lc-poster"><div class="lc-av">${avatarCircle(poster,null,'20px','9px',false,color)}</div><span class="lc-name">${esc(poster)}</span></div>
      <span class="lc-meta">${r.posted_at?timeAgo(r.posted_at):''}</span>
    </div>
  </div>`;
}
function _gmHelperTile(r){
  const cats=(r.categories||[]).slice(0,4).map(c=>`<span style="font-size:11.5px;font-weight:800;color:var(--purple);background:rgba(92,138,106,.08);border:1px solid rgba(92,138,106,.18);border-radius:100px;padding:2px 8px;white-space:nowrap">${esc(c)}</span>`).join('');
  const rate=r.rate_type==='free'||!r.price?'Free':`$${r.price}${r.rate_type==='hourly'?'/hr':r.rate_type==='daily'?'/day':' flat'}`;
  const name=r.title||'Helper';
  return `<div class="list-tile" onclick="guestOpenActions()" style="background:var(--surface);border-radius:var(--radius-sm);padding:14px 16px;border:1.5px solid var(--border);display:flex;flex-direction:column;gap:8px;cursor:pointer">
    <div style="display:flex;align-items:center;gap:12px">
      ${avatarCircle(name,null,'28px','12px')}
      <div style="min-width:0;flex:1">
        <div style="font-size:15px;font-weight:800">${esc(name)}${r.id_verified?'<span class="idv-chip" title="ID checked by Stripe">✓ ID</span>':''}${r.ready?'<span class="rtw-chip" title="Ready to work">⚡ Ready</span>':''}</div>
        <div style="display:flex;align-items:center;gap:8px"><span style="font-size:13.5px;color:var(--lime);font-weight:800">${esc(rate)}</span></div>
      </div>
      <div style="font-size:13.5px;color:var(--muted);font-weight:800;flex-shrink:0">View ›</div>
    </div>
    ${cats?`<div style="display:flex;flex-wrap:wrap;gap:4px">${cats}</div>`:''}
  </div>`;
}

// Pin tap → guest tiles. Landing page: its own light sheet (phone) / panel inside the map (desktop, CSS ≥ 900 px).
// Elsewhere (no #ga-tiles, e.g. the iOS guest mode later): the existing #stack-modal sheet.
// Title from app_text ("5 jobs in Woodbridge", "1 helper in this area").
function guestOpenTiles(group){
  if(!group||!group.length)return;
  const n=group.length, isHelper=group[0].kind==='helper', area=!isHelper&&group[0].area;
  const title=isHelper
    ?(n===1?gT('guest.sheet.helper','1 helper in this area'):gT('guest.sheet.helpers','{n} helpers in this area',{n}))
    :(area
      ?(n===1?gT('guest.sheet.job_area','1 job in {area}',{area}):gT('guest.sheet.jobs_area','{n} jobs in {area}',{n,area}))
      :(n===1?gT('guest.sheet.job_here','1 job in this area'):gT('guest.sheet.jobs_here','{n} jobs in this area',{n})));
  const html=group.map(r=>isHelper?_gmHelperTile(r):_gmJobTile(r)).join('');
  const panel=document.getElementById('ga-tiles');
  if(panel&&!window._appGuest){ // app guest mode (Step 6) uses the member #stack-modal sheet
    document.getElementById('ga-tiles-t').textContent=title;
    document.getElementById('ga-tiles-list').innerHTML=html;
    panel.scrollTop=0;
    panel.classList.add('open');document.getElementById('ga-tiles-dim').classList.add('open');
    return;
  }
  document.getElementById('stack-title').textContent=title;
  document.getElementById('stack-list').innerHTML=html;
  openOv('stack-modal');
}
function guestCloseTiles(){
  document.getElementById('ga-tiles')?.classList.remove('open');
  document.getElementById('ga-tiles-dim')?.classList.remove('open');
}

// Tile tap or the guest + button → one sheet: Post a job or task · Find me work · Sign in.
// Built once with the same modal classes as the rest of the app.
let _gmNoteT=null;
function guestOpenActions(title){
  closeOv('stack-modal');guestCloseTiles();
  // Desktop / iPad landing page (≥ 900 px): the left column already shows the three choices, so a tile tap leaves the
  // left side as it is and shows "Sign in to see more" in a box in the middle of the map for 5 s
  // (Roman, 28 Nov 21:49 option C; 21:57 middle of the map, larger). Phone: bottom sheet.
  const mapBox=document.getElementById('ga-map');
  if(!window._appGuest&&mapBox&&!mapBox.hidden&&window.matchMedia('(min-width:900px)').matches){
    let note=document.getElementById('ga-map-note');
    if(!note){note=document.createElement('div');note.id='ga-map-note';note.className='ga-map-note';note.setAttribute('role','status');mapBox.appendChild(note);}
    note.textContent=gT('guest.more.title','Sign in to see more');
    note.classList.add('open');
    clearTimeout(_gmNoteT);
    _gmNoteT=setTimeout(()=>note.classList.remove('open'),5000);
    return;
  }
  let ov=document.getElementById('guest-actions');
  if(!ov){
    ov=document.createElement('div');
    ov.className='modal-ov';ov.id='guest-actions';
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('guest-actions');});
  }
  // Landing page → inside it (its light colours). App guest mode (Step 6) → inside the member screen (its theme).
  const host=(window._appGuest?document.getElementById('view-main'):document.getElementById('view-auth'))||document.body;
  if(ov.parentElement!==host)host.appendChild(ov);
  ov.innerHTML=`<div class="modal-sheet"><div class="modal-handle"></div>${_gmActionsHtml(title,false)}</div>`;
  openOv('guest-actions');
}
function guestCloseActions(){closeOv('guest-actions');document.getElementById('ga-map-actions')?.classList.remove('open');}
// The three choices (Post a job or task · Find me work · Sign in). inMap = desktop panel inside the map (adds a × to close).
function _gmActionsHtml(title,inMap){
  const btn=(icon,bg,t,sub,act)=>`<button type="button" class="ga-choice" onclick="guestCloseActions();${act}" style="border:1.5px solid var(--border)">
      <div class="ga-choice-ico" style="background:${bg}">${icon}</div>
      <div><div class="ga-choice-t">${esc(t)}</div>${sub?`<div class="ga-choice-d">${esc(sub)}</div>`:''}</div></button>`;
  const head=esc(title||gT('guest.more.title','Sign in to see more'));
  return (inMap
      ?`<div class="ga-tiles-hd"><div class="ga-tiles-t">${head}</div><button type="button" class="ga-tiles-x" aria-label="Close" onclick="guestCloseActions()">×</button></div>`
      :`<div class="modal-title" style="margin-bottom:14px">${head}</div>`)
    +btn('<span style="font-size:22px;font-weight:900;color:#1E2620">+</span>','#F97316',gT('guest.action.post','Post a job or task'),gT('guest.action.post_sub','I have a task that needs doing'),"openGuestPost()")
    +btn('<span style="font-size:20px;color:#1E2620">☆</span>','#8DE0A8',gT('guest.action.work','Find me work'),gT('guest.action.work_sub','I want to offer a skill or service'),"openAuthSheet('helper')")
    +btn('<span style="font-size:18px;color:#1E2620">→</span>','var(--sage-soft,#E3ECE5)',gT('guest.action.signin','Sign in'),'',"openAuthSheet('signin')");
}

// ── Step 4: landing page preview map (27 Nov 2026) ──
// Short Toronto map on the signed-out landing page: above "What would you like to do?" on phones, beside it on desktop (≥ 900 px, CSS).
// Never leaves the GTA. Opens zoomed in a little (Roman, 28 Nov: desktop 10.3, phone 9.4) and can be moved straight away:
// desktop: drag with the mouse, + / − buttons, the mouse wheel scrolls the page;
// phone: one finger scrolls the page, two fingers move / pinch-zoom the map (MapLibre cooperativeGestures: shows "Use two fingers to move the map").
// Runs once. The box is on screen from the first paint (index.html), so starting the map later moves nothing.
// Started on the visitor's first touch / scroll / key / mouse move, or 3 s after the page has loaded, whichever comes first
// (6 Dec 2026, PageSpeed: MapLibre start-up was ~1 s of blocking time during page load).
let _gmPreviewMap=null, _gmPreviewArmed=false;
function guestPreviewInit(){
  const box=document.getElementById('ga-map'), canvas=document.getElementById('ga-map-canvas');
  if(_gmPreviewMap||_gmPreviewArmed||!box||!canvas)return; // called on load and on sign-out: arm the start once
  _gmPreviewArmed=true;
  if(typeof maplibregl==='undefined'){box.hidden=true;return;} // MapLibre didn't load (unpkg down / blocked): no empty box
  const start=()=>{
    if(_gmPreviewMap)return;
    off();
    const desktop=window.matchMedia('(min-width:900px)').matches;
    try{
    _gmPreviewMap=new maplibregl.Map({
      container:'ga-map-canvas',
      style:(typeof OFM_STYLE!=='undefined'&&OFM_STYLE['sage-light'])||'https://tiles.openfreemap.org/styles/positron', // always light (Roman, 27 Nov): matches the light landing page
      center:[-79.42,43.71], zoom:desktop?10.3:9.4, minZoom:8.6, maxZoom:13,
      maxBounds:[[-80.25,43.25],[-78.75,44.20]],
      dragPan:true, cooperativeGestures:!desktop, dragRotate:false, pitchWithRotate:false, touchPitch:false, scrollZoom:false, keyboard:false,
      attributionControl:false
    });
    }catch(e){_gmPreviewMap=null;box.hidden=true;return;} // the map can't start (e.g. no WebGL): hide the box, as before
    _gmPreviewMap.touchZoomRotate.disableRotation();
    _gmPreviewMap.addControl(new maplibregl.AttributionControl({compact:true,customAttribution:'<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>'}),'bottom-right');
    if(desktop)_gmPreviewMap.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
    _gmPreviewMap.on('click',()=>{guestCloseTiles();document.getElementById('ga-map-actions')?.classList.remove('open');}); // tap the map (not a pin) → close tiles / sheet
    // Fold the map credit into the (i) button on load (it would cover the bottom line otherwise), then show it (hidden until then: index.html).
    // Also after 4 s: 'load' waits for every tile, so one stuck tile would leave the map with no credit (OSM requires it) (6 Dec 2026).
    const showCredit=()=>{const a=box.querySelector('.maplibregl-ctrl-attrib');if(a){a.classList.remove('maplibregl-compact-show');a.removeAttribute('open');}box.classList.add('gm-ready');};
    _gmPreviewMap.on('load',showCredit);
    setTimeout(showCredit,4000);
    guestMapLoad().then(rows=>{
      document.querySelectorAll('#ga-map [data-gt]').forEach(el=>{el.textContent=gT(el.dataset.gt,el.textContent);});
      guestDrawPins(_gmPreviewMap,rows);
    });
  };
  // Start = "ready" (first touch / scroll / key, or 3 s after load: PageSpeed, 6 Dec 2026) AND "near" (phones: the box is within ~300 px
  // of the screen; the map sits below the buttons since 12 Dec 2026). Desktop (map in the right column) and browsers without
  // IntersectionObserver: near from the start, as before. Visitors who never scroll down to the map don't load it.
  const EVTS=['pointerdown','pointermove','touchstart','keydown','wheel','scroll'];
  let timer=null, ready=false, near=window.matchMedia('(min-width:900px)').matches||typeof IntersectionObserver==='undefined', io=null;
  const off=()=>{EVTS.forEach(ev=>window.removeEventListener(ev,onReady,true));clearTimeout(timer);if(io){io.disconnect();io=null;}};
  const maybe=()=>{if(ready&&near)start();};
  const onReady=()=>{if(ready)return;ready=true;EVTS.forEach(ev=>window.removeEventListener(ev,onReady,true));clearTimeout(timer);maybe();};
  if(!near){io=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){near=true;maybe();}},{rootMargin:'0px 0px 300px 0px'});io.observe(box);}
  EVTS.forEach(ev=>window.addEventListener(ev,onReady,{capture:true,passive:true}));
  const later=()=>{timer=setTimeout(onReady,3000);};
  if(document.readyState==='complete')later();else window.addEventListener('load',later,{once:true});
}

// ── Step 6: iOS app guest mode (30 Nov 2026, Roman) ──
// Signed out inside the iOS app → the full member map with guest data instead of the landing page.
// Also on staging with ?app=1, so it can be checked in a browser (kept for the tab in sessionStorage).
// Guest screen: map + legend, Filter (helper services only), light/dark, Sign in, and only the orange + in the bottom bar.
// Hidden for guests (CSS body.app-guest): eye counter, Yoodi, "Stay safe" card, List, Browse/Activity/Messages/Profile.
// Locate (GPS) stays visible but greyed out and does nothing for guests.
// Same GTA box and zoom as the website guest map. Members are unchanged: showApp() calls appGuestEnd() first.
const GM_BOUNDS=[[-80.25,43.25],[-78.75,44.20]], GM_CENTER=[-79.42,43.71];
const GM_WELCOME_KEY='yoodle_app_welcome';
function _appGuestCtx(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)return true;
  if(typeof IS_STAGING==='undefined'||!IS_STAGING)return false;
  try{
    if(/[?&]app=1(&|$)/.test(location.search))sessionStorage.setItem('yoodle_app_preview','1');
    return sessionStorage.getItem('yoodle_app_preview')==='1';
  }catch(e){return /[?&]app=1(&|$)/.test(location.search);}
}
let _agStarted=false, _agSetupTimer=null;
function appGuestStart(){
  if(me||!_appGuestCtx())return false;
  if(window._agHadMember){ // signed out after using the app: start clean (no member pins or data left)
    location.reload();return true;
  }
  // Already in guest mode (getSession and INITIAL_SESSION both report "signed out" on load, and showAuthScreen() ran in
  // between): put back the view the guest is on. A guest job form that is open (expiry email → openGuestPost) stays open.
  if(_agStarted&&window._appGuest){
    const posting=document.getElementById('ga-post')?.hidden===false;
    if(typeof _agShowLanding==='function')_agShowLanding(posting);
    return true;
  }
  window._appGuest=true;
  document.body.classList.add('app-guest');
  document.getElementById('view-auth').style.display='none';
  document.documentElement.classList.remove('on-landing','app-boot'); // app-boot: index.html, no landing-page flash at start
  const m=document.getElementById('view-main');m.style.display='flex';m.style.flexDirection='column';
  _agStarted=true;
  if(map){
    clearTimeout(_agSetupTimer);
    _agSetupTimer=setTimeout(()=>{_agSetupTimer=null;if(!window._appGuest)return;try{ // signed in before this ran: don't fence the member map to the GTA box
      _mapResize();
      map.setMaxBounds(GM_BOUNDS);map.setMinZoom(8.6);map.setMaxZoom(13);
      map.jumpTo({center:GM_CENTER,zoom:window.matchMedia('(min-width:900px)').matches?10.3:9.4});
      updateCircleOverlay();
    }catch(e){}},150);
  }
  // A message left before a reload (account deleted in the app, js/settings.js), shown once on the guest map
  try{
    const t=JSON.parse(sessionStorage.getItem('yoodle_reload_toast')||'null');
    sessionStorage.removeItem('yoodle_reload_toast');
    if(t&&t.msg&&Date.now()-t.ts<60000)setTimeout(()=>toast(t.msg),400); // only right after the reload, never a stale one
  }catch(e){}
  // Pins as soon as the guest data is in. The welcome card waits for the app texts, so an app_text override of guest.app.welcome shows.
  const pinsReady=guestMapLoad().then(rows=>{
    if(!window._appGuest)return null;
    if(map){guestDrawPins(map,rows);guestApplyFilter();}
    _agWelcome();
    return rows;
  });
  // Real category list from Supabase (works signed out), so the guest Filter and the job pin emojis match the member map.
  // Loaded alongside, never holding up the pins. Once both are in: update only the pins whose emoji changed (in place, so
  // no blink and taps keep working), and an open Filter sheet.
  if(typeof ysLoadCats==='function')Promise.all([pinsReady,ysLoadCats()]).then(([rows])=>{
    if(!rows||!window._appGuest)return;
    let changed=false;
    _gmMarkers.forEach(mk=>{const el=mk.getElement(),h=_gmPinHtml(el._gmGroup);if(el.innerHTML!==h){el.innerHTML=h;changed=true;}});
    if(changed)guestApplyFilter(); // the new pin element lost its glow/fade class
    if(document.getElementById('hs-ov')?.classList.contains('open')&&typeof hsRenderGrid==='function')hsRenderGrid();
  }).catch(()=>{});
  return true;
}
function appGuestEnd(){
  if(!window._appGuest)return;
  window._appGuest=false;_agStarted=false;
  clearTimeout(_agSetupTimer);_agSetupTimer=null;
  document.body.classList.remove('app-guest');
  _gmMarkers.forEach(x=>x.remove());_gmMarkers=[];
  document.getElementById('ag-welcome')?.remove();
  closeOv('guest-actions');closeOv('stack-modal');
  if(typeof hsCat!=='undefined'&&hsCat)hsPick(null);
  // Member zoom limits come back from updateZoomLimits() on the next move; the GTA box goes now.
  try{if(map){map.setMaxBounds(null);map.setMinZoom(0);map.setMaxZoom(22);}}catch(e){}
}
// One-time welcome card, low on the map, 10 px above the greyed locate button. ✕ hides it for good on this device.
function _agWelcome(){
  try{if(localStorage.getItem(GM_WELCOME_KEY))return;}catch(e){}
  const host=document.getElementById('map-idv-cta')?.parentElement;
  if(!host||document.getElementById('ag-welcome'))return;
  const w=document.createElement('div');w.id='ag-welcome';w.className='ag-welcome';w.setAttribute('role','status');
  w.innerHTML=`<span>${esc(gT('guest.app.welcome',"You're previewing Yoodle in Toronto. Tap any pin to see what's posted. Sign in to see your own area."))}</span><button type="button" aria-label="Close" onclick="agWelcomeClose()">✕</button>`;
  host.appendChild(w);
}
function agWelcomeClose(){try{localStorage.setItem(GM_WELCOME_KEY,'1');}catch(e){}document.getElementById('ag-welcome')?.remove();}
// Guest Filter (Roman, 30 Nov): helper services only. Rows in the member helper shape so ysHelperCats()/hsMatch() work.
function guestHelperRows(){return (_gmRows||[]).filter(r=>r.kind==='helper').map(r=>({helper_categories:r.categories||[]}));}
function guestApplyFilter(){
  if(!window._appGuest)return;
  const cat=(typeof hsCat!=='undefined')?hsCat:null;
  _gmMarkers.forEach(mk=>{
    const el=mk.getElement(), d=el.firstElementChild, g=el._gmGroup;
    if(!d||!g)return;
    d.classList.remove('hs-pin-glow','hs-pin-dim');
    el.style.zIndex=_gmPinZ(g); // back to the normal order (also when the Filter is cleared)
    if(!cat)return;
    const match=g[0].kind==='helper'&&g.some(r=>ysHelperCats({helper_categories:r.categories||[]}).includes(cat));
    d.classList.add(match?'hs-pin-glow':'hs-pin-dim'); // same look as the member Filter: matching helpers glow amber, the rest fade
    if(match)el.style.zIndex='30';
  });
}
