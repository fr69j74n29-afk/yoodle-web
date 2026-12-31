// Chat screen: messages, sending, claim / complete / unclaim from chat.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let _chatDraft=null; // the conversation that the text in the message box belongs to (null: a private chat or group), so unsent text never reaches another person
let _chatOpenSeq=0; // goes up when a chat opens or closes, so a slow answer for an earlier one can be dropped
// A notification or link was tapped: the chat screen at once, with the spinner, while js/messages.js, js/new-chats.js or js/groups.js looks the
// chat up. No name, menu or message box until the checks there are done. Call it after nav(), which closes the chat screen.
// Returns a check: is this still what's on screen? (They may have closed it, or opened another chat.) On every other way out: chatLeft().
function chatOpening(){
  if(window.mmLeave)mmLeave(); // js/message-menu.js
  activeChatTaskId=activeChatPosterId=activeChatDoerId=activeChatConvId=null;activeChatOtherName='this person';activeChatSafetyTip=false;
  const modal=document.getElementById('chat-modal');modal.classList.remove('team-chat');modal.classList.add('chat-opening');
  document.getElementById('chat-title').textContent='Opening chat…';
  document.getElementById('chat-av').textContent='';document.getElementById('chat-other').textContent='';
  const acts=document.getElementById('chat-actions');acts.innerHTML='';acts.style.display='none';
  document.getElementById('chat-messages').innerHTML=spin();
  openOv('chat-modal');
  const seq=++_chatOpenSeq;
  return()=>seq===_chatOpenSeq&&!!me;
}
async function openChat(taskId,title,otherName,posterId,otherId,otherRating,convId){
  const opening=document.getElementById('chat-modal').classList.contains('chat-opening'); // from a notification or link: chatOpening() has put the chat screen up
  document.getElementById('chat-modal').classList.remove('chat-opening');
  if(window.ctChatReset)ctChatReset(); // Connect button (js/contacts.js): forget the previous chat
  if(window.ncOnClose)ncOnClose(); // a job, Yoodi or support chat: leave the new chat (js/new-chats.js)
  if(window.mmLeave)mmLeave(); // message menu, reply (js/message-menu.js)
  if(window.cpLeave)cpLeave(); // photo waiting to be sent, full screen (js/chat-photos.js)
  if(window.tjReset)tjReset(); // shared with a team (js/team-jobs.js)
  if(!convId||convId!==_chatDraft)document.getElementById('chat-input').value='';
  _chatDraft=convId||null;
  document.getElementById('chat-modal').classList.remove('team-chat'); // set again below for Yoodle team chats
  if(window.yoodiOwnsChat&&yoodiOwnsChat(posterId,otherId)){ // Yoodi chat (js/yoodi.js)
    if(opening&&YOODI.disabled)chatLeft(); // switched off: she only says so, and there's no chat to show
    return yoodiOpenChat(convId,taskId);
  }
  if(window.supportOwnsChat&&supportOwnsChat(posterId,otherId,title))return supportOpenChat(convId,taskId); // Contact support chat (js/support-chat.js)
  if(window.supportOnClose)supportOnClose(); // any other chat: leave support mode
  activeChatTaskId=taskId;activeChatPosterId=posterId;activeChatDoerId=otherId;activeChatConvId=convId||null;activeChatOtherName=otherName||'this person';activeChatSafetyTip=false;
  document.getElementById('chat-title').textContent=askTitle(title,posterId,otherName);
  const ratingStr=otherRating?` · ★ ${otherRating}`:'';
  // Set avatar initial immediately with default color
  const avEl=document.getElementById('chat-av');
  const initial=((otherName||'?')[0]).toUpperCase();
  avEl.textContent=initial;
  const isTeam=!!(window.teamOwnsChat&&teamOwnsChat(otherId)); // "Yoodle team" avatar (js/support-chat.js)
  document.getElementById('chat-modal').classList.toggle('team-chat',isTeam);
  if(isTeam)avEl.innerHTML=TEAM_ICON;
  const otherEl=document.getElementById('chat-other');
  otherEl.innerHTML=`${esc(otherName)}${idvChip(otherId,true)}${esc(ratingStr)}<span style="font-size:11.5px;opacity:.5;margin-left:4px">›</span>`;
  openOv('chat-modal');
  const seq=++_chatOpenSeq,cur=()=>seq===_chatOpenSeq&&activeChatTaskId===taskId&&activeChatDoerId===otherId; // still this chat? A slow answer must not land in another one
  document.getElementById('chat-messages').innerHTML=spin(); // not the previous chat's messages and buttons
  const actionsEl=document.getElementById('chat-actions');
  actionsEl.innerHTML='';actionsEl.style.display='none';

  // if we don't have a convId yet, look it up
  if(!activeChatConvId&&sb&&me){
    const pid=myProfileId||me.id;
    const isP=posterId===pid;
    const applicantId=isP?otherId:pid;
    const{data:conv}=await sb.from('conversations').select('id').eq('task_id',taskId).eq('applicant_id',applicantId).eq('status','active').maybeSingle();
    if(!cur())return;
    if(conv)activeChatConvId=_chatDraft=conv.id;
  }

  loadChatMessages();

  // mark as read on open; the messages don't wait for it. The unread dot is asked again only once it's done, or it could stay on.
  if(activeChatConvId&&sb&&me){
    sb.rpc('mark_conversation_read',{p_conversation_id:activeChatConvId,p_user_id:myProfileId||me.id}).then(()=>{
      refreshUnreadCount();
      // closed again before this was done: the list behind it still shows the chat as unread
      if(!cur()&&document.getElementById('app-messages')?.classList.contains('active')&&!document.getElementById('chat-modal')?.classList.contains('open'))loadMessages();
    },()=>{});
  }

  // fetch task status for action buttons
  if(!sb||!me)return;
  const pid=myProfileId||me.id;
  const{data:task}=await sb.from('tasks').select('status,poster_id,doer_id,type,from_offer').eq('id',taskId).single();
  if(!task||!cur())return;
  // "Yoodle team" thread: no job buttons; the member can hide it
  if(task.type==='admin_note'){
    if(task.poster_id===pid&&window.cpTeam)cpTeam(); // a message from the Yoodle team: we can send photos before they answer (js/chat-photos.js)
    if(task.doer_id===pid&&task.status==='claimed'){
      actionsEl.innerHTML=`<button onclick="hideTeamThread()" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:transparent;border:1.5px solid var(--border);color:var(--muted);font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">Hide this chat</button>`;
      actionsEl.style.display='flex';
    }
    return;
  }
  // Contact support thread seen by the Yoodle team account itself: no job buttons, no safety card
  if(task.type==='support_chat')return;

  if(task.type==='direct'){ // contact chat (js/contacts.js): safety card, no job buttons, "Offer a job"
    if(activeChatTaskId===taskId){activeChatSafetyTip=true;const cm=document.getElementById('chat-messages');if(cm&&!cm.querySelector('.safety-tip,.safety-mini'))cm.insertAdjacentHTML('afterbegin',safetyTipHtml());}
    if(window.ctOfferButton)ctOfferButton(actionsEl);
    return;
  }
  const isPoster=task.poster_id===pid;
  const isDoer=task.doer_id===pid;
  const isHO=isHelperContact(task);
  // Safety card: every chat except Yoodle team threads (returned above). Add it in place: no second messages fetch.
  if(activeChatTaskId===taskId){activeChatSafetyTip=true;const cm=document.getElementById('chat-messages');if(cm&&!cm.querySelector('.safety-tip,.safety-mini'))cm.insertAdjacentHTML('afterbegin',safetyTipHtml());}
  // Both need to know what's switched on for this member. When a notification starts the app, that answer can come after the chat.
  Promise.resolve(window.NC&&NC.ready).then(()=>{
    if(!cur())return;
    if(window.ctChatTask)ctChatTask({...task,id:taskId},otherId); // Connect button (js/contacts.js)
    if(window.tjChat)tjChat({...task,id:taskId}); // share with a team, or who is coming (js/team-jobs.js)
  });

  const withdrawBtn=`<button onclick="tapConfirm(this,'Tap again to withdraw',()=>chatUnclaim('${taskId}'))" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:transparent;border:1.5px solid rgba(220,80,70,.25);color:#DC5046;font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">Withdraw</button>`;
  const cancelHOLabel=isPoster?'Cancel':'Decline';
  const cancelHOBtn=`<button onclick="tapConfirm(this,'Tap again to ${cancelHOLabel.toLowerCase()}',()=>cancelHelpOffer('${taskId}'))" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:transparent;border:1.5px solid rgba(220,80,70,.25);color:#DC5046;font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">${cancelHOLabel}</button>`;
  if(task.status==='claimed'){
    let btns='';
    if(isPoster){
      btns+=`<button onclick="tapConfirm(this,'Tap again to complete',()=>chatComplete('${taskId}','${task.doer_id}'))" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:linear-gradient(135deg,var(--btn-a),var(--btn-b));border:none;color:#fff;font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">✅ Mark Complete</button>`;
      btns+=isHO?cancelHOBtn:`<button onclick="tapConfirm(this,'Tap again to unclaim',()=>chatUnclaim('${taskId}'))" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:transparent;border:1.5px solid rgba(220,80,70,.25);color:#DC5046;font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">Unclaim</button>`;
    } else if(isDoer){
      btns+=isHO?cancelHOBtn:withdrawBtn;
    }
    if(btns){actionsEl.innerHTML=btns;actionsEl.style.display='flex';}
  } else if((task.status==='open'||task.status==='paused')&&!isPoster){ // paused: applicant can still withdraw
    const{data:app}=await sb.from('applications').select('id,status').eq('task_id',taskId).eq('applicant_id',pid).maybeSingle();
    if(app&&app.status==='pending'&&cur()){
      actionsEl.innerHTML=withdrawBtn.replace(`chatUnclaim('${taskId}')`,`chatWithdraw('${taskId}','${app.id}')`); // not picked yet: nothing to unclaim
      actionsEl.style.display='flex';
    }
  }
}

// One message in a job chat
function chatMsgHtml(m){
  const pid=myProfileId||me.id;
  const isMe=m.sender_id===pid||m.sender_id===me.id;
  const yh=window.yoodiMsgHtml?yoodiMsgHtml(m,isMe):null;if(yh)return yh; // Yoodi chat bubbles (js/yoodi.js)
  const ph=window.cpMsgHtml?cpMsgHtml(m,isMe,'',true):'';if(ph)return ph; // a photo (js/chat-photos.js)
  const sh=window.supportMsgHtml?supportMsgHtml(m,isMe):null;if(sh)return sh; // Contact support bubbles (js/support-chat.js)
  // Links: yoodle.ca only, except in messages from the Yoodle team / support accounts (they may link anywhere: guard_message)
  const lk=(window.TEAM_ID&&m.sender_id===TEAM_ID)||(window.SUPPORT_TEAM_ID&&m.sender_id===SUPPORT_TEAM_ID)?linkify:linkifyYoodle;
  const isSys=!m.body?.includes('\n')&&(m.body?.startsWith('✅')||m.body?.startsWith('↩️')||m.body?.startsWith('🚫')||m.body?.startsWith('🎉')||m.body?.startsWith('Thanks for')); // the app's own lines are one line
  if(isSys&&!isMe)return`<div style="text-align:center;margin:10px 0"><span style="font-size:13.5px;color:var(--muted);font-weight:700;background:var(--surface2);padding:5px 14px;border-radius:100px">${lk(esc(m.body||''))}</span></div>`;
  return`<div data-mid="${esc(m.id)}" data-me="${isMe?1:0}" style="display:flex;justify-content:${isMe?'flex-end':'flex-start'};margin-bottom:10px"><div style="max-width:75%;padding:10px 14px;border-radius:${isMe?'18px 18px 4px 18px':'18px 18px 18px 4px'};background:${isMe?'var(--btn-a)':'var(--surface2)'};color:${isMe?'#fff':'var(--text)'};font-size:14px;font-weight:600;line-height:1.4">${window.mmQuote?mmQuote(m,isMe):''}<div style="white-space:pre-wrap;overflow-wrap:anywhere">${window.ctOfferBubble?ctOfferBubble(m,isMe):lk(esc(m.body||''))}</div><div style="font-size:11.5px;opacity:.6;margin-top:4px;text-align:right">${timeAgo(m.created_at)}</div></div></div>`;
}

// The messages couldn't be loaded. A reload in the background leaves what's on screen, unless that's still the spinner: it may have
// overtaken the first load, whose answer is then dropped. Also used by js/new-chats.js.
function chatLoadFailed(el,quiet,key){
  if(window.ceFailed)ceFailed(el);
  if(quiet&&!el.querySelector('.loading'))return;
  el.innerHTML=emptyState('😕','Could not load this chat','Check your connection and try again<br><button type="button" class="st-link" style="padding:12px;font-size:15px" onclick="loadChatMessages()">Try again</button>')+csHtml(key);
}

let _chatLoadSeq=0; // the newest load wins: a slower, older one must not draw over it
async function loadChatMessages(quiet){
  const nc=window.ncLoadHook&&ncLoadHook(quiet);if(nc)return nc; // new chats read chat_messages (js/new-chats.js)
  const el=document.getElementById('chat-messages');if(!quiet)el.innerHTML=spin();
  if(!sb||!me||!activeChatConvId)return;
  const pid=myProfileId||me.id;
  const conv=activeChatConvId,task=activeChatTaskId,load=++_chatLoadSeq;

  const now=()=>activeChatConvId===conv&&load===_chatLoadSeq;
  // Kept on this device (js/chat-store.js): shown while the server is asked. Not in Yoodi's and support's chats
  let drawn=false,answered=false;
  const kept=window.ksGet&&ksKey()==='job:'+conv?ksGet('job:'+conv):null;
  const show=s=>{if(s&&!drawn&&!answered&&now()&&(!quiet||el.querySelector('.loading')))try{ksDraw(el,s);drawn=true;}catch(e){console.warn('kept chat',e);}};
  if(kept)kept.then(show); // a second load right after opening (quiet) too, while there's only the spinner
  let{data,error}=await ceLoad('job:'+conv,'id,body,sender_id,created_at,reply_to'); // the newest 20 (js/chat-earlier.js)
  if(error&&kept)show(await kept); // no signal: that answer comes faster than the kept messages
  answered=true;
  if(!now())return; // another chat was opened, or a newer load is on its way
  if(error){if(drawn||el.querySelector('.ks-kept'))ksOffline(el);else chatLoadFailed(el,quiet,'job:'+conv);return;}
  data=window.ksJoin?await ksJoin(kept,data||[]):data||[];if(!now())return;
  data=csMerge('job:'+conv,data); // js/chat-send.js
  if(!data?.length){if(kept)ksSave('job:'+conv,[]);el.innerHTML=safetyTipHtml()+(csHtml('job:'+conv)||emptyState('💬','Start the conversation','Send a message below'));return;}

  if(window.mmLoad){await mmLoad(data);if(activeChatConvId!==conv||load!==_chatLoadSeq)return;} // quoted messages (js/message-menu.js)
  if(window.cpLoad){await cpLoad(data);if(activeChatConvId!==conv||load!==_chatLoadSeq)return;} // photos (js/chat-photos.js)
  const keep=ceKeep(el),end=!keep&&(!quiet&&!drawn||_csAtEnd(el)||quiet&&[pid,me.id].includes(data[data.length-1].sender_id)); // reading older messages: don't jump
  el.innerHTML=safetyTipHtml()+ceBtn()+data.map(chatMsgHtml).join('')+csHtml('job:'+conv);
  if(kept)ksSave('job:'+conv,data);
  if(window.cpAfter)cpAfter(data);
  if(window.rxDecorate)rxDecorate(el); // 👍 👎 reactions (js/reactions.js)
  if(window.ctChatMsgs)ctChatMsgs(data); // Connect button needs both people to have written (js/contacts.js)
  if(!(window.YOODI&&YOODI.active)&&!(window.SUPPORT&&SUPPORT.active))ceBoth(data,pid).then(both=>{ // a long chat: who wrote before what's shown (js/chat-earlier.js)
    if(both===data||activeChatConvId!==conv||load!==_chatLoadSeq)return;
    if(window.cpAfter)cpAfter(both);
    if(window.ctChatMsgs)ctChatMsgs(both);
  });
  if(end)el.scrollTop=el.scrollHeight;
  if(window.yoodiAfterRender)yoodiAfterRender(data); // Yoodi chat: intro + "thinking" (js/yoodi.js)
  if(window.supportAfterRender)supportAfterRender(data); // Contact support: intro (js/support-chat.js)
  if(keep)keep(); // after "Show earlier messages"

  // lock input if task is completed
  const{data:taskStatus}=await sb.from('tasks').select('status').eq('id',task).single();
  if(activeChatConvId!==conv)return;
  const inputBar=document.getElementById('chat-input-bar');
  if(taskStatus?.status==='completed'){
    inputBar.style.display='none';
    if(window.mmReplyClear)mmReplyClear();
  } else {
    inputBar.style.display='flex';
  }
}

// ---------- message box: wraps, grows with the text (limit in index.html, #chat-input), then scrolls ----------
function chatFit(){
  const inp=document.getElementById('chat-input'),el=document.getElementById('chat-messages');
  const atEnd=el.scrollHeight-el.scrollTop-el.clientHeight<40;
  inp.style.height='';
  if(inp.value&&inp.scrollHeight)inp.style.height=inp.scrollHeight+3+'px'; // + the border
  if(atEnd)el.scrollTop=el.scrollHeight; // the newest message stays in view
}
// Phones: Enter goes to the next line, the arrow sends (Roman, 25 Dec 2026). Computers: Enter sends, Shift+Enter goes to the next line.
// isComposing / 229: Enter that only confirms a Japanese or Chinese word.
function chatKey(e){
  if(e.key!=='Enter'||e.shiftKey||e.isComposing||e.keyCode===229||!matchMedia('(hover:hover) and (pointer:fine)').matches)return;
  e.preventDefault();sendMessage();
}
// The chat files set the text themselves (sent, put back after an error, suggestions): fit then too
(function(){
  const inp=document.getElementById('chat-input'),v=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');
  Object.defineProperty(inp,'value',{configurable:true,get(){return v.get.call(this);},set(x){v.set.call(this,x);chatFit();}});
  window.addEventListener('resize',chatFit);
})();

function sendMessage(){
  if(window.cpSendHook&&cpSendHook())return; // a photo is waiting (js/chat-photos.js)
  if(window.yoodiSendHook&&yoodiSendHook())return; // Yoodi chat sends through yoodi_ask (js/yoodi.js)
  if(window.supportSendHook&&supportSendHook())return; // Contact support sends through support_send (js/support-chat.js)
  if(window.ncSendHook&&ncSendHook())return; // new chats send through chat_send (js/new-chats.js)
  const inp=document.getElementById('chat-input');
  const content=inp.value.trim();
  if(!content||!activeChatTaskId||!activeChatConvId||!sb)return;
  const pid=myProfileId||me.id;
  const isPoster=activeChatPosterId===pid;
  const receiverId=isPoster?activeChatDoerId:activeChatPosterId;
  if(!receiverId)return toast('❌ Could not determine recipient');
  const convId=activeChatConvId,taskId=activeChatTaskId,from=me.id; // now: another chat may be open by the time it's sent
  const reply=window.mmTake?mmTake():null; // js/message-menu.js
  inp.value='';
  csSend('job:'+convId,content,r=>sb.from('messages').insert({id:r.id,conversation_id:convId,task_id:taskId,sender_id:from,receiver_id:receiverId,body:content,...(reply?{reply_to:reply.id}:{})}),reply); // on screen at once (js/chat-send.js)
}
// After someone sends a message: ask them to turn on push (or, on iPhone Safari,
// add to Home Screen) so they see the reply. At most once per 7 days per device.
function _pushReady(){
  if(isIos()&&!isInStandaloneMode())return false;
  return window.Notification?.permission==='granted';
}
function maybeAskPushAfterSend(title){ // title: set by js/contacts.js and js/connect.js when two people connect
  const iosBrowser=isIos()&&!isInStandaloneMode(); // always false in the app (it counts as installed)
  try{
    if(IS_NATIVE){if(npPermission()!=='default')return;}  // app: ask only if never asked (allowed, or Profile explains the fix)
    else{
      if(_pushReady())return;
      if(!iosBrowser&&!window.Notification)return;            // browser can't do push at all
      if(window.Notification?.permission==='denied')return;   // can't re-ask; Profile explains the fix
    }
    if(document.getElementById('push-ask'))return;
    const k='yoodle_push_ask',last=+(localStorage.getItem(k)||0);
    if(Date.now()-last<7*864e5)return;
    localStorage.setItem(k,String(Date.now()));
  }catch(e){return;}
  const body=iosBrowser
    ?'On iPhone, replies can only reach you when Yoodle is on your Home Screen. Tap <strong style="color:var(--text)">Share</strong>, then <strong style="color:var(--text)">Add to Home Screen</strong>, and open Yoodle from there.'
    :`Turn on notifications so you don't miss ${title?'it':'their reply'}, even when Yoodle is closed.`;
  const btns=iosBrowser
    ?`<button id="pa-ok" style="flex:1;padding:12px;border:none;border-radius:var(--radius-sm);background:var(--btn-a);color:#fff;font-family:'Nunito',sans-serif;font-size:15px;font-weight:800;cursor:pointer">Got it</button>`
    :`<button id="pa-no" style="flex:1;padding:12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);background:transparent;color:var(--muted);font-family:'Nunito',sans-serif;font-size:15px;font-weight:800;cursor:pointer">Not now</button><button id="pa-ok" style="flex:1;padding:12px;border:none;border-radius:var(--radius-sm);background:var(--btn-a);color:#fff;font-family:'Nunito',sans-serif;font-size:15px;font-weight:800;cursor:pointer">Turn on</button>`;
  const w=document.createElement('div');
  w.id='push-ask';
  w.style.cssText='position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center;padding:16px 16px calc(16px + var(--sab,0px))';
  w.innerHTML=`<div style="width:100%;max-width:420px;background:var(--surface);color:var(--text);border-radius:var(--radius);padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.25);font-family:'Nunito',sans-serif"><div style="font-size:28px;line-height:1;margin-bottom:8px">🔔</div><div style="font-size:18px;font-weight:800;margin-bottom:6px">${title||'Get notified when they reply'}</div><div style="font-size:14.5px;color:var(--muted);line-height:1.45;margin-bottom:16px">${body}</div><div style="display:flex;gap:10px">${btns}</div></div>`;
  const close=()=>w.remove();
  w.addEventListener('click',e=>{if(e.target===w)close();});
  setTimeout(()=>{
    document.body.appendChild(w);
    w.querySelector('#pa-no')?.addEventListener('click',close);
    w.querySelector('#pa-ok').addEventListener('click',()=>{close();if(!iosBrowser)requestNotifPermission();});
  },700);
}

async function claimFromChat(taskId){
  if(!sb||!me)return;
  const pid=myProfileId||me.id;
  const{error}=await sb.from('tasks').update({status:'claimed',doer_id:pid}).eq('id',taskId);
  if(error)return toast('❌ '+error.message);
  toast('🎉 Job claimed!');tabDirty('myjobs');
  // refresh action buttons
  const{data:task}=await sb.from('tasks').select('status,poster_id,doer_id').eq('id',taskId).single();
  const actionsEl=document.getElementById('chat-actions');
  if(task?.status==='claimed'){
    actionsEl.innerHTML=`<button onclick="tapConfirm(this,'Tap again to unclaim',()=>chatUnclaim('${taskId}'))" style="flex:1;padding:10px;border-radius:var(--radius-sm);background:transparent;border:1.5px solid rgba(220,80,70,.25);color:#DC5046;font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer">Unclaim</button>`;
    actionsEl.style.display='flex';
  }
  loadMessages();loadJobs();
}

// Posts a last system message (when there's someone to send it to), THEN archives the thread.
// Order matters: the message must land before the conversation is archived.
async function closeConversation(convId,taskId,fromId,toId,body){
  if(!convId)return;
  if(body&&toId)await sendSystemMessage(convId,taskId,fromId,toId,body);
  await sb.from('conversations').update({status:'archived'}).eq('id',convId);
}

// My display name, fetched once per signed-in profile: saveName() keeps it current
let _myNameCache=null;
async function getMyName(){
  if(!sb||!me)return null;
  const pid=myProfileId||me.id;
  if(_myNameCache&&_myNameCache.pid===pid)return _myNameCache.name;
  const{data}=await sb.from('profiles').select('name').eq('id',pid).maybeSingle();
  const name=data?.name||null;
  if(name)_myNameCache={pid,name};
  return name;
}
async function sendSystemMessage(convId,taskId,senderId,receiverId,body){
  if(!convId)return;
  await sb.from('messages').insert({conversation_id:convId,task_id:taskId,sender_id:senderId,receiver_id:receiverId,body});
}

// Member hides a "Yoodle team" chat: closes the thread; a later team message opens a new one
async function hideTeamThread(){
  if(!sb||!me||!activeChatConvId)return;
  const{error}=await sb.rpc('hide_team_thread',{p_conversation:activeChatConvId});
  if(error)return toast('❌ '+error.message);
  if(window.ksDrop)ksDrop('job:'+activeChatConvId); // js/chat-store.js
  closeOv('chat-modal');
  activeChatConvId=null;
  if(window.mmLeave)mmLeave();
  toast('Chat hidden');
  loadMessages();refreshUnreadCount();
}

// The chat of this job with this person, always looked up. The open chat (activeChatConvId) can be another job's, or another
// applicant's: then that chat got the message and was archived (28 Dec 2026).
async function jobChatId(taskId,applicantId){
  if(!applicantId)return null;
  const{data,error}=await sb.from('conversations').select('id').eq('task_id',taskId).eq('applicant_id',applicantId).eq('status','active').maybeSingle();
  // No answer: the open chat, but only if it's this job with this person
  if(error&&activeChatTaskId===taskId&&(applicantId===(myProfileId||me.id)||applicantId===activeChatDoerId))return activeChatConvId;
  return data?.id||null;
}
// This job is done with: close its chat if that's the one open. Another job's chat stays.
function jobChatDone(taskId){
  if(activeChatTaskId!==taskId)return;
  if(window.mmLeave)mmLeave();
  if(window.ksDrop&&activeChatConvId)ksDrop('job:'+activeChatConvId); // js/chat-store.js
  closeOv('chat-modal');
  activeChatConvId=null;
}

async function cancelHelpOffer(taskId){
  if(!sb||!me)return;
  const pid=myProfileId||me.id;
  const{data:taskData}=await sb.from('tasks').select('poster_id,doer_id,title,type').eq('id',taskId).single();
  if(!taskData)return toast('❌ Could not load task');
  const name=(await getMyName())||'Someone';
  const{error}=await sb.from('tasks').update({status:'cancelled'}).eq('id',taskId);
  if(error)return toast('❌ '+error.message);
  // archive conversation
  const convId=await jobChatId(taskId,taskData.poster_id===pid?taskData.doer_id:pid);
  if(convId){
    const isPoster=taskData.poster_id===pid;
    const receiverId=isPoster?taskData.doer_id:taskData.poster_id;
    const sysMsg=isPoster?`❌ ${name} cancelled this request.`:`🚫 ${name} declined this request.`;
    await closeConversation(convId,taskId,pid,receiverId,sysMsg);
  }
  jobChatDone(taskId);
  const isPosterFinal=taskData.poster_id===pid;
  toast(isPosterFinal?'❌ Request cancelled':'🚫 Request declined');
  loadMessages();loadJobs();loadMyJobs();
}

// Withdraw in a job chat before I was picked (28 Dec 2026): same as Withdraw on the job card, then the chat closes.
async function chatWithdraw(taskId,appId){
  if(await withdrawApplication(appId))jobChatDone(taskId);
}

async function chatUnclaim(taskId){
  if(!sb||!me)return;
  const pid=myProfileId||me.id;
  const{data:taskData}=await sb.from('tasks').select('poster_id,doer_id,title,status').eq('id',taskId).single();
  if(!taskData)return toast('❌ Could not load job');
  if(taskData.status!=='claimed'||![taskData.poster_id,taskData.doer_id].includes(pid)){ // an old screen: a completed, cancelled or already open job, or someone else's by now
    if(taskData.poster_id!==pid&&taskData.doer_id!==pid&&!['completed','cancelled'].includes(taskData.status)){ // still marked as picked, though it isn't my job: clear it
      await sb.from('applications').update({status:'withdrawn'}).eq('task_id',taskId).eq('applicant_id',pid).eq('status','assigned');
      const{data:now}=await sb.from('tasks').select('status,doer_id').eq('id',taskId).maybeSingle();
      if(now?.status==='claimed'&&now.doer_id===pid)return chatUnclaim(taskId); // picked just now
    }
    jobChatDone(taskId);toast('This job is no longer active');
    loadMessages();loadJobs();loadMyJobs();return;
  }
  const name=(await getMyName())||me.email?.split('@')[0]||'Someone';
  const{error}=await sb.from('tasks').update({status:'open',doer_id:null}).eq('id',taskId).eq('status','claimed');
  if(error)return toast('❌ '+error.message);
  const isPoster=taskData.poster_id===pid;
  if(isPoster){
    if(taskData.doer_id){
      await sb.from('applications').update({status:'withdrawn'}).eq('task_id',taskId).eq('applicant_id',taskData.doer_id);
    }
  } else {
    await sb.from('applications').update({status:'withdrawn'}).eq('task_id',taskId).eq('applicant_id',pid);
  }
  // send message then archive the conversation
  const convId=await jobChatId(taskId,isPoster?taskData.doer_id:pid);
  if(convId){
    const receiverId=isPoster?taskData.doer_id:taskData.poster_id;
    await closeConversation(convId,taskId,pid,receiverId,`↩️ ${name} unclaimed this job. It's back to open.`);
  }
  jobChatDone(taskId);
  toast('↩️ Job unclaimed and returned to open');
  loadMessages();loadJobs();loadMyJobs();
}

async function chatComplete(taskId,doerId){
  if(!sb||!me)return;
  document.querySelectorAll('button').forEach(b=>{if(b.textContent.includes('Complete'))b.disabled=true;});
  const pid=myProfileId||me.id;
  const{data:taskData}=await sb.from('tasks').select('poster_id,doer_id,status').eq('id',taskId).single();
  if(!taskData){toast('❌ Could not load job');return;}
  if(taskData.status==='completed'){
    jobChatDone(taskId);
    toast('✅ Already completed!');loadMyJobs();loadJobs();return;
  }
  const{error}=await sb.from('tasks').update({status:'completed'}).eq('id',taskId);
  if(error){
    document.querySelectorAll('button').forEach(b=>{if(b.textContent.includes('Complete'))b.disabled=false;});
    return toast('❌ '+error.message);
  }
  const convId=await jobChatId(taskId,taskData.doer_id);
  if(convId){
    await closeConversation(convId,taskId,taskData.poster_id,taskData.doer_id,`✅ Job marked complete by the poster. This conversation is now closed.`);
  }
  jobChatDone(taskId);
  toast('✅ Job marked complete!');
  loadMessages();loadJobs();loadMyJobs();
  activeJob={id:taskId,poster_id:taskData.poster_id,doer_id:doerId};
  openRatingModal(taskId,doerId,'How did the helper do?');
}
