// Tabs / screens (nav) and browse mode.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let browseMode='map'; // 'map' | 'list' | 'community'

// The button at the bottom of Map, List and Community (2 Jan 2027). Members with the community feed (js/community-feed.js):
// "View", and a tap offers the other two. Everyone else: straight to List or Map, as before.
const BM={
  map:['Map','<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>'],
  list:['List','<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>'],
  community:['Community','<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.870"/><path d="M16 3.130a4 4 0 0 1 0 7.750"/>'],
  view:['View','<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>']
};
function bmInner(k){return`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BM[k][1]}</svg><span>${BM[k][0]}</span>`;}
function bmHasFeed(){return!!(window.cfOn&&cfOn());}
// Labels again: at sign-in and sign-out (js/community-feed.js)
function bmPills(){
  bmClose();
  const feed=bmHasFeed();
  document.querySelectorAll('.bm-pill').forEach(b=>{
    b.innerHTML=bmInner(feed?'view':b.dataset.bm==='map'?'list':'map');
    if(feed){b.setAttribute('aria-haspopup','true');b.setAttribute('aria-expanded','false');}else{b.removeAttribute('aria-haspopup');b.removeAttribute('aria-expanded');}
  });
}
function bmClose(){
  document.getElementById('bm-menu')?.remove();
  document.querySelectorAll('.bm-pill[aria-expanded]').forEach(b=>b.setAttribute('aria-expanded','false'));
  document.removeEventListener('pointerdown',_bmOutside,true);document.removeEventListener('keydown',_bmKey);
}
function _bmOutside(e){if(!e.target.closest?.('#bm-menu,.bm-pill'))bmClose();}
function _bmKey(e){if(e.key==='Escape')bmClose();}
function toggleBrowseMode(btn){
  if(!btn||!bmHasFeed()){browseMode=browseMode==='map'?'list':'map';nav('browse');return;}
  if(document.getElementById('bm-menu'))return bmClose();
  const m=document.createElement('div');m.id='bm-menu';m.setAttribute('role','group');m.setAttribute('aria-label','View as');
  m.innerHTML=['map','list','community'].filter(k=>k!==btn.dataset.bm).map(k=>`<button type="button" onclick="nav('${k}')">${bmInner(k)}</button>`).join('');
  btn.before(m);btn.setAttribute('aria-expanded','true');
  document.addEventListener('pointerdown',_bmOutside,true);document.addEventListener('keydown',_bmKey);
}

// Everything that lies over the page: cards, a profile, the invite card, "You're live". A tapped notification used to open
// its chat or job underneath them (26 Dec 2026).
function closeCards(){
  chatLeft(); // a tab was tapped with a chat open: same as its X (js/messages.js, 28 Dec 2026)
  document.querySelectorAll('.modal-ov.open,.op-ov.open,.ref-modal.open,.live-ov.open,.del-ov.open').forEach(m=>m.classList.remove('open'));
  try{_opParentModal=null;}catch(e){} // closing the profile no longer brings back the card it was opened from
}
function nav(view) {
  // App guest mode (Step 6): only the map; the + opens Post a job · Find me work · Sign in (js/guest-map.js)
  if(window._appGuest){if(view==='post'&&window.guestOpenActions)guestOpenActions();return;}
  if(window.pmOn&&pmOn()){if(view==='post'){pmhOpen();return;}if(view==='postjob')pmLeaveToPost();if(view==='list'||view==='community')view='map';} // Pro mode: its own + menu (js/pro-hire.js), no list
  bmClose();
  if((view==='community'||(view==='browse'&&browseMode==='community'))&&!bmHasFeed())view='map'; // not for this member, or switched off
  document.querySelectorAll('.app-view').forEach(v=>v.classList.remove('active'));
  document.querySelectorAll('.nav-i').forEach(n=>n.classList.remove('active'));

  // Handle 'browse': shows map, list or community based on browseMode
  if(view==='browse'){
    document.getElementById('app-'+browseMode).classList.add('active');
    document.getElementById('ni-map').classList.add('active');
  } else if(view==='map'||view==='list'||view==='community'){
    browseMode=view;
    document.getElementById('app-'+view).classList.add('active');
    document.getElementById('ni-map').classList.add('active');
  } else if(view==='postjob'){
    document.getElementById('app-postjob').classList.add('active');
    const navBtn=document.getElementById('ni-post');
    if(navBtn)navBtn.classList.add('active');
  } else {
    document.getElementById('app-'+view).classList.add('active');
    const navBtn=document.getElementById('ni-'+view);
    if(navBtn)navBtn.classList.add('active');
  }

  if(document.getElementById('app-list').classList.contains('active'))jobTextFill(document.getElementById('list-tab-content')); // drawn while hidden: fetch the texts now (js/list-view.js)
  // Filter button: Browse (map and list) only (Rhea, 27 Nov 2026)
  document.getElementById('hs-btn')?.classList.toggle('nav-hide',!(view==='map'||view==='list'||(view==='browse'&&browseMode!=='community')));
  if(document.getElementById('app-community').classList.contains('active')&&window.cfShow)cfShow(); // js/community-feed.js
  // Changing tabs closes the Filter and eye-counter popups: they cover every view, not just the map (6 Dec 2026)
  if(typeof hsClose==='function')hsClose();
  if(typeof closeViewPanel==='function')closeViewPanel();

  // close any open modals when navigating
  closeCards();
  if(view==='map'||(view==='browse'&&browseMode==='map')){setTimeout(()=>{
    if(!map)return; // no WebGL → no map
    // Snapshot position before invalidateSize (which can fire moveend and corrupt coords)
    const _c0=map.getCenter(), _lat=userLat??_c0.lat, _lng=userLng??_c0.lng, _z=map.getZoom();
    // Recalc container size without auto-panning (container just went none→flex)
    _mapResize();
    // Restore the exact position the user last saw
    _mapSetView(_lat,_lng,_z);
    if(window.pmmShown)pmmShown(); // Pro mode turned on or off while the map was hidden (js/pro-map.js)
    if(gpsLat&&gpsLng)updateGpsDot();
    updateCircleOverlay();updateRadiusCounts();updateNotifNudge();
  },100);}
  if(view==='myjobs'){if(!tabFresh('myjobs'))loadMyJobs();} // list and rating prompts: reload unless loaded in the last minute (js/core-state.js)
  if(view==='post'){updateForkHelperCard();updateForkIdvCard();}
  if(view==='postjob')resetPost();
  if(view==='messages'&&!tabFresh('messages')){loadMessages(true);} // true: draws the list already downloaded for the unread dot (js/messages.js)
  if(view==='profile')loadProfile();
  if(view==='helper')openHelperScreen();
  updateNotifNudge();
}
