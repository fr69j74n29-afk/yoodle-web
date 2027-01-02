// New chats (Yoodle Connect, Milestone 1, step 3 of 9; 23 Dec 2026): chats between two contacts, without a job.
// Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md. Tables: chats, chat_members, chat_messages.
//
// How it fits in:
//  * One inbox (Roman): the new chats are listed in Messages together with today's job chats, newest first, and share
//    the same unread dot. No tabs. js/messages.js and js/realtime.js add the rows from ncRows().
//  * They open in the EXISTING chat screen (#chat-modal), like Yoodi and Contact support. activeChatConvId stays null
//    (it always means a job chat); ncActive() says whether the chat on screen is a new chat.
//  * Switch: feature_flags 'new_chats' (admin.html → KILL SWITCHES). While it's off, only test accounts have them.
//    Asked once per sign-in (my_switches(), js/session.js); when off, nothing else is called and Messages is exactly as before.
//  * The database does the checks (chat_send: contacts only, blocks, suspensions, banned words, outside links).
//  * Live updates: a private Realtime channel per chat ('chat:<id>') that carries ids only; the message is then read
//    through the normal access rules. A chat's first message is picked up by the 60 s check or its push.
//  * Push only, never email (Roman). A push opens ?chat_id=<id>.
//  * Groups (kind 'group') use the same list and chat screen; what only they have is in js/groups.js. Teams are groups too: js/teams.js.
// Classic script, same global scope as the other js/ files (js/README.md). Others call it through guarded hooks
// (if(window.ncX)…): if this file fails to load, the app works as before.

var NC={on:false,off:false,again:false,ready:null,owner:null,rows:[],chat:null,live:{}};
var NC_MAX=4000;        // characters, same limit as chat_send()
var NC_LIVE_MAX=20;     // newest chats that get a live channel

function _ncPid(){return me?(myProfileId||me.id):null;}

// ---------- on / off ----------
// js/session.js showApp(), once per sign-in
function ncInit(){
  if(!sb||!me)return;
  const pid=_ncPid();
  if(NC.owner&&NC.owner!==pid)ncReset(); // none yet: a chat may be open already, from the list kept on this device
  const first=NC.owner!==pid,retry=NC.again;
  NC.owner=pid;NC.again=false;
  NC.ready=mySwitches().then(({data,error})=>{
    if(NC.owner!==pid)return; // signed out or switched account meanwhile
    if(error){NC.again=!NC.on;return;} // no signal: neither on nor off. The list stays, and the next check asks again (ncRows)
    NC.on=data?.new_chats===true;NC.off=!NC.on;
    if(window.ctBadge)ctBadge(); // address-book icon (js/contacts.js)
    if(!NC.on){if(NC.rows.length){NC.rows=[];refreshUnreadCount();}return;} // switched off: away with the ones kept on this device
    if(retry&&window.cpInit)cpInit(); // photos were asked about without signal too (js/chat-photos.js)
    if(window.ctRefresh)ctRefresh();
    if(window.tmInit)tmInit(data); // teams, if switched on for this member (js/teams.js)
    tabDirty('messages');refreshUnreadCount(); // the list may have loaded before the answer came
    if(document.getElementById('app-messages')?.classList.contains('active'))loadMessages();
  },()=>{NC.again=!NC.on;});
  if(first&&window.ksTidy)ksTidy(); // chats kept on this device, also with the new chats off (js/chat-store.js)
}
// Signed out (js/session.js closeAllMemberOverlays): forget everything of this account
function ncReset(){
  ncOnClose();
  Object.keys(NC.live).forEach(_ncStopLive);
  NC.on=false;NC.off=false;NC.again=false;NC.ready=null;NC.owner=null;NC.rows=[];
  if(window.ctReset)ctReset(); // js/contacts.js
  if(window.grReset)grReset(); // js/groups.js
  if(window.tmReset)tmReset(); // js/teams.js
}

// ---------- list and unread dot ----------
// My new chats, newest first; [] while switched off. If the call fails, the last list is kept.
async function ncRows(){
  if(NC.again)ncInit();
  if(NC.off||!sb||!me){NC.miss=false;return[];} // not known yet (just started, no signal): asked all the same, the database gives none while they're off
  const pid=_ncPid();
  if(window.grLoad)grLoad(); // invitations to groups (js/groups.js), drawn on their own
  if(window._tmOn&&_tmOn())tmStale(); // live or not (js/teams.js)
  const{data,error}=await ibChats();
  if(pid!==_ncPid()||NC.off)return[];
  NC.miss=!!error; // js/realtime.js: these rows may be old
  if(error){console.warn('new chats',error.message);return NC.rows;}
  NC.rows=_ncMine(data);
  _ncSyncLive();
  if(NC.chat&&_ncOnScreen(NC.chat.chat_id)){ // the open chat has something newer than what's shown (a live message was missed)
    const c=NC.rows.find(r=>r.chat_id===NC.chat.chat_id);
    if(c&&c.last_at!==NC.chat.last_at)ncLoad(true,c.last_at).then(ok=>{if(ok&&c.has_unread)_ncRead(c.chat_id);});
  }
  if(window.grActive&&grActive()&&_ncOnScreen(NC.chat.chat_id)&&!NC.rows.some(r=>r.chat_id===NC.chat.chat_id))ncLoad(true); // removed from the group on screen? group_info says
  if(window._ctView&&_ctView()&&CT.loaded)ctRender(); // my groups in Contacts (js/contacts.js)
  return NC.rows;
}
function _ncMine(rows){return (rows||[]).filter(c=>c.kind==='direct'||(c.kind==='group'&&window.grActive));}
function ncSig(rows){return (rows||[]).map(c=>'|nc'+c.chat_id+':'+(c.last_at||'')+':'+(c.has_unread?1:0)).join('');}

// One row, same look as a job chat. data-chat (not data-conv): its swipe action is Delete (ncSwipe), not the job actions.
function ncRowHtml(c){
  const un=c.has_unread===true,name=c.name||'Someone',g=c.kind==='group';
  const preview=c.last_body?(g&&c.last_kind==='system'?'':c.last_sender_id===_ncPid()?'You: ':g&&c.last_sender_name?c.last_sender_name+': ':'')+(window.shPreview?shPreview(c.last_body):c.last_body):'Say hello';
  return `<div class="conv-row" style="${un?'background:rgba(236,72,153,.08);border-color:rgba(236,72,153,.3)':''}" data-chat="${esc(c.chat_id)}" onclick="ncOpen('${escJs(c.chat_id)}')">
      ${g?grIcon('28px',_grIsTeam(c.chat_id)):avatarCircle(name,null,'28px','12px')}
      <div class="conv-body">
        <div class="conv-top">
          <span class="conv-name">${esc(name)}${g?'':idvChip(c.other_id,true)}${un?'<span style="display:inline-block;margin-left:6px;padding:2px 7px;border-radius:100px;background:var(--pink);color:#fff;font-size:10.5px;font-weight:800;letter-spacing:.5px;vertical-align:middle;flex-shrink:0">NEW</span>':''}</span>
          <span class="conv-time" style="${un?'color:var(--pink);font-weight:800':''}">${c.last_at?timeAgo(c.last_at):''}</span>
        </div>
        <div class="conv-title">${g?(_grIsTeam(c.chat_id)?'Team, ':'Group, ')+(c.members===1?'1 person':c.members+' people')+(_grIsTeam(c.chat_id)?tmLive((_tmRow(c.chat_id)||{missing:undefined}).missing):''):'Contact'}</div>
        <div class="conv-preview" style="${un?'color:var(--text);font-weight:800':'color:#666'}">${esc(preview.slice(0,60))}</div>
      </div>
    </div>`;
}
// js/messages.js: puts the new chats among the job chats by time. jobs = [{at,html}] in the order the database gave.
function ncMerge(jobs,rows){
  if(!rows.length)return jobs.map(j=>j.html).join('');
  const t=x=>x.at?new Date(x.at).getTime():0;
  return jobs.concat(rows.map(c=>({at:c.last_at,html:ncRowHtml(c)}))).sort((a,b)=>t(b)-t(a)).map(x=>x.html).join('');
}

// ---------- chat screen ----------
// Is a new chat the one in the chat screen? (Yoodi, support and job chats each set their own state)
function ncActive(){return !!NC.chat&&!activeChatConvId&&!(window.YOODI&&YOODI.active)&&!(window.SUPPORT&&SUPPORT.active);}
function ncChatId(){return ncActive()?NC.chat.chat_id:null;}
// …and really in front of the member (tapping a tab closes the screen without closeChat())
function _ncOnScreen(id){return ncChatId()===id&&document.visibilityState==='visible'&&!!document.getElementById('chat-modal')?.classList.contains('open');}

(function(){ // "Delete chat" in the chat's ⋮ menu, shown for new chats only
  const s=document.createElement('style');
  s.textContent='#chat-modal:not(.nc-chat) #nc-del{display:none}';
  document.head.appendChild(s);
})();
function _ncMenu(){
  const menu=document.getElementById('chat-menu');if(!menu||!NC.chat)return;
  let d=document.getElementById('nc-del');
  if(!d){d=document.createElement('button');d.id='nc-del';d.textContent='Delete chat';d.onclick=e=>{e.stopPropagation();tapConfirm(d,'Tap again to delete',()=>{closeAllCardMenus();ncDelete(ncChatId());});};menu.insertBefore(d,menu.firstChild);}
  tapConfirmReset(d);
}

// fallback: the row to use if the chat isn't listed (opened from Contacts, js/contacts.js)
async function ncOpen(id,fallback,from){ // from: js/chat-source.js
  const row=NC.rows.find(c=>c.chat_id===id)||fallback;
  if(!row||!sb||!me)return;
  _chatOpenSeq++; // js/chat.js: a slow answer for an earlier chat can be dropped
  if(window.ctChatReset)ctChatReset();
  if(window.yoodiOnClose)yoodiOnClose();
  if(window.supportOnClose)supportOnClose();
  const name=row.name||'Someone',g=row.kind==='group';
  NC.chat={...row};
  if(window.pnClose)pnClose();
  if(window.grClose)grClose();
  if(window.mmLeave)mmLeave(); // message menu, reply (js/message-menu.js)
  if(window.cpLeave)cpLeave(); // js/chat-photos.js
  if(window.tjReset)tjReset(); // js/team-jobs.js
  activeChatTaskId=null;activeChatPosterId=null;activeChatConvId=null;
  activeChatDoerId=g?null:row.other_id;activeChatOtherName=name;activeChatSafetyTip=!g; // no safety card in groups and teams: everyone chose to be there; Report is in the ⋮ menu (Roman, 26 Dec 2026). doer = the other person: header, report and block use it (a group has none: js/groups.js)
  const modal=document.getElementById('chat-modal');modal.classList.remove('team-chat','chat-opening');modal.classList.add('nc-chat');modal.classList.toggle('gr-chat',g);
  document.getElementById('chat-title').textContent=name;
  document.getElementById('chat-av').textContent=name[0].toUpperCase();
  if(g){document.getElementById('chat-av').innerHTML=_grIsTeam(row.chat_id)?GR_ICON:GR_LOCK;document.getElementById('chat-other').textContent=_grIsTeam(id)?'Team':'Group';grMenu();}
  else document.getElementById('chat-other').innerHTML=`Contact${idvChip(row.other_id,true)}<span style="font-size:11.5px;opacity:.5;margin-left:4px">›</span>`;
  const acts=document.getElementById('chat-actions');acts.innerHTML='';acts.style.display='none';
  document.getElementById('chat-input-bar').style.display='flex';
  const inp=document.getElementById('chat-input');inp.value='';_chatDraft=null;inp.maxLength=NC_MAX;
  _ncMenu();
  openOv('chat-modal');
  csLog(id,from);
  _ncSyncLive(); // also a chat that isn't in the list (deleted, or quiet for 21 days)
  _ncRead(id);
  await ncLoad();
}
// Leaving the chat: js/messages.js closeChat(), any other chat opening, sign-out
function ncOnClose(){
  if(!NC.chat)return;
  if(window.mmLeave)mmLeave(); // js/message-menu.js
  NC.chat=null;
  if(window.pnClose)pnClose();
  if(window.grClose)grClose();
  document.getElementById('chat-modal')?.classList.remove('nc-chat','gr-chat');
  document.getElementById('chat-input')?.removeAttribute('maxlength');
}
function _ncRead(id){return sb.rpc('chat_mark_read',{p_chat:id}).then(()=>refreshUnreadCount(),()=>{});}

// True once the messages are on screen. at: the chat's newest time, remembered only when they are (else the next check tries again).
let _ncLoadSeq=0;
async function ncLoad(quiet,at){
  const id=ncChatId();if(!id)return false;
  const seq=++_ncLoadSeq;
  const el=document.getElementById('chat-messages');
  if(!quiet)el.innerHTML=spin();
  const g=NC.chat.kind==='group';
  // Kept on this device (js/chat-store.js): shown while the server is asked
  let drawn=false,answered=false;
  const kept=window.ksGet&&ksKey()?ksGet('chat:'+id):null,now=()=>ncChatId()===id&&seq===_ncLoadSeq;
  const show=s=>{if(s&&!drawn&&!answered&&now()&&(!quiet||el.querySelector('.loading')))try{ksDraw(el,s);drawn=true;}catch(e){console.warn('kept chat',e);}};
  if(kept)kept.then(show); // a second load right after opening (quiet) too, while there's only the spinner
  const[{data,error},plans,info,jobs]=await Promise.all([
    ceLoad('chat:'+id,'id,kind,body,sender_id,created_at,reply_to'), // the newest 20 (js/chat-earlier.js)
    window.pnLoad&&!g?pnLoad(id):null, // Handshake plans (js/plans.js)
    g?grInfo(id):null, // who is in the group (js/groups.js)
    g&&window.gjLoad?gjLoad(id):null]); // jobs shared with it (js/group-jobs.js)
  if(error&&kept)show(await kept); // no signal: that answer comes faster than the kept messages
  answered=true;
  if(!now())return false; // another chat was opened, or a newer load is on its way
  if(error){if(drawn||el.querySelector('.ks-kept'))ksOffline(el);else chatLoadFailed(el,quiet,'chat:'+id);return false;} // js/chat.js
  const all=window.ksJoin?await ksJoin(kept,data||[]):data||[];if(!now())return false;
  if(at)NC.chat.last_at=at;
  const pid=_ncPid();
  const msgs=csMerge('chat:'+id,all),wait=()=>csHtml('chat:'+id); // js/chat-send.js: just arrived, and mine on their way
  if(window.mmLoad){await mmLoad(msgs);if(ncChatId()!==id||seq!==_ncLoadSeq)return false;} // quoted messages (js/message-menu.js)
  if(window.cpLoad){await cpLoad(msgs);if(ncChatId()!==id||seq!==_ncLoadSeq)return false;} // photos (js/chat-photos.js)
  if(g){
    if(!await grSet(id,info,msgs)||seq!==_ncLoadSeq)return false;
    if(window.gjSet)gjSet(jobs);
    const keep=ceKeep(el),end=!keep&&(!quiet&&!drawn||_csAtEnd(el)||quiet&&msgs[msgs.length-1]?.sender_id===pid); // reading older messages: don't jump
    const rest=window.gjRest?gjRest(msgs):''; // open jobs whose message isn't shown: with the earlier messages, if there are any
    el.innerHTML=safetyTipHtml()+ceBtn()+(CE.more?rest:'')+(msgs.length?msgs.map((m,i)=>ncMsgHtml(m,m.sender_id===pid,grFrom(m,msgs[i-1],m.sender_id===pid))).join('')+(CE.more?'':rest):wait()?'':grEmpty())+wait();
    if(keep)keep();else if(end)el.scrollTop=el.scrollHeight;
    if(window.cpAfter)cpAfter(msgs);
    if(window.rxDecorate)rxDecorate(el); // 👍 👎 and the message menu (js/reactions.js)
    if(window.shAfter)shAfter();
    if(window.ksSave)ksSave('chat:'+id,msgs);
    return true;
  }
  if(window.pnSet)pnSet(plans);
  const plan=window.pnRest?pnRest(msgs):'',rest=(CE.more?'':plan)+wait(),keep=ceKeep(el),end=!keep&&(!quiet&&!drawn||_csAtEnd(el)||quiet&&msgs[msgs.length-1]?.sender_id===pid);
  el.innerHTML=safetyTipHtml()+ceBtn()+(CE.more?plan:'')+(msgs.length||rest?msgs.map(m=>ncMsgHtml(m,m.sender_id===pid)).join('')+rest:emptyState('💬','Start the conversation','Send a message below'));
  if(keep)keep();else if(end)el.scrollTop=el.scrollHeight;
  if(window.cpAfter)cpAfter(msgs);
  if(window.rxDecorate)rxDecorate(el);
  if(window.shAfter)shAfter();
  if(window.ksSave)ksSave('chat:'+id,msgs);
  return true;
}
function ncMsgHtml(m,isMe,from){ // from: who wrote it, in a group
  if(m.kind!=='text'&&from!==undefined){const h=window.gjMsgHtml?gjMsgHtml(m,isMe):'';if(h)return h;} // a group
  else if(m.kind!=='text'&&window.pnMsgHtml){const h=pnMsgHtml(m,isMe);if(h)return h;}
  if(m.kind==='system')return `<div style="text-align:center;margin:8px 24px;font-size:12px;line-height:1.4;color:var(--text2);font-weight:600;overflow-wrap:anywhere">${esc(m.body||'')}</div>`; // small, so it doesn't interrupt the conversation
  const ph=window.cpMsgHtml?cpMsgHtml(m,isMe,from,true):'';if(ph)return ph;
  const sh=window.shSplit?shSplit(m.body):null;if(sh)return shHtml(sh,isMe,from,m.created_at)+(sh.text?_ncBubble({...m,body:sh.text},isMe):''); // a job or helper someone sent (js/share-card.js)
  return _ncBubble(m,isMe,from);
}
function _ncBubble(m,isMe,from){
  return `<div data-mid="${esc(m.id)}" data-me="${isMe?1:0}" style="display:flex;justify-content:${isMe?'flex-end':'flex-start'};margin-bottom:10px"><div style="max-width:75%;padding:10px 14px;border-radius:${isMe?'18px 18px 4px 18px':'18px 18px 18px 4px'};background:${isMe?'var(--btn-a)':'var(--surface2)'};color:${isMe?'#fff':'var(--text)'};font-size:14px;font-weight:600;line-height:1.4">${from||''}${window.mmQuote?mmQuote(m,isMe):''}<div style="white-space:pre-wrap;overflow-wrap:anywhere">${linkifyYoodle(esc(m.body||''))}</div><div style="font-size:11.5px;opacity:.6;margin-top:4px;text-align:right">${timeAgo(m.created_at)}</div></div></div>`;
}

// js/chat.js: true when the new chats handled it
function ncLoadHook(quiet){return ncActive()?ncLoad(quiet):false;} // a promise: true once it's on screen
function ncSendHook(){if(!ncActive())return false;ncSend();return true;}
function ncSend(){
  const id=ncChatId(),inp=document.getElementById('chat-input');
  const text=(inp.value||'').trim();
  if(!id||!text)return;
  const reply=window.mmTake?mmTake():null; // js/message-menu.js
  inp.value='';
  csSend('chat:'+id,text,()=>reply?sb.rpc('chat_reply',{p_chat:id,p_body:text,p_reply:reply.id}):sb.rpc('chat_send',{p_chat:id,p_body:text}),reply); // on screen at once (js/chat-send.js)
}

// Delete: removes the chat and its messages for me only (chat_clear). A newer message brings it back, without the old ones.
async function ncDelete(id){
  if(!id||!sb||!me)return;
  const{error}=await sb.rpc('chat_clear',{p_chat:id});
  if(error)return toast('❌ '+error.message);
  if(window.ksDrop)ksDrop('chat:'+id);
  if(ncChatId()===id){ncOnClose();closeOv('chat-modal');}
  NC.rows=NC.rows.filter(c=>c.chat_id!==id);
  toast('Chat deleted');
  loadMessages();refreshUnreadCount();
}
// js/swipe-actions.js: the buttons behind a new chat's row
function ncSwipe(id){
  if(window.grLeaveAsk&&NC.rows.some(c=>c.chat_id===id&&c.kind==='group'))return[{label:'Leave',cls:'sw-bad',run:()=>grLeaveAsk(id)}];
  return[{label:'Delete',cls:'sw-bad',run:()=>ncDelete(id)}];
}

// ---------- links: a push opens ?chat_id=<id> ----------
async function ncOpenFromLink(id){
  if(!sb||!me||!/^[0-9a-f-]{36}$/i.test(id||''))return;
  if(!NC.ready){window._pendingChatId=id;return;} // still starting (push tapped while the app was closed): js/session.js opens it
  nav('messages');
  const cur=chatOpening(); // js/chat.js: the chat screen with a spinner
  await NC.ready;
  if(!cur())return; // closed, or another chat was opened meanwhile
  if(NC.off){chatLeft();return toast('This chat isn\'t available');} // not known yet (no signal): the kept list may have it
  await ncRows();
  if(!cur())return;
  if(NC.rows.some(c=>c.chat_id===id))return ncOpen(id,null,'link');
  // Not listed: the other person is under review (Yoodle Shield popup, as for job chats), blocked, or the chat has gone quiet
  const[{data:held,error:heldErr},{data:mem}]=await Promise.all([sb.rpc('my_suspended_contacts'),sb.from('chat_members').select('profile_id').eq('chat_id',id)]);
  if(!cur())return;
  chatLeft();
  if(heldErr)return toast('Check your connection and try again'); // can't tell if they're suspended
  const ids=(held||[]).map(r=>typeof r==='string'?r:r?.my_suspended_contacts);
  if((mem||[]).some(m=>ids.includes(m.profile_id))&&window.openShieldPanel)return openShieldPanel(true);
  const other=(mem||[]).find(m=>m.profile_id!==(myProfileId||me.id));
  if(other&&window.pnOpenChat)return pnOpenChat(other.profile_id); // quiet for weeks or deleted, but still a contact: a plan's notification must lead somewhere
  toast('This chat isn\'t available');
}

// ---------- live updates ----------
function _ncStopLive(id){const ch=NC.live[id];delete NC.live[id];if(ch&&sb)sb.removeChannel(ch);}
// One private channel for each of the newest chats. The library signs them in and rejoins them after a lost connection.
function _ncSyncLive(){
  const want=!NC.on?[]:NC.rows.slice(0,NC_LIVE_MAX).map(c=>c.chat_id);
  if(NC.on&&NC.chat&&!want.includes(NC.chat.chat_id))want.push(NC.chat.chat_id);
  Object.keys(NC.live).forEach(id=>{if(!want.includes(id))_ncStopLive(id);});
  want.forEach(id=>{
    if(NC.live[id])return;
    const ch=NC.live[id]=sb.channel('chat:'+id,{config:{private:true}}).on('broadcast',{event:'new_message'},m=>_ncOnLive(id,m?.payload?.message_id))
      .on('broadcast',{event:'reaction'},m=>{if(ncChatId()===id&&window.rxIn)rxIn(m?.payload?.message_id);}); // 👍 👎 (js/reactions.js)
    ch.subscribe(st=>{if(st==='SUBSCRIBED'&&ncChatId()===id&&window.rxAgain)rxAgain();if(st==='CLOSED'&&NC.live[id]===ch)delete NC.live[id];}); // closed by the server: joined again at the next check
  });
}
async function _ncOnLive(id,mid){
  if(!NC.on||!mid)return;
  const{data:m}=await sb.from('chat_messages').select('id,kind,body,sender_id,created_at,reply_to').eq('id',mid).maybeSingle();
  if(!m||!NC.on)return; // not readable for me (held back)
  const mine=m.sender_id===_ncPid();
  if(!mine&&!(m.kind==='system'&&m.sender_id))playNotificationSound(); // "Mike joined" is silent
  if(_ncOnScreen(id)){
    const g=NC.chat.kind==='group';
    if(!mine&&m.kind==='text'&&!(g&&!GR.names[m.sender_id]))csIn('chat:'+id,m,prev=>ncMsgHtml(m,false,g?grFrom(m,prev,false):undefined)); // shown now; the load adds the rest
    ncLoad(true);if(!mine)_ncRead(id);return;}
  tabDirty('messages');
  refreshUnreadCount();
  if(document.getElementById('app-messages')?.classList.contains('active'))loadMessages();
}
// js/realtime.js _catchUpMessages(): back in the app or online again
function ncCatchUp(){const id=ncChatId();if(!id||!_ncOnScreen(id))return;ncLoad(true);_ncRead(id);}
