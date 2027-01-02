// Group chats (Yoodle Connect, Milestone 4; 24 Dec 2026): up to 10 contacts in one chat.
// Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md.
//
// How it fits in:
//  * Same inbox and same chat screen as the other new chats (js/new-chats.js); this file adds what only groups have.
//    Contacts gets a "Create group" button and a list of my groups, Messages shows invitations above the list, and the people sheet (settings) opens from "4 people" in the chat,
//    or from Contacts without the chat (grManage).
//  * The database makes every decision (group_create, group_add, group_respond, group_remove, chat_leave, group_info,
//    my_group_invites): everyone accepts before they join and sees messages only from then on; only the organizer adds and
//    removes people; if they leave, the one who has been in longest takes over. Anyone in the group can change its name
//    (group_rename, 25 Dec 2026): the chat shows it as a small line, without a push or an unread mark.
//  * A "no" is silent: the organizer keeps seeing "Invited". Never show anything here that tells the two apart.
//  * Phone notifications open ?group_id=<id> (not chat_id: app versions without groups would open the wrong chat). No emails, nothing in the bell.
//  * In a group activeChatDoerId is null (there's no single other person), so header, Report and Block go through this file.
//  * Sharing a job with a group: js/group-jobs.js. Teams (public groups): js/teams.js. Not here yet: plans inside a group.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.grX)…). Prefix gr.

var GR={invites:[],info:null,set:null,names:{},wrote:[],busy:false,seq:0};
var GR_MAX=10;
// Two icons (Roman, 26 Dec 2026): people = a team, also on the leader's pin; people and a lock = a private group
var GR_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-3.900 2.900-6 6.500-6s6.500 2.100 6.500 6"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2.200.8 3.500 2.700 3.500 5.500"/></svg>';
var GR_LOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8.500" cy="7.500" r="3.500"/><path d="M2 19.500c0-3.600 2.900-6 6.500-6 1 0 1.900.2 2.700.5M14.500 4.300a3.300 3.300 0 0 1 1.200 5"/><rect x="13.500" y="16" width="8.500" height="6" rx="1.600" fill="currentColor"/><path d="M15.500 16v-1.500a2.250 2.250 0 0 1 4.500 0V16"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
.gr-ic{flex:none;border-radius:50%;background:var(--btn-a);color:#fff;display:flex;align-items:center;justify-content:center}
.gr-ic svg{width:56%;height:56%}
.ct-who>.gr-ic{flex:none}
#chat-modal.gr-chat #chat-av svg{width:60%;height:60%}
.gr-inv{margin:0 0 12px;padding:14px;background:var(--surface);border:1.5px solid var(--purple);border-radius:16px;color:var(--text);font-family:'Nunito',sans-serif}
.gr-inv .ct-who{cursor:default;margin-bottom:12px}
.gr-inv .ct-nm{white-space:normal;overflow-wrap:anywhere}
.gr-two{display:flex;gap:10px}
.gr-two .ct-pill{flex:1}
.gr-name{width:100%;box-sizing:border-box;height:48px;margin:5px 0 16px;padding:0 14px;border-radius:12px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:700 16px 'Nunito',sans-serif}
.gr-from{font-size:13px;font-weight:800;color:var(--lime);margin:0 0 2px;overflow-wrap:anywhere}
#chat-modal.gr-chat #chat-menu .destructive,#chat-modal.gr-chat #chat-menu .menu-divider,#chat-modal.gr-chat #nc-del,#chat-modal:not(.gr-chat) .gr-menu{display:none}`;
  document.head.appendChild(s);
})();

function _grOn(){return !!(window.NC&&NC.on&&sb&&me);}
function grActive(){return !!(window.ncActive&&ncActive()&&NC.chat.kind==='group');}
// The group the people sheet is about: opened from Contacts (GR.set, no chat behind it), or the chat on screen
function _grCur(){return GR.set||(grActive()?ncChatId():null);}
function grIcon(size,team){return `<span class="gr-ic" style="width:${size};height:${size}">${team?GR_ICON:GR_LOCK}</span>`;}
function _grIsTeam(id){return !!(window.tmIs&&tmIs(id))||!!(window.IB&&window.TM&&!TM.loaded&&IB.teams.includes(id));} // not loaded: as kept on this device (js/inbox.js)
function _grCount(n){return n===1?'1 person':n+' people';}
function _grList(a){a=a.map(x=>esc(x));return a.length<2?a[0]||'':a.length<4?a.slice(0,-1).join(', ')+' and '+a[a.length-1]:a.slice(0,2).join(', ')+' and '+(a.length-2)+' others';}

// ---------- invitations, above the Messages list ----------
// js/new-chats.js ncRows(), with every check of the list
// Gives back its own answer even when a newer load draws the list: null if it failed.
async function grLoad(){
  if(!_grOn())return null;
  const seq=++GR.seq,who=_ncPid();
  const{data,error}=await ibInvites();
  if(who!==_ncPid()||!_grOn())return null;
  if(error){console.warn('group invitations',error.message);return null;} // the last list stays
  const rows=Array.isArray(data)?data:[];
  if(seq===GR.seq){GR.invites=rows;grInvites();}
  return rows;
}
function grAsks(){return _grOn()&&GR.invites.length>0;} // js/realtime.js: also lights the dot on the Messages tab
function _grInvite(id){return GR.invites.find(x=>x.chat_id===id);}
function _grInvHtml(v){
  const q=escJs(v.chat_id),who=v.people||[];
  return `<div class="gr-inv"><div class="ct-who">${grIcon('40px',v.work)}<span><span class="ct-nm">${esc(v.name)}</span><span class="ct-sub">${esc(v.by)} invites you to this ${v.work?'team':'group'}. ${who.length>1?_grList(who)+' are in it.':''}${v.work?' When you join, neighbours see your name in it, but not where you live.':''}</span></span></div>
    <div class="gr-two"><button type="button" class="ct-pill line" onclick="grAnswer('${q}',false,this)">No thanks</button><button type="button" class="ct-pill" onclick="grAnswer('${q}',true,this)">Join</button></div></div>`;
}
function grInvites(){
  const list=document.getElementById('conversations-list');if(!list)return;
  let el=document.getElementById('gr-invites');
  if(!el){el=document.createElement('div');el.id='gr-invites';list.before(el);}
  const h=GR.invites.map(_grInvHtml).join('');
  if(el._h!==h){el._h=h;el.innerHTML=h;}
  _setMessageBadge(_msgUnread); // js/realtime.js: redraw the tab's dot
}
async function grAnswer(id,yes,btn){
  if(GR.busy)return;
  const v=_grInvite(id);
  GR.busy=true;if(btn)btn.disabled=true;
  let r;try{r=await sb.rpc(v&&v.work?'team_respond':'group_respond',{p_chat:id,p_accept:yes});}catch(e){r={error:e};}
  GR.busy=false;if(btn)btn.disabled=false;
  if(r.error)return toast('❌ '+(r.error.message||'Check your connection and try again'));
  closeOv('ct-sheet');
  GR.seq++;GR.invites=GR.invites.filter(x=>x.chat_id!==id);grInvites();
  if(r.data?.result!=='joined')return toast(r.data?.result==='gone'?'This invitation is no longer available':'Invitation removed');
  tabDirty('messages');
  await Promise.all([ncRows(),v&&v.work&&window.tmLoad?tmLoad():null]);
  ncOpen(id,{chat_id:id,kind:'group',name:v?v.name:'Group'});
  maybeAskPushAfterSend(`Get notified when the ${v&&v.work?'team':'group'} writes`);
}
// A phone notification (?group_id=): the group, or the invitation to it
async function grOpenFromLink(id){
  if(!sb||!me||!/^[0-9a-f-]{36}$/i.test(id||''))return;
  if(!NC.ready){window._pendingGroupId=id;return;} // still starting: js/session.js opens it
  nav('messages');
  const cur=chatOpening(); // js/chat.js: the chat screen with a spinner
  await NC.ready;
  if(!cur())return; // closed, or another chat was opened meanwhile
  if(NC.off){chatLeft();return toast('This chat isn\'t available');}
  const[,inv]=await Promise.all([ncRows(),grLoad()]);
  if(!cur())return;
  if(NC.rows.some(c=>c.chat_id===id))return ncOpen(id,null,'link');
  chatLeft();
  const v=(inv||GR.invites).find(x=>x.chat_id===id);
  if(!v&&!inv)return toast('Check your connection and try again');
  if(v)return cnSheet(`Invitation to a ${v.work?'team':'group'}`,`<div class="modal-title">Invitation to a ${v.work?'team':'group'}</div>${_grInvHtml(v)}<div class="ct-foot">You see messages from the moment you join. ${esc(v.by)} isn't told if you say no.</div>`);
  toast('This chat isn\'t available');
}

// ---------- make a group, add people ----------
function grNewBtn(){return `<button type="button" class="ct-act" onclick="grNew()">${GR_LOCK}Create group</button>`;}
// Contacts: a tap on a group or team opens its settings, the round button its chat (Roman, 31 Dec 2026)
function grSetRow(id,name,sub,team){const q=escJs(id);return `<div class="ct-row"><button type="button" class="ct-who" onclick="grManage('${q}')">${grIcon('40px',team)}<span><span class="ct-nm">${esc(name)}</span><span class="ct-sub">${sub}</span></span></button><button type="button" class="ct-msg" aria-label="Open chat: ${esc(name)}" onclick="grChat('${q}')">${CT_CHAT}</button></div>`;}
// Contacts: my groups, above the people
function grContacts(){
  const g=window.NC&&NC.on?NC.rows.filter(c=>c.kind==='group'&&!(window.tmIs&&tmIs(c.chat_id))).sort((a,b)=>String(a.name).localeCompare(String(b.name))):[];
  return g.length?`<div class="ct-sec"><h2 class="ct-h">${window._tmOn&&_tmOn()?'Your groups, private':'Your groups'}</h2>`+g.map(c=>grSetRow(c.chat_id,c.name,_grCount(c.members))).join('')+'</div>':'';
}
function grNew(){ // js/people-picker.js: who, then the name
  const rows=CT.rows.filter(r=>r.state==='contact');
  if(!rows.length)return toast('Add a contact first');
  ppStart('group',rows,GR_MAX-1);
}
async function _grCall(fn,args,btn){
  if(GR.busy)return null;
  if(!_grOn()){toast('Check your connection and try again');return null;} // opened from the list kept on this device, without signal
  GR.busy=true;if(btn)btn.disabled=true;
  let r;try{r=await sb.rpc(fn,args);}catch(e){r={error:e};}
  GR.busy=false;if(btn)btn.disabled=false;
  if(r.error){toast('❌ '+(r.error.message||'Check your connection and try again'));return null;}
  return{data:r.data};
}
async function grCreate(){
  const inp=document.getElementById('pp-name'),name=inp.value.trim(),people=ppChosen();
  if(!name){inp.focus();return toast('Give the group a name');}
  const r=await _grCall('group_create',{p_name:name,p_people:people},document.getElementById('pp-go'));
  if(!r)return;
  ppClose();toast('Group created. Invitations sent');
  tabDirty('messages');
  await ncRows();
  ncOpen(r.data,{chat_id:r.data,kind:'group',name});
}
function grAdd(){
  const i=GR.info;if(!_grCur()||!i||!i.i_run_it)return;
  const inIt=new Set(i.people.map(p=>p.id)),rows=CT.rows.filter(r=>r.state==='contact'&&!inIt.has(r.other_id)),room=GR_MAX-i.people.length;
  if(room<1)return toast(`A ${i.team?'team':'group'} can have up to 10 people`);
  ppStart('add',rows,room,i.chat_id);
}
async function grAddGo(){
  const chat=PP.chat;
  const r=await _grCall('group_add',{p_chat:chat,p_people:ppChosen()},document.getElementById('pp-go'));
  if(!r)return;
  ppClose();
  toast('Invitations sent');
  if(_grCur()!==chat)return closeOv('ct-sheet');
  await _grAgain();if(_grCur()===chat&&_grPeopleOpen())grPeople();
}

// ---------- the chat ----------
// js/new-chats.js ncLoad(): who is in the group on screen, read together with its messages. null: I'm no longer in it. undefined: couldn't ask.
async function grInfo(id){
  let r;try{r=await sb.rpc('group_info',{p_chat:id});}catch(e){r={error:e};}
  if(r.error){console.warn('group',r.error.message);return undefined;}
  return r.data||null;
}
// The names of everyone who wrote, also of people who have left. True when the chat can be drawn.
async function grSet(id,info,msgs){
  if(info===null){grGone();return false;}
  if(info){GR.info=info;info.people.forEach(p=>{GR.names[p.id]=p.name;});}
  GR.wrote=[...new Set(msgs.filter(m=>m.kind!=='system'&&m.sender_id).map(m=>m.sender_id))];
  if(info&&info.team&&_tmRow(id)&&_grIsTeam(id)&&!_tmRow(id).missing!==!info.team.missing)tmLoad(); // went live, or not anymore: the lists say so too
  if(info){grHeader();if(_grPeopleOpen())grPeople();}
  const quoted=window.MM?msgs.map(m=>MM.msgs[m.reply_to]?.sender_id).filter(Boolean):[]; // also who wrote the message that a reply answers (js/message-menu.js)
  const miss=[...new Set([...GR.wrote,...quoted])].filter(x=>!GR.names[x]);
  if(miss.length){
    const{data}=await sb.from('profiles').select('id,name').in('id',miss);
    if(ncChatId()!==id)return false; // another chat was opened meanwhile: these names aren't its
    (data||[]).forEach(p=>{GR.names[p.id]=p.name;});
  }
  return true;
}
function grHeader(){
  const i=GR.info,o=document.getElementById('chat-other');if(!i||!o)return;
  document.getElementById('chat-title').textContent=i.name;
  const n=i.people.filter(p=>p.state==='in').length;
  const t=i.team&&_grIsTeam(i.chat_id);
  o.innerHTML=`${t?'Team, ':''}${_grCount(n)}${t?tmLive(i.team.missing):''}<span style="font-size:11.5px;opacity:.5;margin-left:4px">›</span>`;
}
function grFrom(m,prev,isMe){return isMe||m.kind!=='text'||(prev&&prev.kind==='text'&&prev.sender_id===m.sender_id)?'':`<div class="gr-from">${esc(GR.names[m.sender_id]||'Someone')}</div>`;}
function grEmpty(){return GR.info&&GR.info.people.filter(p=>p.state==='in').length<2?emptyState('👥','Waiting for people to join','They see messages from the moment they join'):emptyState('💬','Start the conversation',`Everyone in the ${GR.info&&GR.info.team?'team':'group'} sees your message`);}
function grGone(){
  if(!grActive())return;
  const id=ncChatId(),team=!!(window.tmIs&&tmIs(id));
  closeOv('ct-sheet');grDrop(id);
  toast(team?'This team is no longer available':'You\'re no longer in this group');
}
// I'm out of this group, or it's gone: away from the screen and the lists
function grDrop(id){
  if(window.ksDrop)ksDrop('chat:'+id); // js/chat-store.js
  if(GR.set===id){GR.set=null;GR.info=null;}
  if(ncChatId()===id){ncOnClose();closeOv('chat-modal');}
  NC.rows=NC.rows.filter(c=>c.chat_id!==id);
  tabDirty('messages');loadMessages();refreshUnreadCount();
  if(window.tmIs&&tmIs(id)){TM.rows=TM.rows.filter(t=>t.chat_id!==id);tmLoad();}
  if(window._ctView&&_ctView()&&CT.loaded)ctRender();
}
function grClose(){if(window.gjClose)gjClose();GR.set=null;GR.info=null;GR.names={};GR.wrote=[];}
// "Leave group" in the chat's ⋮ menu
function grMenu(){
  const menu=document.getElementById('chat-menu');if(!menu||menu.querySelector('.gr-menu'))return;
  const b=(t,fn)=>{const x=document.createElement('button');x.className='gr-menu';x.textContent=t;x.onclick=e=>{e.stopPropagation();closeAllCardMenus();fn();};return x;};
  menu.prepend(b('People',()=>grPeople()),b(window.tmIs&&tmIs(ncChatId())?'Leave team':'Leave group',()=>grLeaveAsk(ncChatId())));
}

// ---------- people ----------
function grHead(){if(grActive())grPeople();} // tap on "4 people" or the picture (index.html)
function _grPeopleOpen(){return !!document.getElementById('gr-people')&&!!document.getElementById('ct-sheet')?.classList.contains('open');}
// From Contacts: the settings without opening the chat, so nothing is marked as read
async function grManage(id){
  if(!_grOn())return;
  if(NC.chat)ncOnClose(); // a chat left behind by tapping a tab: the sheet is about this group now
  const row=NC.rows.find(c=>c.chat_id===id),t=window._tmRow&&_tmRow(id),name=(t||row||{}).name||'Group';
  GR.set=id;GR.info=null;
  cnSheet(name,`<div id="gr-wait" data-id="${esc(id)}">${spin()}</div>`);
  const info=await grInfo(id),w=document.getElementById('gr-wait');
  if(GR.set!==id||!w||w.dataset.id!==id||!document.getElementById('ct-sheet').classList.contains('open'))return; // closed, or something else opened meanwhile
  if(info===undefined){closeOv('ct-sheet');return toast('Check your connection and try again');}
  if(_grSetInfo(id,info))grPeople();
}
function _grSetInfo(id,info){
  if(info===null){const team=_grIsTeam(id);closeOv('ct-sheet');grDrop(id);toast(team?'This team is no longer available':'You\'re no longer in this group');return false;}
  GR.info=info;
  if(info.team&&_tmRow(id)&&_grIsTeam(id)&&!_tmRow(id).missing!==!info.team.missing)tmLoad(); // went live, or not anymore
  return true;
}
// Read the group again after a change: with its chat, or alone when opened from Contacts
async function _grAgain(){
  const id=GR.set;if(!id)return ncLoad(true);
  const info=await grInfo(id);
  if(GR.set===id&&info!==undefined&&_grSetInfo(id,info))ncRows(); // the number of people in the lists
}
function grChat(id){
  const row=NC.rows.find(c=>c.chat_id===id),t=window._tmRow&&_tmRow(id);
  closeOv('ct-sheet');
  ncOpen(id,{chat_id:id,kind:'group',name:(t||row||{}).name||'Group'});
}
// Who is in the group, asked again if the last try failed
async function _grReady(){
  if(grActive()&&!GR.info)await ncLoad(!document.querySelector('#chat-messages .spinner')); // still loading: a failure must be shown
  if(grActive()&&!GR.info)toast('Check your connection and try again');
  return grActive()&&GR.info;
}
async function grPeople(){
  const i=GR.info||await _grReady();if(!_grCur()||!i)return;
  const pid=_ncPid(),n=i.people.filter(p=>p.state==='in').length,team=!!(i.team&&window.tmBox); // js/teams.js; also while teams are switched off for me, so I can say if I want to be shown
  cnSheet(i.name,`<div class="ct-top" id="gr-people">${grIcon('52px',team)}<div style="min-width:0"><b>${esc(i.name)}</b>${!team||i.i_run_it?'<button type="button" class="pf-edit" onclick="grName()">Change name ›</button>':''}<span class="ct-sub">${team?'Team, ':''}${_grCount(n)}${team?tmLive(i.team.missing):''}</span></div></div>${i.i_run_it&&i.people.length<GR_MAX?'<button type="button" class="btn-primary" style="margin:0 0 14px" onclick="grAdd()">Add people</button>':''}${team?tmBox(i):''}`
    +i.people.map(p=>{const mine=p.id===pid,q=escJs(p.id),sub=[p.organizer?(team?'Leader':'Organizer'):p.state==='invited'?'Invited':'',team&&p.state==='in'?tmOnMap(i,p.id):''].filter(Boolean).join('. ');
      return `<div class="ct-row"><${mine?'div':'button type="button"'} class="ct-who"${mine?' style="cursor:default"':` onclick="openOtherProfile('${q}')"`}>${avatarCircle(p.name,null,'40px','16px',true,p.state==='in'?undefined:'#8A948C')}<span><span class="ct-nm">${esc(p.name)}${mine?' (you)':''}</span>${sub?`<span class="ct-sub">${sub}</span>`:''}</span></${mine?'div':'button'}>${i.i_run_it&&!mine?`<button type="button" class="ct-pill line" aria-label="Remove ${esc(p.name)}" onclick="tapConfirm(this,'Tap again',()=>grRemove('${q}'))">Remove</button>`:''}</div>`;}).join('')
    +`<button type="button" class="ct-quiet bad" onclick="grLeaveAsk('${escJs(i.chat_id)}')">${team?'Leave team':'Leave group'}</button>`);
}
// Anyone in the group; in a team only the leader
function grName(){
  const i=GR.info;if(!_grCur()||!i)return;
  const w=i.team?'team':'group',W=i.team?'Team':'Group';
  cnSheet(`Change ${w} name`,`<div class="modal-title">Change ${w} name</div><form onsubmit="event.preventDefault();grNameGo('${escJs(i.chat_id)}')">
    <label class="ct-h" for="gr-name">${W} name</label><input class="gr-name" id="gr-name" maxlength="40" autocomplete="off" value="${esc(i.name)}">
    <p class="ct-foot" style="margin:0 0 12px">${i.team?'Neighbours see this name too.':'Everyone in the group sees the new name and who changed it.'}</p>
    <button class="btn-primary" id="gr-go">Save</button></form><button type="button" class="ct-quiet" onclick="grPeople()">Back</button>`);
}
async function grNameGo(chat){
  const inp=document.getElementById('gr-name'),name=inp.value.trim();
  if(!name){inp.focus();return toast(`Give the ${GR.info&&GR.info.team?'team':'group'} a name`);}
  const r=await _grCall('group_rename',{p_chat:chat,p_name:name},document.getElementById('gr-go'));
  if(!r)return;
  closeOv('ct-sheet');
  tabDirty('messages');
  if(ncChatId()===chat)ncLoad(true); // the new name and the line in the chat
  ncRows();
  if(window.tmIs&&tmIs(chat))tmLoad();
}
async function grRemove(id){
  const chat=_grCur();
  if(!await _grCall('group_remove',{p_chat:chat,p_person:id}))return;
  if(_grCur()!==chat)return;
  if(GR.info)GR.info.people=GR.info.people.filter(p=>p.id!==id);
  if(_grPeopleOpen())grPeople();
  if(!GR.set)return ncLoad(true); // redraws the sheet too (grSet)
  await _grAgain();if(_grCur()===chat&&_grPeopleOpen())grPeople();
}
// Also from the row in Messages (swipe), when the group isn't open
function grLeaveAsk(id,info){
  const t=window._tmRow&&TM.on?_tmRow(id):null;
  if(!info&&t&&(GR.info&&GR.info.chat_id===id?GR.info.i_run_it:t.i_lead))return tmLeaveAsk(id); // a team's leader: hand over or delete
  const i=info||(GR.info&&GR.info.chat_id===id?GR.info:null),row=NC.rows.find(c=>c.chat_id===id),name=i?i.name:row?row.name:'this group';
  const next=i&&i.i_run_it?i.people.find(p=>p.state==='in'&&p.id!==_ncPid()):null;
  cnSheet('Leave '+name,`<div class="modal-title" style="margin-bottom:8px;overflow-wrap:anywhere">Leave ${esc(name)}?</div><p class="ct-p">You won't see its messages anymore. The ${t?'team':'group'} sees that you left.${next?` ${esc(next.name)} becomes the organizer.`:''}</p>
    <button type="button" class="btn-primary pn-red" id="gr-leave" onclick="grLeave('${escJs(id)}')">Leave ${t?'team':'group'}</button><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Stay</button>`);
}
async function grLeave(id){
  if(!await _grCall('chat_leave',{p_chat:id},document.getElementById('gr-leave')))return;
  closeOv('ct-sheet');
  toast(window.tmIs&&tmIs(id)?'You left the team':'You left the group');
  grDrop(id);
}
// Report in a group (⋮ menu, safety card): first who it's about. js/report-block.js does the rest.
async function grReport(){
  const i=GR.info||await _grReady(),pid=_ncPid();if(!i)return;
  const all=[...new Set(i.people.filter(p=>p.state==='in').map(p=>p.id).concat(GR.wrote))].filter(x=>x!==pid&&GR.names[x]); // also people who wrote and left
  if(!all.length)return toast('Nobody else is here yet');
  cnSheet('Report',`<div class="modal-title">Who do you want to report?</div>`+all.map(x=>`<div class="ct-row"><button type="button" class="ct-who" onclick="grReportGo('${escJs(x)}')">${avatarCircle(GR.names[x],null,'40px','16px')}<span><span class="ct-nm">${esc(GR.names[x])}</span></span></button></div>`).join('')
    +`<button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Cancel</button>`);
}
function grReportGo(id){
  const chat=ncChatId();closeOv('ct-sheet');
  openReport(id,GR.names[id]||'this person',null,null);
  if(_report)_report.chatId=chat;
}
function grReset(){GR.seq++;GR.invites=[];GR.set=null;GR.info=null;GR.names={};GR.wrote=[];GR.busy=false;const e=document.getElementById('gr-invites');if(e){e._h='';e.innerHTML='';}} // signed out
