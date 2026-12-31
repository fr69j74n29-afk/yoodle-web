// Startup: runs once the page has loaded (DOMContentLoaded).
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

// Back from a sign-in (Google, or a link in an old email) but still signed out: say so and tidy the address.
function _signInUnfinished(){
  if(IS_NATIVE)return;
  const u=new URL(location.href),q=u.searchParams;
  if(!q.has('code')&&!q.has('error_code')&&q.get('error')!=='access_denied'&&!/[#&](access_token|error_code|error)=/.test(u.hash))return;
  ['code','error','error_code','error_description'].forEach(k=>q.delete(k));
  history.replaceState({},'',u.pathname+u.search);
  toast('Sign-in didn\'t finish. Please try again, or ask for a code by email');
}

window.addEventListener('DOMContentLoaded', () => {
  // Read URL params (notification deep-link + referral code)
  const _notifParams = new URLSearchParams(window.location.search);
  const _notifTaskId = _notifParams.get('task_id');
  const _notifConvId = _notifParams.get('conv_id');
  const _chatId = _notifParams.get('chat_id'); // new chat (js/new-chats.js)
  const _groupId = _notifParams.get('group_id'); // group chat (js/groups.js)
  const _refCode = _notifParams.get('ref');
  if(window.cnLand)cnLand(_notifParams.get('connect')); // invitation link or QR code (js/connect.js)
  const _openEmail = _notifParams.get('open')==='email-settings';
  // Email/push "Keep my job up" / "Keep me listed" one-tap renew link: ?renew={token}. Handled after sb is created.
  const _renewTok = _notifParams.get('renew');
  if(_renewTok && /^[0-9a-f-]{36}$/i.test(_renewTok)) window._renewToken = _renewTok;
  // Back from Stripe (ID verification): ?idv=paid|cancel|done: handled in handleIdvReturn() once signed in
  const _idvRet = _notifParams.get('idv');
  if(_idvRet==='paid'||_idvRet==='cancel'||_idvRet==='done') window._idvReturn = _idvRet;
  const _jaRet = _notifParams.get('ja'); // back from Stripe (Job alerts): jaReturn() in js/job-alerts.js, once signed in
  if(_jaRet==='done'||_jaRet==='cancel'||_jaRet==='back') window._jaReturn = _jaRet;
  if(_openEmail) window._openEmailSettings = true;
  // Admin notification push (6 Dec 2026): ?nt=1 → open the notifications bell once signed in (js/session.js)
  if(_notifParams.get('nt')==='1') window._openBell = true;
  // Evening push "Ready to work tomorrow?": ?ready=today|tomorrow: handled in handleReadyLanding() once signed in
  const _readyLand = _notifParams.get('ready');
  if(_readyLand==='today'||_readyLand==='tomorrow') window._readyLand = _readyLand;
  // Expiry reminder email "Edit your job" (?edit={task_id}) / "Post a new one" (?post=1) -
  // kept in localStorage so they survive sign-in (Google OAuth reloads the page). Handled in handleEmailJobLanding().
  const _editLand = _notifParams.get('edit');
  const _postLand = _notifParams.get('post')==='1';
  if(_editLand && /^[0-9a-f-]{36}$/i.test(_editLand)){
    try{localStorage.setItem('yoodle_job_land', JSON.stringify({e:_editLand, ts:Date.now()}));}catch(e){}
  }else if(_postLand){
    try{localStorage.setItem('yoodle_job_land', JSON.stringify({p:1, ts:Date.now()}));}catch(e){}
  }
  // Helper page "Contact on Yoodle" deep link: ?helper={id}[&s=share|fwd]: kept in localStorage
  // so it survives sign-in (Google OAuth reloads the page). Handled in handleHelperLanding().
  const _landHelper = _notifParams.get('helper');
  if(_landHelper && /^[0-9a-f-]{36}$/i.test(_landHelper)){
    const _landSrc = _notifParams.get('s');
    try{localStorage.setItem('yoodle_helper_land', JSON.stringify({h:_landHelper, s:(_landSrc==='share'||_landSrc==='fwd'||_landSrc==='pro')?_landSrc:null, ts:Date.now()}));}catch(e){}
  }
  if(_refCode){
    localStorage.setItem('yoodle_ref', _refCode);
  }
  if(_notifTaskId){
    window._pendingNotifTaskId = _notifTaskId;
    window._pendingNotifConvId = _notifConvId;
    // Email "Reply" links: keep through sign-in: Google OAuth reloads the page
    if(/^[0-9a-f-]{36}$/i.test(_notifTaskId)){
      try{localStorage.setItem('yoodle_chat_land', JSON.stringify({t:_notifTaskId, c:(_notifConvId&&/^[0-9a-f-]{36}$/i.test(_notifConvId))?_notifConvId:null, ts:Date.now()}));}catch(e){}
    }
  }
  if(_chatId && /^[0-9a-f-]{36}$/i.test(_chatId)){
    window._pendingChatId = _chatId;
    try{localStorage.setItem('yoodle_chat_land', JSON.stringify({n:_chatId, ts:Date.now()}));}catch(e){} // keep through sign-in, like the job chat links
  }
  if(_groupId && /^[0-9a-f-]{36}$/i.test(_groupId)){
    window._pendingGroupId = _groupId;
    try{localStorage.setItem('yoodle_chat_land', JSON.stringify({g:_groupId, ts:Date.now()}));}catch(e){}
  }
  if(_notifTaskId || _chatId || _groupId || _refCode || _openEmail || _landHelper || window._idvReturn || window._jaReturn || window._renewToken || window._readyLand || _editLand || _postLand){
    window.history.replaceState({}, '', '/');
  }
  if(window.navigator.standalone===true||window.matchMedia('(display-mode:standalone)').matches){
    const tip=document.getElementById('ios-pwa-tip');
    if(tip)tip.style.display='block';
  }
  initMap();
  setTimeout(_mlCssReady,3000); // fallback: show the map even if maplibre-gl.css is slow / blocked
  if (SUPABASE_URL === 'YOUR_SUPABASE_URL') {
  }

  // Register OneSignal notification click listener early: before auth -
  // so cold starts (app opened by tapping a notification) are captured.
  window.OneSignalDeferred=window.OneSignalDeferred||[];
  window.OneSignalDeferred.push(function(os){
    os.Notifications.addEventListener('click',async function(event){
      const data=event.notification.additionalData;
      const taskId=data?.task_id;
      const convId=data?.conversation_id;
      if(data?.chat_id){ // new chat (js/new-chats.js)
        if(me&&sb&&!_appStarting&&window.ncOpenFromLink)await ncOpenFromLink(data.chat_id);else window._pendingChatId=data.chat_id;
        return;
      }
      if(data?.group_id){ // group chat (js/groups.js)
        if(me&&sb&&!_appStarting&&window.grOpenFromLink)await grOpenFromLink(data.group_id);else window._pendingGroupId=data.group_id;
        return;
      }
      if(!taskId)return;
      if(me&&sb&&!_appStarting){ // still starting: js/session.js opens it after the checks
        await openChatFromNotification(taskId,convId);
      }else{
        window._pendingNotifTaskId=taskId;
        window._pendingNotifConvId=convId;
      }
    });
  });

  // App: PKCE flow, so the deep link carries a one-time ?code= (exchanged below) instead of tokens in the URL. Website: the same since Milestone 3;
  // the code only works in the browser that started the sign-in. Every page on yoodle.ca shares one session, so keep all of them on this.
  // App (24 Nov 2026): the session is kept in native storage (@capacitor/preferences), which iOS never clears, instead of
  // the web view's localStorage, which iOS can clear when the phone is low on space. App builds without the plugin keep localStorage.
  sb = IS_NATIVE
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, {auth:{flowType:'pkce',detectSessionInUrl:false,...(_nativeAuthStorage()?{storage:_nativeAuthStorage()}:{})}})
    : window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, {auth:{flowType:'pkce'}});
  if(IS_NATIVE)_nativeAuthInit();
  if(window._renewToken)handleRenewLink(window._renewToken);
  loadVerifiedIds(); // ID verified badges (public list, signed in or not)
  // Start-up once per signed-in user. Supabase also fires auth events on token refresh (~hourly) and tab focus,
  // and getSession + INITIAL_SESSION both fire on load: repeats only update the session user
  // (showApp() is ≈24 API calls + a map recentre).
  sb.auth.getSession().then(({data:{session}})=>{
    if(session)return _startApp(session);
    _signInUnfinished();
    // iOS app (and staging ?app=1): guest mode on the full map (Step 6); website: guest map preview on the landing page (js/guest-map.js)
    if(!(window.appGuestStart&&appGuestStart())){
      if(window.trackLandingVisit)trackLandingVisit(); // landing visitors → sign-in rate (js/landing-visits.js); app guests never see the landing page
      if(window.guestPreviewInit)guestPreviewInit();
    }
    if(window.cnGuest)cnGuest(); // came from an invitation: "Roman invited you to connect" (js/connect.js)
    // Signed out and came from the expiry email: edit → ask to sign in; post → open the guest post form
    try{
      const d=JSON.parse(localStorage.getItem('yoodle_job_land')||'null');
      if(d&&d.e&&!window._renewToken)showRenewNote('Sign in to edit your job.');
      else if(d&&d.p)openGuestPost();
    }catch(e){}
  });
  sb.auth.onAuthStateChange((_e,session)=>{
    if(session)_startApp(session);
    else{me=null;if(window.ksNoSession)ksNoSession(_e);/* chats kept on this device (js/chat-store.js) */_appStartedFor=null;if(window.dsSignedOut)dsSignedOut();_resetHomeState();/* last GPS + home-base state (js/location.js) */showAuthScreen();if(!(window.appGuestStart&&appGuestStart())&&window.guestPreviewInit)guestPreviewInit();}
  });
});
