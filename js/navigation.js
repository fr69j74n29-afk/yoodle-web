// Tabs / screens (nav) and browse mode.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let browseMode='map'; // 'map' | 'list'

function toggleBrowseMode(){
  browseMode=browseMode==='map'?'list':'map';
  nav('browse');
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
  if(window.pmOn&&pmOn()){if(view==='post'){pmhOpen();return;}if(view==='postjob')pmLeaveToPost();if(view==='list')view='map';} // Pro mode: its own + menu (js/pro-hire.js), no list
  document.querySelectorAll('.app-view').forEach(v=>v.classList.remove('active'));
  document.querySelectorAll('.nav-i').forEach(n=>n.classList.remove('active'));

  // Handle 'browse': shows map or list based on browseMode
  if(view==='browse'){
    document.getElementById('app-'+browseMode).classList.add('active');
    document.getElementById('ni-map').classList.add('active');
  } else if(view==='map'||view==='list'){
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
  document.getElementById('hs-btn')?.classList.toggle('nav-hide',!(view==='browse'||view==='map'||view==='list'));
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
  if(view==='myjobs'&&window.cfShow)cfShow(); // the Community tab (js/community-feed.js)
  if(view==='myjobs'){if(!tabFresh('myjobs'))loadMyJobs();} // list and rating prompts: reload unless loaded in the last minute (js/core-state.js)
  if(view==='post'){updateForkHelperCard();updateForkIdvCard();}
  if(view==='postjob')resetPost();
  if(view==='messages'&&!tabFresh('messages')){loadMessages(true);} // true: draws the list already downloaded for the unread dot (js/messages.js)
  if(view==='profile')loadProfile();
  if(view==='helper')openHelperScreen();
  updateNotifNudge();
}
