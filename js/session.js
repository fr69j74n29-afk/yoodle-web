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
  try{csReset();}catch(e){} // messages on their way (js/chat-send.js)
  try{if(window.paReset)paReset();}catch(e){} // the notifications bar (js/push-ask.js)
  try{if(window.ksStop)ksStop();}catch(e){} // chats kept on this device (js/chat-store.js)
  try{if(window.mmLeave)mmLeave();rxReset();}catch(e){} // message menu, reactions (js/message-menu.js, js/reactions.js)
  try{if(window.cpReset)cpReset();}catch(e){} // photos in chats (js/chat-photos.js)
  try{if(window.svReset)svReset();if(window.shReset)shReset();}catch(e){} // saved jobs and helpers (js/saved.js), cards in chats (js/share-card.js)
  try{if(window.ncReset)ncReset();}catch(e){} // new chats: list, live channels, switch (js/new-chats.js)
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
// A tapped notification or chat link waits here until the start-up checks are done (28 Dec 2026, yoodle-docs #113)
let _appStarting=false; // showApp() has begun, the checks (suspended, Terms, blocks) haven't finished: js/native-push.js and js/main.js keep the chat id
// The chat to open, once: {t,c} job chat, {n} private chat, {g} group. null: a normal start.
function _takeChatLand(){
  let land=window._pendingNotifTaskId?{t:window._pendingNotifTaskId,c:window._pendingNotifConvId||null}:window._pendingChatId?{n:window._pendingChatId}:window._pendingGroupId?{g:window._pendingGroupId}:null;
  window._pendingNotifTaskId=window._pendingNotifConvId=window._pendingChatId=window._pendingGroupId=null;
  // Deep link saved before sign-in (yoodle_chat_land): used once, 7-day limit
  try{
    const d=JSON.parse(localStorage.getItem('yoodle_chat_land')||'null');
    localStorage.removeItem('yoodle_chat_land');
    if(!land&&d&&Date.now()-(d.ts||0)<7*24*60*60*1000)land=d.t?{t:d.t,c:d.c||null}:d.n?{n:d.n}:d.g?{g:d.g}:null;
  }catch(e){}
  return land;
}
async function _openChatLand(l){
  try{
    if(l.t)await openChatFromNotification(l.t,l.c);
    else if(l.n&&window.ncOpenFromLink)await ncOpenFromLink(l.n);
    else if(l.g&&window.grOpenFromLink)await grOpenFromLink(l.g);
  }catch(e){console.warn('chat link',e);}
}
// In the app: js/auth.js passes every link the app is opened with. True when it was a chat link, https://yoodle.ca/chat/?task_id=…&conv_id=…
// ("Reply" in an email, 28 Dec 2026, yoodle-docs #114). launch: from getLaunchUrl(), which repeats the same link after every page reload (a live
// update), so there each is used once per app start. A cold start reports the link both ways: the second within 5 seconds is the same tap.
let _chatLinkLast={u:null,at:0};
function chatAppLink(url,launch){
  if(!/^https:\/\/yoodle\.ca\/chat\/?(?=[?#]|$)/i.test(url||''))return false;
  const id=k=>(new RegExp('[?&]'+k+'=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[&#]|$)','i').exec(url)||[])[1]?.toLowerCase()||null;
  const t=id('task_id'),c=id('conv_id');
  if(!t)return true; // cut off or damaged: the app just opens
  const KEY='yoodle_chat_app_links',u=t+(c||'');
  let done=[];try{done=JSON.parse(sessionStorage.getItem(KEY)||'[]')||[];}catch(e){}
  if(launch&&done.includes(u))return true;
  if(_chatLinkLast.u===u&&Date.now()-_chatLinkLast.at<5000)return true;
  _chatLinkLast={u,at:Date.now()};
  try{sessionStorage.setItem(KEY,JSON.stringify([...done.filter(x=>x!==u).slice(-9),u]));}catch(e){}
  if(me&&!_appStarting){_openChatLand({t,c});return true;}
  window._pendingNotifTaskId=t;window._pendingNotifConvId=c; // still starting: showApp() opens it after its checks
  sb.auth.getSession().then(({data})=>{
    if(data?.session)return;
    try{localStorage.setItem('yoodle_chat_land',JSON.stringify({t,c,ts:Date.now()}));}catch(e){} // signed out: keep it through sign-in
    toast('Sign in to open this chat');
  },()=>{});
  return true;
}
function _startApp(session){
  me=session.user;
  if(_appStartedFor===session.user.id)return;
  _appStartedFor=session.user.id;
  showApp();
}
async function showApp(){
  _appStarting=true;
  if(window.appGuestEnd)appGuestEnd(); // leaving the app guest mode (Step 6, js/guest-map.js)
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
    setTimeout(()=>{if(!document.getElementById('app-map')?.classList.contains('active'))return; // a chat was opened first: nav() does this on the way back
      _mapResize();_mapSetView(_lat,_lng,_hasSavedZoom?_z:map.getZoom());updateCircleOverlay();},600);
  }else _viewReadyRes();
  setAvatar();
  if(window.dsCheck)dsCheck(); // YoodleTrust device signals (js/device-signals.js), fire-and-forget; before the suspension gate on purpose
  if(await startupChecks())return; // suspended: stop here
  if(window.iapRecover)iapRecover(); // app 1.1+: Apple purchases not yet recorded (js/id-verification.js), fire-and-forget
  if(window.mdCheck)mdCheck(); // device kind for admin notifications (js/member-device.js), fire-and-forget (profile, gates, demo, blocks in one round trip)
  await Promise.race([_viewReady,new Promise(r=>setTimeout(r,1000))]); // map resized + ring synced (max 1 s)
  // Tapped a notification or a chat link: that chat first, the map and the rest after it (at most 2.5 s later). A normal start skips this.
  const land=_takeChatLand();_appStarting=false;
  if(land){
    closeAuthSheet();
    restoreGuestDraft(); // may change tabs, which closes a chat: before it opens
    if(window.ncInit)ncInit(); // private and group chats wait for its answer (NC.ready)
    if(window.cpInit)cpInit();
    subscribeToMessages();
    await Promise.race([_openChatLand(land),new Promise(r=>setTimeout(r,2500))]);
    if(!me)return; // signed out meanwhile
  }
  loadJobs(); // the one start-up load (before: a 2nd load also ran from the resize timer)
  loadViewStats(); // eye badge (helpers only)
  ysInit(); // Find a helper counts + Post a Job category picker
  if(!land){closeAuthSheet();restoreGuestDraft();}
  if(window._openEmailSettings&&!land)nav('profile');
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
  if(!land)subscribeToMessages();
  registerOneSignal();
  processReferral();
  if(window.yoodiInit)yoodiInit(); // Yoodi on the map + her draft links (js/yoodi.js)
  if(!land)handleHelperLanding(); // these two open another screen, over or instead of the chat: they keep until the next start
  if(window._idvReturn)handleIdvReturn();
  loadReadyIds(); // ⚡ Ready to work bolts (signed-in only)
  if(window._readyLand)handleReadyLanding();
  if(!land)handleEmailJobLanding();
  recordOnboardPath();
  if(window.linkLandingVisit)linkLandingVisit(); // landing visitors → sign-in rate (js/landing-visits.js)
  logActive();
  loadPoints();
  loadNotifications(); // bell count in the top bar
  if(!land&&window.ncInit)ncInit(); // new chats, if switched on for this member (js/new-chats.js)
  if(!land&&window.cpInit)cpInit(); // photos in chats, if switched on for this member (js/chat-photos.js)
  if(window.cnResume)cnResume(); // opened an invitation or scanned a QR code (?connect=, js/connect.js)
  if(window._openBell){window._openBell=false;openNotifications();} // tapped an admin notification push (?nt=1, js/main.js)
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
