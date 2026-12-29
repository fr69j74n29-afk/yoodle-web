// Showing the app after sign-in (showApp) and the signed-out screen.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

// Signed out (sign-out button, "Not now. Sign out", account deleted, session ended): close everything a member had
// open, so nothing is left over the landing page (Settings after deleting, the Terms card; 2 Dec 2026). Each panel is
// closed without its usual close function where that would load data (closeChat reloads Messages) or reopen another
// sheet (closeOtherProfile).
function closeAllMemberOverlays(){
  try{if(document.getElementById('chat-modal')?.classList.contains('open')){
    if(window.yoodiOnClose)yoodiOnClose();if(window.ctChatReset)ctChatReset();if(window.supportOnClose)supportOnClose();
    activeChatConvId=null;
  }}catch(e){}
  try{if(window.cpReset)cpReset();}catch(e){} // photos in chats (js/chat-photos.js)
  try{if(window.svReset)svReset();if(window.shReset)shReset();}catch(e){} // saved jobs and helpers (js/saved.js), cards in chats (js/share-card.js)
  try{if(window.ncReset)ncReset();}catch(e){} // new chats: list, live channels, switch (js/new-chats.js)
  try{if(window.pmReset)pmReset();}catch(e){} // Pro mode (js/pro-mode.js)
  try{_opParentModal=null;}catch(e){}
  // Sheets and panels opened with openOv() / classList 'open' (Settings, chat, job, profiles, ratings, services, ...)
  document.querySelectorAll('.modal-ov.open,.hs-ov.open,.op-ov.open,.del-ov.open,.live-ov.open,.ref-modal.open,.loc-suggestions.open')
    .forEach(el=>el.classList.remove('open'));
  // Full-screen gates shown with style.display
  for(const g of['terms-gate','suspended-gate','home-gate']){const el=document.getElementById(g);if(el)el.style.display='none';}
  // Prompts built on the fly (notifications, helper street, paused listing)
  for(const id of['push-ask','hp-area-ask','hsvc-resume'])document.getElementById(id)?.remove();
}
function showAuthScreen(){closeAllMemberOverlays();_notifs=[];renderNotifBadge();closeOv('nt-sheet');myViewStats=null;renderViewBadge();closeViewPanel();document.getElementById('view-auth').style.display='flex';document.getElementById('view-main').style.display='none';document.documentElement.classList.add('on-landing');}

let _appStartedFor=null;
function _startApp(session){
  me=session.user;
  if(_appStartedFor===session.user.id)return;
  _appStartedFor=session.user.id;
  showApp();
}
async function showApp(){
  if(window.appGuestEnd)appGuestEnd(); // leaving the app guest mode (Step 6, js/guest-map.js)
  if(window.pmEarly)pmEarly(); // Pro mode: this account's saved choice, before the first screen (js/pro-mode.js)
  window._agHadMember=true; // signing out later reloads into guest mode (clears the member pins and data)
  document.getElementById('view-auth').style.display='none';document.documentElement.classList.remove('on-landing','app-boot');
  const m=document.getElementById('view-main');m.style.display='flex';m.style.flexDirection='column';
  // Container just became visible: Leaflet needs to recalc tile positions.
  // The start-up loadJobs() below waits for this resize + radius sync, so it runs once with the right ring size.
  let _viewReadyRes; const _viewReady=new Promise(r=>_viewReadyRes=r);
  if(map){
    const _sv=JSON.parse(localStorage.getItem('yoodle_map')||'null'), _hasSavedZoom=!!_sv?.zoom;
    // Saved zoom from storage, not the live map: after the app guest mode (Step 6) the map is still at the GTA guest zoom.
    const _c0=map.getCenter(), _lat=userLat??_c0.lat, _lng=userLng??_c0.lng, _z=_hasSavedZoom?_sv.zoom-ZOFF:map.getZoom();
    setTimeout(()=>{
      try{
      _mapResize();
      // First load (no saved zoom): show the default radius (RADIUS_KM, 10 km)
      const z2=_hasSavedZoom?_z:kmToZoom(RADIUS_KM,_lat);
      _mapSetView(_lat,_lng,z2);
      _syncRadiusToMap(); // saved view: no zoomend fires, so match RADIUS_KM to the ring
      updateCircleOverlay();
      }finally{_viewReadyRes();}
    },150);
    setTimeout(()=>{_mapResize();_mapSetView(_lat,_lng,_hasSavedZoom?_z:map.getZoom());updateCircleOverlay();},600);
  }else _viewReadyRes();
  setAvatar();
  if(window.dsCheck)dsCheck(); // YoodleTrust device signals (js/device-signals.js), fire-and-forget; before the suspension gate on purpose
  if(await startupChecks())return; // suspended: stop here
  if(window.pmLoad)pmLoad(); // Pro mode: is there a Pro profile? fire-and-forget (js/pro-mode.js)
  if(window.iapRecover)iapRecover(); // app 1.1+: Apple purchases not yet recorded (js/id-verification.js), fire-and-forget
  if(window.mdCheck)mdCheck(); // device kind for admin notifications (js/member-device.js), fire-and-forget (profile, gates, demo, blocks in one round trip)
  await Promise.race([_viewReady,new Promise(r=>setTimeout(r,1000))]); // map resized + ring synced (max 1 s)
  loadJobs(); // the one start-up load (before: a 2nd load also ran from the resize timer)
  loadViewStats(); // eye badge (helpers only)
  ysInit(); // Find a helper counts + Post a Job category picker
  closeAuthSheet();
  restoreGuestDraft();
  if(window._openEmailSettings)nav('profile');
  // Silent GPS refresh on login: only when permission was ALREADY granted and the
  // 30-min cache is stale. Fresh cache → no GPS at all (battery). Never prompts.
  // Permissions API may be absent on older iOS Safari (<16) → try/catch falls back
  // to today's tap-to-locate behaviour.
  try{
    const _GP=IS_NATIVE&&window.Capacitor.Plugins.Geolocation; // app: ask iOS/Android, not WebKit's own permission state
    if(_GP&&!isDemoAccount&&!_restoreCachedGps()){
      _GP.checkPermissions().then(p=>{if(p&&p.location==='granted')locateUser(true);}).catch(()=>{});
    }else if(!IS_NATIVE&&!isDemoAccount&&navigator.permissions&&navigator.geolocation&&!_restoreCachedGps()){
      navigator.permissions.query({name:'geolocation'}).then(p=>{
        if(p.state==='granted')locateUser(true);
      }).catch(()=>{});
    }
  }catch(e){}
  subscribeToMessages();
  registerOneSignal();
  processReferral();
  if(window.yoodiInit)yoodiInit(); // Yoodi on the map + her draft links (js/yoodi.js)
  handleHelperLanding();
  if(window._idvReturn)handleIdvReturn();
  loadReadyIds(); // ⚡ Ready to work bolts (signed-in only)
  if(window._readyLand)handleReadyLanding();
  handleEmailJobLanding();
  recordOnboardPath();
  if(window.linkLandingVisit)linkLandingVisit(); // landing visitors → sign-in rate (js/landing-visits.js)
  logActive();
  loadPoints();
  loadNotifications(); // bell count in the top bar
  if(window.ncInit)ncInit(); // new chats, if switched on for this member (js/new-chats.js)
  if(window.cpInit)cpInit(); // photos in chats, if switched on for this member (js/chat-photos.js)
  if(window.cnResume)cnResume(); // opened an invitation or scanned a QR code (?connect=, js/connect.js)
  if(window._openBell){window._openBell=false;openNotifications();} // tapped an admin notification push (?nt=1, js/main.js)
  setTimeout(async()=>{
    let tid=window._pendingNotifTaskId||null;
    let cid=window._pendingNotifConvId||null;
    let nid=window._pendingChatId||null; // new chat (js/new-chats.js)
    window._pendingNotifTaskId=null;
    window._pendingNotifConvId=null;
    window._pendingChatId=null;
    let gid=window._pendingGroupId||null;window._pendingGroupId=null; // group chat (js/groups.js)
    // Deep link saved before sign-in (yoodle_chat_land): used once, 7-day limit
    try{
      const d=JSON.parse(localStorage.getItem('yoodle_chat_land')||'null');
      localStorage.removeItem('yoodle_chat_land');
      if(!tid&&d&&d.t&&Date.now()-(d.ts||0)<7*24*60*60*1000){tid=d.t;cid=d.c||null;}
      if(!tid&&!nid&&d&&d.n&&Date.now()-(d.ts||0)<7*24*60*60*1000)nid=d.n;
      if(!tid&&!nid&&!gid&&d&&d.g&&Date.now()-(d.ts||0)<7*24*60*60*1000)gid=d.g;
    }catch(e){}
    if(tid)await openChatFromNotification(tid,cid);
    else if(nid&&window.ncOpenFromLink)await ncOpenFromLink(nid);
    else if(gid&&window.grOpenFromLink)await grOpenFromLink(gid);
  },1500);
  loadPendingRatings();
  refreshUnreadCount();
  startUnreadPoller();
  setTimeout(updateNotifNudge, 2000);
  setTimeout(updateNotifNudge, 5000);
}


async function setAvatar(){
  if(!me)return;
  const av=document.getElementById('top-av');
  if(!av)return;
  const pic=avatarImg(me.user_metadata?.avatar_url);
  if(pic){av.innerHTML=pic;return;}
  if(sb){
    const{data}=await sb.from('profiles').select('name,avatar_color').eq('id',myProfileId||me.id).maybeSingle();
    const name=data?.name||me.email?.split('@')[0]||'Y';
    av.innerHTML=avatarCircle(name,data?.avatar_color,'36px','14px');
  } else {
    av.textContent=(me.user_metadata?.full_name||me.email||'?')[0].toUpperCase();
  }
}

// Which features are switched on for me (feature_flags; admin.html → KILL SWITCHES), and my teams: one question when the app opens.
// js/new-chats.js and js/chat-photos.js both use the same answer. No answer: everything stays off.
let _sw=null;
function _swAsk(){return sb.rpc('my_switches').then(x=>x,e=>({error:e}));} // asked once more after 3 s if it fails: chats, photos and teams all wait for it
function mySwitches(){
  const pid=myProfileId||me.id;
  if(!_sw||_sw.pid!==pid||Date.now()-_sw.at>5000)_sw={pid,at:Date.now(),p:_swAsk().then(x=>x.error?new Promise(r=>setTimeout(r,3000)).then(_swAsk):x)
    .then(x=>{if(window.svInit&&(myProfileId||me?.id)===pid){try{svInit(x.data?.saved);}catch(e){console.warn('[saved]',e);}}return x;})}; // saved jobs and helpers (js/saved.js)
  return _sw.p;
}
