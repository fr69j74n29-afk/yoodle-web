// Asking members to turn on notifications (31 Dec 2026, Roman). No pop-up: a slim bar or a row where they already are.
//
// When, only while push is off on this device. Every time:
//   'apply' asked about a job: a row in the "Applied!" card · 'helper' set up a helper profile: a row on the "You're live" screen
//   'post' posted a job · 'renew' helper profile back on the map · 'contact' contacted a helper: the bar above the menu, instead of the usual toast
//   'reply' first answer in a chat somebody else started: the bar above the message box
// Once a week on this device: every other message or new contact (maybeAskPushAfterSend), and everything for who blocked notifications before.
// The bar above the message box also shows when the chat of an 'apply' or 'contact' is opened.
// It goes away with the X, on leaving the chat or screen, and for good once notifications are on.
// The button (paState): 'ask' Turn on · 'iphone' browser, can't get push: the app · 'android' browser: the app · 'home' iPhone browser where the
//   app isn't in the store: Add to Home Screen · 'blocked' said no before: Allow · null push is on, or this device can't have it.
// The app is only in the Canadian and US stores; the device's time zone decides which button.
// Classic script, same global scope as the other js/ files. Prefix pa.

const PA_WEEK=7*864e5,PA_KEY='yoodle_push_ask';
const PA_STORE={
  iphone:'https://apps.apple.com/app/apple-store/id6838532207?pt=129842503&ct=push-bar&mt=8',
  android:'https://play.google.com/store/apps/details?id=ca.yoodle.app&referrer=utm_source%3Dyoodle.ca%26utm_medium%3Dpush-bar'
};
const PA_TEXT={ // [what happened, what they'd get]
  apply:['Don\'t miss the answer','Know when they reply'],
  helper:['Don\'t miss a request','Know when a neighbour needs you'],
  post:['Your job is posted','Know when a helper replies'],
  renew:['You\'re back on the map','Know when a neighbour needs you'],
  contact:['Message sent','Know when they reply']
};
const PA_BTN={ask:'Turn on',iphone:'Get the app',android:'Get the app',home:'Add to Home Screen',blocked:'Allow'};
let _paChats=new Set(); // job chats I started just now and haven't closed the bar for

// Canada and the US, by the device's time zone: no location permission needed. Unknown: yes, that's where nearly all members are.
const PA_ZONES=new Set(('St_Johns Halifax Glace_Bay Moncton Goose_Bay Blanc-Sablon Toronto Montreal Nipigon Thunder_Bay Iqaluit Pangnirtung Atikokan Coral_Harbour '
  +'Winnipeg Rainy_River Resolute Rankin_Inlet Regina Swift_Current Edmonton Cambridge_Bay Yellowknife Inuvik Creston Dawson_Creek Fort_Nelson Whitehorse Dawson Vancouver '
  +'New_York Detroit Louisville Fort_Wayne Indianapolis Chicago Menominee Denver Boise Shiprock Phoenix Los_Angeles Anchorage Juneau Sitka Metlakatla Yakutat Nome Adak Atka').split(' ').map(z=>'America/'+z));
function paInStores(){
  let z='';try{z=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){}
  return !z||/^(UTC|Etc\/)/.test(z)||PA_ZONES.has(z)||z==='Pacific/Honolulu'||/^(US|Canada)\//.test(z)||/^America\/(Indiana|Kentucky|North_Dakota)\//.test(z);
}
// iPhone or iPad. An iPad's Safari says it's a Mac; only the touch screen tells them apart.
function paIosDevice(){return isIos()||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);}

function paState(){
  if(IS_NATIVE){const p=npPermission();return p==='default'?'ask':p==='denied'?'blocked':null;} // null too while OneSignal starts, and in an app without push
  if(paIosDevice()&&!isInStandaloneMode())return paInStores()?'iphone':'home';
  const p=window.Notification?.permission;
  if(p==='granted')return null;
  if(/android/i.test(navigator.userAgent)&&!isInStandaloneMode()&&paInStores())return 'android';
  return !p?null:p==='denied'?'blocked':'ask';
}

// ---------- asking ----------
// Permission is on but OneSignal stopped sending to this device: nothing to ask, turn it back on. (Yoodle never opts anyone out.)
function _paRepair(){
  if(IS_NATIVE||IS_STAGING||!window._osStarted||window.Notification?.permission!=='granted')return;
  try{const s=window.OneSignal?.User?.PushSubscription;if(s&&s.optedIn===false)Promise.resolve(s.optIn()).catch(()=>{});}catch(e){}
}
// May we ask now? If so, remembers it: an ordinary message right after doesn't ask again.
function _paDue(always){
  const st=me?paState():null;
  if(!st){if(me)_paRepair();return null;}
  const weekly=!always||st==='blocked'||(st==='android'&&window.Notification?.permission==='denied');
  try{
    if(weekly&&Date.now()-(+(localStorage.getItem(PA_KEY)||0))<PA_WEEK)return null;
    localStorage.setItem(PA_KEY,String(Date.now()));
  }catch(e){if(weekly)return null;} // no storage: only the "every time" moments
  return st;
}
// The bar above the menu. True: it's in sight, and says what happened too (title), so the caller needs no toast.
function pushAsk(kind,title,convId){
  const st=_paDue(true);if(!st)return false;
  if(convId)_paChats.add(convId);
  _paBar('screen',st,title||PA_TEXT[kind][0],PA_TEXT[kind][1]);
  return !document.querySelector('.modal-ov.open,.op-ov.open,.hs-ov.open'); // under a profile or card that's still open: the toast says it too
}
// The row in a card or screen that's about to open (el id). Empty when there's nothing to ask.
function pushAskRow(id,kind,convId){
  const el=document.getElementById(id);if(!el)return;
  el.innerHTML='';
  const st=_paDue(true);if(!st)return;
  if(convId)_paChats.add(convId);
  el.appendChild(_paEl('row',st,...PA_TEXT[kind]));
}
// After a message, or when two people connect (title), or a group: once a week
function maybeAskPushAfterSend(title){
  if(document.querySelector('.pa-bar'))return;
  const st=_paDue(false);if(!st)return;
  if(document.getElementById('chat-modal')?.classList.contains('open'))_paBar('chat',st,title||_paKnow(activeChatOtherName));
  else _paBar('screen',st,title||'Know when they reply');
}
function _paKnow(name){return name&&name!=='this person'&&name.length<=20?`Know when ${name} replies`:'Know when they reply';}
// A message of mine arrived in a job chat: was it my first one there? Then somebody is waiting for the rest of the conversation.
// (Who asks about a job or contacts a helper has already sent the opening message, so for them this is an ordinary message.)
// One tiny request, and only while push isn't on.
async function pushAskFirstReply(convId){
  if(!me||!paState())return _paRepair();
  if(document.querySelector('#chat-modal.open .pa-bar'))return; // already there
  let first=false;
  try{
    const{data,error}=await sb.from('messages').select('id').eq('conversation_id',convId).in('sender_id',[...new Set([me.id,myProfileId||me.id])]).limit(2);
    first=!error&&(data||[]).length===1;
  }catch(e){}
  if(!me)return;
  if(!first||activeChatConvId!==convId)return maybeAskPushAfterSend();
  const st=_paDue(true);if(st)_paBar('chat',st,_paKnow(activeChatOtherName));
}
// js/chat.js openChat(): the chat of a job I asked about, or a helper I contacted
function paChatOpen(convId,name){
  const st=convId&&_paChats.has(convId)&&me?paState():null;
  if(st)_paBar('chat',st,_paKnow(name));
}
// Leaving a chat or screen: js/message-menu.js mmLeave() (every chat that closes or opens; tabs too)
function paLeave(){document.querySelectorAll('.pa-bar').forEach(e=>e.remove());}
function paReset(){paLeave();document.querySelectorAll('.pa-row').forEach(e=>e.remove());document.getElementById('push-ask')?.remove();_paChats=new Set();} // signed out (js/session.js)
// Notifications were turned on, or refused (js/push-prompts.js updateNotifNudge, and coming back from the phone's settings)
function paRefresh(){
  const all=document.querySelectorAll('.pa-bar,.pa-row');if(!all.length)return;
  const st=paState();
  all.forEach(e=>{if(!st)e.remove();else if(e.dataset.st!==st)e.replaceWith(_paEl(e.dataset.where,st,e.dataset.t,e.dataset.b));});
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')paRefresh();});

// ---------- the bar, and the row ----------
(function(){
  const s=document.createElement('style');
  s.textContent=`
.pa-bar,.pa-row{display:flex;align-items:center;gap:10px;color:var(--text);text-align:left;font-family:'Nunito',sans-serif;background:linear-gradient(rgba(46,125,82,.12),rgba(46,125,82,.12)),var(--surface)}
.pa-bar{flex-shrink:0;padding:6px 4px 6px 16px;border-top:1px solid rgba(46,125,82,.25)}
.pa-bar.pa-screen{position:relative;z-index:199}
.pa-row{padding:10px 10px 10px 14px;border:1.5px solid rgba(46,125,82,.25);border-radius:var(--radius);margin-bottom:14px}
.pa-ic{flex-shrink:0;width:22px;height:22px;color:var(--lime)}
.pa-tx{flex:1;min-width:0;font-size:14px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
.pa-tx b{display:block;font-weight:800}
.pa-tx span{color:var(--muted)}
.pa-go{flex-shrink:0;max-width:128px;min-height:44px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:8px 16px;border:none;border-radius:100px;background:var(--btn-lime);color:#fff;font:800 14px/1.2 'Nunito',sans-serif;text-align:center;text-decoration:none;cursor:pointer}
.pa-x{flex-shrink:0;width:44px;height:44px;border:none;background:none;color:var(--muted);font-size:16px;cursor:pointer}
#push-ask{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;font-family:'Nunito',sans-serif}
#push-ask .pa-c{width:100%;max-width:480px;max-height:90dvh;overflow:auto;box-sizing:border-box;background:var(--surface);color:var(--text);border-radius:28px 28px 0 0;padding:24px 24px max(24px,calc(var(--sab) + 16px))}
#push-ask h2{font-size:20px;font-weight:800;margin:0 0 6px}
#push-ask p{font-size:14.5px;color:var(--muted);line-height:1.45;margin:0 0 12px}
#push-ask ol{margin:0 0 18px 20px;padding:0;font-size:15px;font-weight:700;line-height:1.7}
#push-ask .pa-go{width:100%;max-width:none;min-height:48px;font-size:15px}`;
  document.head.appendChild(s);
})();
function _paEl(where,st,title,body){
  const e=document.createElement('div'),go=PA_BTN[st],url=PA_STORE[st];
  e.className=where==='row'?'pa-row':'pa-bar pa-'+where;
  Object.assign(e.dataset,{st,where,t:title,b:body||''});
  e.innerHTML='<svg class="pa-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>'
    +`<div class="pa-tx">${body?`<b>${esc(title)}</b><span>${esc(st==='blocked'?'Notifications are off':body)}</span>`:`<b>${esc(title)}</b>${st==='blocked'?'<span>Notifications are off</span>':''}`}</div>`
    +(url?`<a class="pa-go" href="${esc(url)}" target="_blank" rel="noopener">${go}</a>`:`<button type="button" class="pa-go">${go}</button>`)
    +(where==='row'?'':'<button type="button" class="pa-x" aria-label="Close">✕</button>');
  if(!url)e.querySelector('.pa-go').addEventListener('click',()=>paGo(st));
  e.querySelector('.pa-x')?.addEventListener('click',()=>{e.remove();if(where==='chat')_paChats.delete(activeChatConvId);});
  return e;
}
function _paBar(where,st,title,body){
  paLeave();
  const e=_paEl(where,st,title,body);
  e.setAttribute('role','status');
  if(where==='chat'){
    const m=document.getElementById('chat-messages'),end=m.scrollHeight-m.scrollTop-m.clientHeight<60;
    m.after(e);if(end)m.scrollTop=m.scrollHeight; // the newest message stays in view
  }else document.querySelector('.bottom-nav').before(e);
}

// ---------- the button ----------
function paGo(st){
  if(st==='home')return paSteps('Add Yoodle to your Home Screen','Then your iPhone can send you notifications from Yoodle.',
    ['Tap <b>Share</b> in your browser','Tap <b>Add to Home Screen</b>, then <b>Add</b>','Open <b>Yoodle</b> from your Home Screen and sign in']);
  if(IS_NATIVE)return npRequest(st==='blocked').then(ok=>{if(ok)toast('✅ Notifications enabled!');paRefresh();}); // the phone's question, or its Settings
  if(st==='blocked')return paSteps('Allow notifications','',paIosDevice()
    ?['Open the iPhone <b>Settings</b> app','Tap <b>Notifications</b>, then <b>Yoodle</b>','Turn on <b>Allow Notifications</b>']:RTW_PUSH.blocked.steps); // js/ready-to-work.js
  if(IS_STAGING)return Promise.resolve(Notification.requestPermission()).then(paRefresh); // no OneSignal on staging (js/push-web.js): only the browser's question
  return requestNotifPermission(); // js/push-prompts.js: straight from the tap, or the browser won't ask
}
function paSteps(title,body,steps){
  document.getElementById('push-ask')?.remove();
  const w=document.createElement('div');w.id='push-ask';
  w.innerHTML=`<div class="pa-c" role="dialog" aria-modal="true" aria-labelledby="pa-t"><h2 id="pa-t">${title}</h2>${body?`<p>${body}</p>`:''}<ol>${steps.map(x=>`<li>${x}</li>`).join('')}</ol><button type="button" class="pa-go">Got it</button></div>`;
  const close=()=>{w.remove();paRefresh();};
  w.addEventListener('click',e=>{if(e.target===w)close();});
  w.querySelector('.pa-go').addEventListener('click',close);
  document.body.appendChild(w);w.querySelector('.pa-go').focus();
}
