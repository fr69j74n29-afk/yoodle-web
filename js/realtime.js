// Unread badge, polling and realtime messages.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let realtimeChannel=null;

// ── UNREAD BADGE: single source of truth from DB ──
let _msgUnread=false; // last known unread-messages state; the dot also shows for unread notifications
function _setMessageBadge(hasUnread){
  _msgUnread=!!hasUnread;
  hasUnread=_msgUnread||_notifs.some(x=>!x.read_at)||!!(window.ctAsks&&ctAsks())||!!(window.grAsks&&grAsks()); // ctAsks: someone wants to connect (js/contacts.js); grAsks: invited to a group (js/groups.js)
  const btn=document.getElementById('ni-messages');if(!btn)return;
  const existing=btn.querySelector('.msg-badge');
  if(hasUnread&&!existing){
    const badge=document.createElement('div');badge.className='msg-badge';
    badge.style.cssText='position:absolute;top:4px;right:10px;width:8px;height:8px;border-radius:50%;background:var(--pink);';
    btn.style.position='relative';btn.appendChild(badge);
  } else if(!hasUnread&&existing){
    existing.remove();
  }
}
// Always query DB: realtime and poller both call this
let _unreadSeq=0; // the newest question wins: an older, slower answer (from before a chat was marked as read) must not turn the dot on again
async function refreshUnreadCount(){
  if(!sb||!me)return;
  const pid=myProfileId||me.id,seq=++_unreadSeq,at=Date.now(),dirt=tabCache.messages.dirt;
  const[{data},nc]=await Promise.all([ibJobs(),window.ncRows?ncRows():[]]); // nc: new chats (js/new-chats.js), [] while switched off. One request together, and only the changes: js/inbox.js
  if(seq!==_unreadSeq||!me||pid!==(myProfileId||me.id))return; // a newer question, signed out, or another account
  const hasAny=convReachable(data).some(c=>c.has_unread)||nc.some(c=>c.has_unread); // only chats the member can open (js/core-state.js), or the dot could never clear
  _setMessageBadge(hasAny);
  if(window.ctStale)ctStale();
  // Nothing changed while this was on its way, and the new chats came too (NC.miss: that call failed, the last rows were used)
  const same=tabCache.messages.dirt===dirt&&!(window.NC&&NC.miss);
  const diff=!!data&&tabConvSig(data)+(nc.length?ncSig(nc):'')!==tabCache.messages.sig;
  if(diff)tabDirty('messages'); // Messages list is out of date: reload on the next visit
  if(data)tabKeep('messages',pid,same?at:0,{data,nc}); // for the next visit to Messages (js/core-state.js)
  // Messages is open and shows something older: draw these rows now, or the dot would be on with nothing new in the list
  if(diff&&!tabCache.messages.busy&&document.getElementById('app-messages')?.classList.contains('active'))loadMessages(true);
}
function clearMessageBadge(){_setMessageBadge(false);}

let _unreadPollInterval=null,_lastUnreadPoll=0;
// Every 60s while the live link is down or the Messages tab is open. Otherwise every 5 min: new messages in job chats arrive live.
// In between, the list is asked for changes every 60s (js/inbox.js), for the private chats: a brand new one has no live link yet. Hidden tabs: every 5 min.
// Returning to the tab triggers an immediate catch-up via _onVisibility → _catchUpMessages().
function _unreadPollTick(){
  const hidden=document.visibilityState!=='visible',live=realtimeChannel?.state==='joined'&&!document.getElementById('app-messages')?.classList.contains('active');
  if((hidden||live)&&Date.now()-_lastUnreadPoll<5*60*1000){
    if(!hidden&&me&&window.ncRows&&NC.on){const was=ncSig(NC.rows);ncRows().then(nc=>{if(ncSig(nc)!==was)refreshUnreadCount();},()=>{});}
    return;
  }
  _lastUnreadPoll=Date.now();
  refreshUnreadCount();
}
function startUnreadPoller(){
  if(_unreadPollInterval)clearInterval(_unreadPollInterval);
  _lastUnreadPoll=Date.now();
  _unreadPollInterval=setInterval(_unreadPollTick,60000);
  // re-check whenever the tab comes back into focus
  document.removeEventListener('visibilitychange',_onVisibility);
  document.addEventListener('visibilitychange',_onVisibility);
  window.removeEventListener('online',_onOnline);
  window.addEventListener('online',_onOnline);
}
function _onVisibility(){
  if(document.visibilityState!=='visible'){_hiddenAt=Date.now();return;}
  if(document.visibilityState==='visible'){
    const _away=_hiddenAt?Date.now()-_hiddenAt:0;_hiddenAt=0;
    // Back after 10+ min away: re-check suspension/terms. Jobs/helpers already refresh on tab return.
    if(me&&sb&&_away>10*60*1000)checkAccountGates();
    // Away >30s (iOS may leave a dead socket looking "joined") or not joined → reconnect
    if(me&&sb&&(_away>30000||realtimeChannel?.state!=='joined'))subscribeToMessages();
    _catchUpMessages(); // includes refreshUnreadCount()
    logActive();
    if(me&&sb&&Date.now()-_viewStatsAt>15*60*1000)loadViewStats();
    // Restore GPS cache if in-memory was lost (e.g. post-form reset)
    if(!gpsLat||!gpsLng){
      const _c=_restoreCachedGps();
      if(_c){gpsLat=_c.lat;gpsLng=_c.lng;locationSource='gps';}
    }
    if(map){
      const _mapActive=document.getElementById('app-map')?.classList.contains('active');
      if(_mapActive){
        // Snapshot position before invalidateSize to prevent drift
        const _c0=map.getCenter(), _lat=userLat??_c0.lat, _lng=userLng??_c0.lng, _z=map.getZoom();
        if(gpsLat&&gpsLng)updateGpsDot();
        try{map.triggerRepaint();}catch(e){} // iOS: redraw after backgrounding
        setTimeout(()=>{_mapResize();_mapSetView(_lat,_lng,_z);updateCircleOverlay();},150);
        setTimeout(()=>{_mapResize();_mapSetView(_lat,_lng,_z);updateCircleOverlay();if(me&&!mapCovered(90000))loadJobs();},600); // back within a minute and a half: the pins are still good
      }
      // If map tab is hidden, nav() will re-anchor when user switches to it
    }
  }
}

function subscribeToMessages(){
  if(!sb||!me)return;
  if(realtimeChannel)sb.removeChannel(realtimeChannel);
  const ch=realtimeChannel=sb.channel('messages-notify').on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'receiver_id=eq.'+(myProfileId||me.id)},payload=>{
    const msg=payload.new;const pid=myProfileId||me.id;
    if(msg.receiver_id===pid&&msg.sender_id!==pid){
      playNotificationSound();
      const chatOpen=activeChatConvId&&activeChatConvId===msg.conversation_id;
      if(chatOpen){
        csIn('job:'+msg.conversation_id,msg,()=>chatMsgHtml(msg)); // shown now, from what just arrived (js/chat-send.js); the load below adds the rest
        sb.rpc('mark_conversation_read',{p_conversation_id:activeChatConvId,p_user_id:pid})
          .then(()=>refreshUnreadCount());
        loadChatMessages(true);
      } else {
        tabDirty('messages'); // a new message: the next Messages visit reloads (js/core-state.js)
        refreshUnreadCount();
        const msgView=document.getElementById('app-messages');
        if(msgView?.classList.contains('active'))loadMessages();
      }
    }
  }).on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'profile_id=eq.'+(myProfileId||me.id)},payload=>{
    _onNewNotification(payload.new||{}); // live notifications (migration 20261127_003)
  }).subscribe(status=>{
    if(ch!==realtimeChannel)return; // old channel closing after a resubscribe: ignore
    if(status==='SUBSCRIBED'){_rtRetry=0;return;}
    if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED')_scheduleRtResubscribe();
  });
}
// Realtime keep-alive: the socket dies when the phone sleeps / tab is backgrounded.
// Reconnect with backoff, and on return pull anything missed while away.
let _rtRetry=0,_rtTimer=null,_hiddenAt=0;
function _scheduleRtResubscribe(){
  if(_rtTimer||!sb||!me)return;
  const d=Math.min(30000,2000*Math.pow(2,_rtRetry++));
  _rtTimer=setTimeout(()=>{_rtTimer=null;if(document.visibilityState==='visible'&&me&&sb)subscribeToMessages();},d);
}
function _catchUpMessages(){
  if(!sb||!me)return;
  refreshUnreadCount();
  if(window.ncCatchUp)ncCatchUp(); // new chat on screen (js/new-chats.js)
  if(activeChatConvId){
    const pid=myProfileId||me.id;
    loadChatMessages(true);
    sb.rpc('mark_conversation_read',{p_conversation_id:activeChatConvId,p_user_id:pid}).then(()=>refreshUnreadCount(),()=>{});
  }
  if(document.getElementById('app-messages')?.classList.contains('active')){loadMessages();if(window.ctRefresh)ctRefresh();} // requests missed while the live link was down
  else if(window.ctStale)ctStale(); // the count on the address-book icon, at most once a minute
}
// A new notification arrived live: bell count; contact requests / accepts also update Contacts and Messages.
function _onNewNotification(n){
  if(window.loadNotifications)loadNotifications();
  if(/^friend/.test(n.kind||'')){
    if(window.ctRefresh)ctRefresh();                // Contacts list + tab badge (js/contacts.js)
    tabDirty('messages');                           // an accepted request starts a contact chat
    if(document.getElementById('app-messages')?.classList.contains('active'))loadMessages();
  }
}
function _onOnline(){if(me&&sb){subscribeToMessages();_catchUpMessages();}}
