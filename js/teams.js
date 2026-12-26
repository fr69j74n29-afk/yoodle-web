// Teams (Yoodle Connect, Milestone 5; 25 Dec 2026): a team is a group that neighbours can find. Group = private, team = public (Roman).
// Plan: private yoodle-docs repo and the Yoodle project notes. Database: teams, team_members, team_requests.
//
// How it fits in:
//  * Same chat, invitations, people sheet and 10-person limit as a group (js/groups.js); this file adds what only teams have.
//  * Switch: feature_flags 'teams'. While it's off only test accounts and admins have them. Asked once per sign-in, after the new chats
//    are known to be on (tmInit); when off, nothing else here runs.
//  * Managed from two places: the "My Teams" button on Profile (own screen, #app-teams) and Contacts (js/contacts.js).
//  * Only the leader needs a verified ID, and only for the team to be public. "missing" (from the database) says what keeps it private:
//    'id', 'helper' (the leader's helper listing is off), 'leader' (hasn't agreed to be shown), 'people' (nobody else has). null: public.
//  * Joining from a team invitation is also agreeing to be shown (team_respond). Someone who joined from an older app is in the chat,
//    but isn't shown until they tap "Show me in the team".
//  * A leader who leaves first hands the team over or deletes it. Deleting takes the chat too and can't be undone.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.tmX)…). Prefix tm.

var TM={on:false,owner:null,rows:[],loaded:false,at:0,seq:0};

(function(){
  const s=document.createElement('style');
  s.textContent=`
.ct-acts.three .ct-act{flex-direction:column;gap:4px;min-height:64px}
.tm-n{display:inline-block;min-width:22px;box-sizing:border-box;margin-left:4px;padding:2px 7px;border-radius:100px;background:var(--lime);color:#fff;font-size:12px;font-weight:800;text-align:center;vertical-align:1px}
#tm-prof{display:contents}
.ct-who>.tm-go{flex:none;color:var(--muted);font-size:18px;font-weight:800}
.tm-box{margin:0 0 14px;padding:12px 14px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);font-size:14.5px;font-weight:700;line-height:1.45}
.tm-box.ok{border-color:var(--btn-a)}
.tm-box .ct-pill{display:block;width:100%;margin-top:10px}
.tm-work{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 14px;font-size:15px;font-weight:700}`;
  document.head.appendChild(s);
})();

// ---------- on / off, my teams ----------
// js/new-chats.js ncInit(), once the new chats are on
async function tmInit(){
  const who=TM.owner=_ncPid();
  const r=await sb.rpc('teams_enabled').then(x=>x,()=>({}));
  if(TM.owner!==who||_ncPid()!==who)return; // signed out or switched account meanwhile
  TM.on=!r.error&&r.data===true;
  if(!TM.on)return;
  if(window.ctBadge)ctBadge(); // the row in Messages says "Contacts, groups, teams"
  await tmLoad();
}
function _tmOn(){return TM.on&&!!sb&&!!me;}
function _tmView(){return !!document.getElementById('app-teams')?.classList.contains('active');}
// Is this chat a team, as far as this phone knows? (js/new-chats.js, js/groups.js)
function tmIs(id){return TM.on&&TM.rows.some(t=>t.chat_id===id);}
function _tmRow(id){return TM.rows.find(t=>t.chat_id===id);}
async function tmLoad(){
  if(!_tmOn())return;
  const seq=++TM.seq,who=TM.owner,was=TM.rows.map(t=>t.chat_id).sort().join();
  let r;try{r=await sb.rpc('my_teams');}catch(e){r={error:e};}
  if(seq!==TM.seq||who!==_ncPid()||!_tmOn())return;
  if(r.error){console.warn('teams',r.error.message);if(_tmView()&&!TM.loaded)_tmPut(emptyState('😕','Could not load your teams','Check your connection and try again'));return;}
  TM.rows=Array.isArray(r.data)?r.data:[];TM.loaded=true;TM.at=Date.now();
  tmProfile();
  if(_tmView())tmRender();
  if(window._ctView&&_ctView()&&CT.loaded)ctRender();
  if(was!==TM.rows.map(t=>t.chat_id).sort().join()){tabDirty('messages');if(document.getElementById('app-messages')?.classList.contains('active'))loadMessages();} // "Team, 3 people" in the list
}
function tmStale(){if(Date.now()-TM.at>15000)tmLoad();}
function tmReset(){TM.on=false;TM.owner=null;TM.rows=[];TM.loaded=false;TM.at=0;TM.seq++;tmProfile();_tmPut('');} // signed out (js/new-chats.js ncReset)

// ---------- Profile: "My Teams (3)" or "Start a team" ----------
function _tmBtn(){
  if(!_tmOn()||!TM.loaded)return'';
  const n=TM.rows.length;
  return `<button type="button" class="pf-btn sec" onclick="${n?'tmOpen()':'tmNew()'}">${n?`My Teams <span class="tm-n">${n}</span>`:'Start a team'} ›</button>`;
}
function tmProfileBtn(){return `<div id="tm-prof">${_tmBtn()}</div>`;} // js/helper-profile.js, under My Fixed-Price Services
function tmProfile(){const e=document.getElementById('tm-prof');if(e)e.innerHTML=_tmBtn();}

// ---------- the My Teams screen ----------
function _tmScreen(){
  if(document.getElementById('app-teams'))return;
  const v=document.createElement('div');v.className='app-view';v.id='app-teams';
  v.innerHTML=`<div class="myjobs-inner"><div class="ct-head"><button class="ct-back" onclick="nav('profile')" aria-label="Back to Profile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div class="section-h" style="margin-bottom:0;flex:1">My Teams</div></div><div id="tm-list"></div></div>`;
  document.getElementById('app-contacts').after(v);
}
function _tmPut(h){const e=document.getElementById('tm-list');if(e&&e._h!==h){e._h=h;e.innerHTML=h;}}
function tmOpen(){
  if(!_tmOn())return;
  _tmScreen();nav('teams');
  document.getElementById('ni-profile')?.classList.add('active'); // part of Profile
  if(TM.loaded)tmRender();else _tmPut(spin());
  tmLoad();
}
function _tmSub(t){return `${t.i_lead?'You lead':`Member, led by ${t.leader}`}, ${_grCount(t.people)}${t.missing?'. Not public yet':''}`;}
function _tmRows(){
  return TM.rows.map(t=>`<div class="ct-row"><button type="button" class="ct-who" onclick="tmChat('${escJs(t.chat_id)}')">${grIcon('40px')}<span><span class="ct-nm">${esc(t.name)}</span><span class="ct-sub">${esc(_tmSub(t))}</span></span><span class="tm-go" aria-hidden="true">›</span></button></div>`).join('');
}
function tmRender(){
  _tmPut((_tmRows()||emptyState('👥','No teams yet','Work with people you know, and let neighbours find you together.'))
    +`<button type="button" class="btn-primary" onclick="tmNew()">${TM.rows.length?'Start another team':'Start a team'}</button><p class="ct-foot" style="margin-top:14px">Teams are public. Tap a team to open its chat. Tap the people there to add someone, change the team or leave.</p>`);
}
function tmChat(id){const t=_tmRow(id);if(t)ncOpen(id,{chat_id:id,kind:'group',name:t.name});}

// ---------- Contacts (js/contacts.js) ----------
function tmContacts(){return _tmOn()&&TM.rows.length?`<div class="ct-sec"><h2 class="ct-h">Your teams, public</h2>${_tmRows()}</div>`:'';}
function tmNewBtn(){return `<button type="button" class="ct-act" aria-label="Start a team" onclick="tmNew()">${GR_ICON}Team</button>`;}

// ---------- start a team ----------
function _tmWorks(now){return `<option value="">Choose</option>`+YS_FALLBACK_CATS.map(c=>`<option${c.name===now?' selected':''}>${esc(c.name)}</option>`).join('');}
function tmNew(){
  if(!_tmOn())return;
  const rows=CT.rows.filter(r=>r.state==='contact');
  if(!rows.length)return toast('Add a contact first, in Messages');
  cnSheet('Start a team',`<div class="modal-title" style="margin-bottom:8px">Start a team</div><p class="ct-p">Teams are public. Neighbours see the team and who is in it, and you reply for the team.</p>
    <form id="gr-form" data-room="${GR_MAX-1}" data-team="1" onsubmit="event.preventDefault();tmCreate()">
    <label class="ct-h" for="gr-name">Team name</label><input class="gr-name" id="gr-name" maxlength="40" autocomplete="off" placeholder="Maple Street Snow">
    <label class="ct-h" for="tm-work">What does the team do?</label><select class="gr-name" id="tm-work">${_tmWorks()}</select>
    <h2 class="ct-h">Add your contacts</h2>${_grPicker(rows)}
    <p class="ct-foot" style="margin:12px 0">Everyone agrees before their name is shown. Up to 10 people, and anyone can leave at any time.</p>
    <button class="btn-primary" id="gr-go" disabled>Choose who to add</button></form><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Close</button>`);
}
async function tmCreate(){
  const inp=document.getElementById('gr-name'),w=document.getElementById('tm-work'),name=inp.value.trim();
  if(!name){inp.focus();return toast('Give the team a name');}
  if(!w.value){w.focus();return toast('Choose what the team does');}
  const r=await _grCall('team_create',{p_name:name,p_work:w.value,p_people:_grChosen()},document.getElementById('gr-go'));
  if(!r)return;
  closeOv('ct-sheet');toast('Team created. Invitations sent');
  tabDirty('messages');
  await Promise.all([ncRows(),tmLoad()]);
  ncOpen(r.data,{chat_id:r.data,kind:'group',name});
}

// ---------- the people sheet of a team (js/groups.js grPeople) ----------
// What keeps the team private, in words, with the button that fixes it. Members only see that it isn't public yet.
function tmBox(i){
  const m=i.team.missing,b=(t,label,fn)=>`<div class="tm-box">${t}${label?`<button type="button" class="ct-pill" onclick="${fn}">${label}</button>`:''}</div>`;
  const q=escJs(i.chat_id);
  if(!i.team.i_agreed)return b('Neighbours don\'t see your name in this team yet.','Show me in the team',`tmShowMe('${q}',this)`);
  if(!m)return`<div class="tm-box ok">Public. Neighbours can find this team.</div>`;
  if(m==='people')return b('Not public yet. Neighbours can find the team once one more person joins.');
  if(!i.i_run_it)return b('Not public yet. The leader still has something to set up.');
  if(m==='id')return b('Not public yet. Neighbours can find the team once your ID is verified.',!IS_NATIVE||(window._iap&&_iap())?'Verify my ID':'',"closeOv('ct-sheet');openIdvConsent()");
  return b('Not public right now. Turn on your helper listing, so neighbours can find you and the team.','Open helper profile',"closeOv('ct-sheet');closeChat();nav('helper')");
}
function tmWorkRow(i){return `<div class="tm-work"><span><span class="ct-sub">What the team does</span>${esc(i.team.work)}</span>${i.i_run_it?`<button type="button" class="pf-edit" onclick="tmWork()">Change ›</button>`:''}</div>`;}
async function tmShowMe(id,btn){
  if(!await _grCall('team_show_me',{p_chat:id,p_show:true},btn))return;
  toast('Neighbours can see you in the team');
  tmLoad();if(ncChatId()===id)ncLoad(true); // redraws the sheet (grSet)
}
function tmWork(){
  const i=GR.info;if(!grActive()||!i||!i.team||!i.i_run_it)return;
  cnSheet('What the team does',`<div class="modal-title">What does the team do?</div><form onsubmit="event.preventDefault();tmWorkGo('${escJs(i.chat_id)}')"><select class="gr-name" id="tm-work" aria-label="What does the team do?">${_tmWorks(i.team.work)}</select><button class="btn-primary" id="gr-go">Save</button></form><button type="button" class="ct-quiet" onclick="grPeople()">Back</button>`);
}
async function tmWorkGo(id){
  const w=document.getElementById('tm-work').value;
  if(!w)return toast('Choose what the team does');
  if(!await _grCall('team_set_work',{p_chat:id,p_work:w},document.getElementById('gr-go')))return;
  toast('Saved');tmLoad();
  if(ncChatId()!==id)return closeOv('ct-sheet');
  await ncLoad(true);grPeople();
}

// ---------- a leader leaves: hand over or delete ----------
// js/groups.js grLeaveAsk(). True when it took over.
async function tmLeaveAsk(id){
  const i=GR.info&&GR.info.chat_id===id?GR.info:await grInfo(id);
  if(!i){toast('Check your connection and try again');return;}
  if(!i.team||!i.i_run_it)return grLeaveAsk(id,i);
  const next=i.people.filter(p=>p.state==='in'&&p.id!==_ncPid()),q=escJs(id);
  cnSheet('Leave '+i.name,`<div class="modal-title" style="margin-bottom:8px;overflow-wrap:anywhere">Leave ${esc(i.name)}?</div><p class="ct-p">You lead this team. ${next.length?'Choose who leads it next, or delete it.':'Nobody else has joined yet, so leaving means deleting it.'}</p>`
    +(next.length?`<h2 class="ct-h">Hand over and leave</h2>`+next.map(p=>`<div class="ct-row"><span class="ct-who" style="cursor:default">${avatarCircle(p.name,null,'40px','16px',true)}<span><span class="ct-nm">${esc(p.name)}</span></span></span><button type="button" class="ct-pill line" aria-label="Hand over to ${esc(p.name)}" onclick="tapConfirm(this,'Tap again',()=>tmHandOver('${q}','${escJs(p.id)}'))">Hand over</button></div>`).join(''):'')
    +`<button type="button" class="ct-quiet bad" onclick="tmDeleteAsk('${q}')">Delete team</button><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Stay</button>`);
  TM.ask=i.name;
}
async function tmHandOver(id,person){
  if(!await _grCall('team_hand_over',{p_chat:id,p_person:person}))return;
  tmLoad();
  grLeave(id); // js/groups.js; if this fails they're still in it, as a member
}
function tmDeleteAsk(id){
  cnSheet('Delete team',`<div class="modal-title" style="margin-bottom:8px;overflow-wrap:anywhere">Delete ${esc(TM.ask||'this team')}?</div><p class="ct-p">The team and its chat are gone for everyone. This can't be undone. Your jobs with neighbours stay.</p>
    <button type="button" class="btn-primary pn-red" id="tm-del" onclick="tapConfirm(this,'Tap again to delete',()=>tmDelete('${escJs(id)}'))">Delete team</button><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Keep it</button>`);
}
async function tmDelete(id){
  if(!await _grCall('team_delete',{p_chat:id},document.getElementById('tm-del')))return;
  closeOv('ct-sheet');
  grDrop(id);toast('Team deleted');
}
