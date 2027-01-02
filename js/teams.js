// Teams (Yoodle Connect, Milestone 5; 25 Dec 2026): a team is a group that neighbours can find. Group = private, team = public (Roman).
// Plan: private yoodle-docs repo and the Yoodle project notes. Database: teams, team_members, team_requests.
//
// How it fits in:
//  * Same chat, invitations, people sheet and 10-person limit as a group (js/groups.js); this file adds what only teams have.
//  * Switch: feature_flags 'teams'. While it's off only test accounts and admins have them. Asked once per sign-in, together with the
//    other switches (my_switches(), js/session.js); when off, nothing else here runs.
//  * Managed from two places: the "My Teams" button on Profile (own screen, #app-teams) and Contacts (js/contacts.js).
//  * Only the leader needs a verified ID, and only for the team to be public. "missing" (from the database) says what keeps it private:
//    'id', 'helper' (the leader's helper listing is off), 'people' (nobody else has joined). null: live.
//  * Joining is the only yes, also to being shown (team_respond). An app that doesn't know teams is asked to update before joining.
//  * Only the leader needs a helper profile. The team is on the profile of everyone in it, so everyone sees who is on the map (tmOnMap).
//  * Neighbours find a team on the profiles of the people in it (tmProfileSlot, tmCard), and a leader's pin has a people icon (tmPin).
//    "Contact the team" is a normal job with the leader; the team's chat only gets a small line (team_request).
//  * Sharing a job from a job chat with the team, and Plan in the chat: js/team-jobs.js.
//  * A leader who leaves first hands the team over or deletes it. Deleting takes the chat too and can't be undone.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.tmX)…). Prefix tm.

var TM={on:false,owner:null,rows:[],loaded:false,at:0,seq:0,leaders:new Set(),card:null};

(function(){
  const s=document.createElement('style');
  s.textContent=`
.ct-acts.three{gap:8px}
.ct-acts.three .ct-act{flex-direction:column;gap:4px;min-height:68px;padding:8px 4px}
.tm-n{display:inline-block;min-width:22px;box-sizing:border-box;margin-left:4px;padding:2px 7px;border-radius:100px;background:var(--lime);color:#fff;font-size:12px;font-weight:800;text-align:center;vertical-align:1px}
#tm-prof{display:contents}
.ct-who>.tm-go{flex:none;color:var(--muted);font-size:18px;font-weight:800}
.tm-box{margin:0 0 14px;padding:12px 14px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);font-size:14.5px;font-weight:700;line-height:1.45}
.tm-box>b{display:block;font-size:16px;font-weight:800}
.tm-box p{margin:2px 0 0;color:var(--muted)}
.tm-box>.ct-pill{display:block;width:100%;margin-top:10px}
.tm-live{color:var(--lime);font-weight:800}
.tm-step{display:flex;align-items:center;gap:10px;min-height:44px}
.tm-step>span{flex:1;min-width:0;overflow-wrap:anywhere}
.tm-step i{flex:none;width:22px;height:22px;box-sizing:border-box;border:2px dashed var(--muted);border-radius:50%;display:flex;align-items:center;justify-content:center;font:900 13px 'Nunito',sans-serif}
.tm-step.ok i{border:none;background:var(--btn-a);color:#fff}
.tm-step .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.tm-row{width:100%;background:var(--surface);display:flex;align-items:center;gap:10px;min-height:46px;padding:8px 12px;color:var(--text);font:800 14.5px 'Nunito',sans-serif;text-align:left;cursor:pointer}
.tm-row svg{width:20px;height:20px;flex:none;color:var(--lime)}
.tm-row-n{flex:1;min-width:0;overflow-wrap:anywhere}
.tm-row .ct-sub{flex:none}
.tm-back{align-self:flex-start;min-height:32px}
.tm-pin svg{display:block;width:20px;height:20px}`;
  document.head.appendChild(s);
})();

// ---------- on / off, my teams ----------
// js/new-chats.js ncInit(), once the new chats are on
// sw: the answer of my_switches() (js/session.js), with my teams and the leaders already in it
function tmInit(sw){
  TM.owner=_ncPid();TM.on=sw.teams===true;
  if(!TM.on){if(window.ibTeams)ibTeams([]);return;}
  _tmSetLeaders(sw.team_leaders);
  _tmSet(sw.my_teams);
  if(window.ctBadge)ctBadge(); // the row in Messages says "Contacts, groups, teams"
}
function _tmOn(){return TM.on&&!!sb&&!!me;}
function _tmView(){return !!document.getElementById('app-teams')?.classList.contains('active');}
// Is this chat a team, as far as this phone knows? (js/new-chats.js, js/groups.js)
function tmIs(id){return TM.on&&TM.rows.some(t=>t.chat_id===id);}
function _tmRow(id){return TM.rows.find(t=>t.chat_id===id);}
async function tmLoad(){
  if(!_tmOn())return;
  const seq=++TM.seq,who=TM.owner;
  let r;try{r=await sb.rpc('my_teams');}catch(e){r={error:e};}
  if(seq!==TM.seq||who!==_ncPid()||!_tmOn())return;
  if(r.error){console.warn('teams',r.error.message);if(_tmView()&&!TM.loaded)_tmPut(emptyState('😕','Could not load your teams','Check your connection and try again'));return;}
  _tmSet(r.data);
}
function _tmSig(){return TM.rows.map(t=>t.chat_id+(t.missing?'-':'+')).sort().join();}
function _tmSet(rows){
  const was=_tmSig();
  TM.rows=Array.isArray(rows)?rows:[];TM.loaded=true;TM.at=Date.now();
  if(window.ibTeams)ibTeams(TM.rows.map(t=>t.chat_id)); // for the next start without signal (js/inbox.js)
  tmProfile();
  if(window.grActive&&grActive())document.getElementById('chat-av').innerHTML=tmIs(ncChatId())?GR_ICON:GR_LOCK; // joined just now, or gone
  if(_tmView())tmRender();
  if(window._ctView&&_ctView()&&CT.loaded)ctRender();
  if(was!==_tmSig()){tabDirty('messages');if(document.getElementById('app-messages')?.classList.contains('active'))loadMessages();} // "Team, 3 people" in the list
}
function tmStale(){if(Date.now()-TM.at>15000)tmLoad();}
function tmReset(){TM.on=false;TM.owner=null;TM.rows=[];TM.loaded=false;TM.at=0;TM.seq++;TM.leaders=new Set();TM.card=null;tmProfile();_tmPut('');} // signed out (js/new-chats.js ncReset)

// ---------- Profile: "My Teams (3)" or "Create team" ----------
function _tmBtn(){
  if(!_tmOn()||!TM.loaded)return'';
  const n=TM.rows.length;
  return `<button type="button" class="pf-btn sec" onclick="${n?'tmOpen()':'tmNew()'}">${n?`My Teams <span class="tm-n">${n}</span>`:'Create team'} ›</button>`;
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
function _tmSub(t){return esc(`${t.i_lead?'You lead':`Member, led by ${t.leader}`}, ${_grCount(t.people)}`)+tmLive(t.missing);}
function _tmRows(){
  return TM.rows.map(t=>`<div class="ct-row"><button type="button" class="ct-who" onclick="tmChat('${escJs(t.chat_id)}')">${grIcon('40px',true)}<span><span class="ct-nm">${esc(t.name)}</span><span class="ct-sub">${_tmSub(t)}</span></span><span class="tm-go" aria-hidden="true">›</span></button></div>`).join('');
}
function tmRender(){
  _tmPut((_tmRows()||emptyState('👥','No teams yet','Work with people you know, and let neighbours find you together.'))
    +`<button type="button" class="btn-primary" onclick="tmNew()">${TM.rows.length?'Create another team':'Create team'}</button><p class="ct-foot" style="margin-top:14px">Neighbours can find a team once it’s live. Tap a team to open its chat. Tap the people there to add someone, change the team or leave.</p>`);
}
function tmChat(id){const t=_tmRow(id)||(TM.card&&TM.card.chat_id===id?TM.card:null);if(t)ncOpen(id,{chat_id:id,kind:'group',name:t.name});}

// ---------- Contacts (js/contacts.js) ----------
function tmContacts(){return _tmOn()&&TM.rows.length?`<div class="ct-sec"><h2 class="ct-h">Your teams</h2>${TM.rows.map(t=>grSetRow(t.chat_id,t.name,_tmSub(t),true)).join('')}</div>`:'';}
function tmNewBtn(){return `<button type="button" class="ct-act" onclick="tmNew()">${GR_ICON}Create team</button>`;}

// ---------- start a team ----------
function tmNew(){
  if(!_tmOn())return;
  const rows=CT.rows.filter(r=>r.state==='contact');
  if(!rows.length)return toast('Add a contact first, in Messages');
  ppStart('team',rows,GR_MAX-1); // js/people-picker.js: who, then the name
}
// A team isn't asked what it does: its people can have many skills (Roman, 25 Dec 2026). The database still wants a value: 'Other', never shown.
async function tmCreate(){
  const inp=document.getElementById('pp-name'),name=inp.value.trim();
  if(!name){inp.focus();return toast('Give the team a name');}
  const r=await _grCall('team_create',{p_name:name,p_work:'Other',p_people:ppChosen()},document.getElementById('pp-go'));
  if(!r)return;
  ppClose();toast('Team created. Invitations sent');
  tabDirty('messages');
  await Promise.all([ncRows(),tmLoad()]);
  ncOpen(r.data,{chat_id:r.data,kind:'group',name});
}

// ---------- the people sheet of a team (js/groups.js grPeople) ----------
// Live: who in it neighbours can find on the map, because the team is on each person's profile. Not live: the leader's three steps.
// Everyone in the team sees both (Roman, 26 Dec 2026); a button only for what I can do myself.
function tmBox(i){
  const t=i.team,s=t.steps,me_=_ncPid(),b=(h,p,x)=>`<div class="tm-box"><b>${h}</b><p>${p}</p>${x||''}</div>`;
  const goHelper="closeOv('ct-sheet');closeChat();nav('helper')";
  if(!s||!Array.isArray(t.on_map))return b(t.missing?'Not live yet':'Live',t.missing?'Neighbours can’t find this team yet.':'Neighbours can find this team.'); // older database
  if(!t.missing){
    const all=i.people.filter(p=>p.state==='in').length,on=i.people.filter(p=>p.state==='in'&&t.on_map.includes(p.id)).length;
    if(!t.on_map.includes(me_))return b('You’re not on the map','That’s fine, you’re still in the team. With your helper profile on, neighbours could also find the team through you.',`<button type="button" class="ct-pill line" onclick="${goHelper}">Turn on my helper profile</button>`);
    return on>=all?b('Everyone is on the map','Neighbours can find the team through each of you.')
      :b(`${on} of ${all} are on the map`,'Neighbours can find the team through each person on the map. Someone with their helper profile off is still in the team.');
  }
  if(s.id&&s.helper&&s.people)return b('Not live yet','Neighbours can’t find this team right now.'); // something that isn't one of the leader's steps
  const lead=i.i_run_it,who=(i.people.find(p=>p.organizer)||{}).name||'The leader';
  const row=(ok,mine,theirs,btn)=>`<div class="tm-step${ok?' ok':''}"><i aria-hidden="true">${ok?'✓':''}</i><span>${lead?mine:theirs}<span class="sr-only">${ok?' (done)':' (still to do)'}</span></span>${!ok&&lead&&btn||''}</div>`;
  const pill=(l,fn)=>`<button type="button" class="ct-pill" onclick="${fn}">${l}</button>`;
  return b('Not live yet','Neighbours can find the team once all three are done.',
    row(s.id,'Your ID is verified',`${esc(who)}’s ID is verified`,!IS_NATIVE||(window._iap&&_iap())?pill('Verify',"closeOv('ct-sheet');openIdvConsent()"):'')
    +row(s.helper,'Your helper profile is on',`${esc(who)}’s helper profile is on`,pill('Turn on',goHelper))
    +row(s.people,'One more person has joined','One more person has joined',''));
}
// Under each name in the people list
function tmOnMap(i,id){return i.team&&Array.isArray(i.team.on_map)?i.team.on_map.includes(id)?'<span class="tm-live">On the map</span>':'Not on the map':'';}
// "live" or "not live yet": Messages, Contacts, My Teams, the chat. missing: undefined when it isn't known here
function tmLive(missing){return missing===undefined?'':missing?', not live yet':', <span class="tm-live">live</span>';}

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

// ---------- what neighbours see: teams on a profile, the team's page, Contact the team ----------
// js/other-profile.js: a row under the fixed prices, filled in when the answer arrives. Empty when there's no public team.
function tmProfileSlot(id){
  if(!_tmOn())return'';
  setTimeout(async()=>{
    const r=await sb.rpc('teams_of',{p_profile:id}).then(x=>x,()=>({}));
    const el=document.querySelector(`[data-tm-prof="${CSS.escape(id)}"]`),rows=Array.isArray(r.data)?r.data:[];
    if(!el||!rows.length)return;
    el.innerHTML=opRow(GR_ICON,rows.length>1?'Teams, '+rows.length:'Team',opNames(rows.map(t=>t.name||'')),'',rows.map(t=>`<button type="button" class="hsvc-row tm-row" onclick="tmCard('${escJs(t.chat_id)}','${escJs(id)}')">${GR_ICON}<span class="tm-row-n">${esc(t.name)}</span><span class="ct-sub">${t.leads?'Leader':'Member'} ›</span></button>`).join(''));
  },0);
  return `<div data-tm-prof="${esc(id)}"></div>`;
}
// The team's page, in the same sheet as a profile. from: whose profile it was opened from.
async function tmCard(id,from){
  const box=document.getElementById('op-content'),name=from?window._opName:'';
  box.innerHTML=spin();
  ['op-share-btn','op-save-btn'].forEach(i=>{const b=document.getElementById(i);if(b)b.style.display='none';});
  window._opShare=null;
  const r=await sb.rpc('team_card',{p_chat:id}).then(x=>x,e=>({error:e}));
  if(!box.querySelector('.spinner')||!document.getElementById('op-modal').classList.contains('open'))return; // closed, or another profile meanwhile
  const back=from?`<button type="button" class="pf-edit tm-back" onclick="tmProfileOf('${escJs(from)}')">‹ ${esc(name||'Back')}</button>`:'';
  if(r.error||!r.data){box.innerHTML=back+emptyState('👥',r.error?'Could not load this team':'This team isn\'t available right now',r.error?'Check your connection and try again':'');return;}
  const t=TM.card=r.data,n=t.people.length;
  box.innerHTML=`${back}<div class="op-hero">${grIcon('58px',true)}<div style="min-width:0"><div class="op-name">${esc(t.name)}</div><div class="ct-sub">Team, ${_grCount(n)}</div></div></div>
    <div>${t.people.map(p=>`<button type="button" class="pp-row" onclick="tmProfileOf('${escJs(p.id)}')">${avatarCircle(p.name,null,'44px','17px')}<span><span class="ct-nm">${esc(p.name)}</span><span class="ct-sub">${p.leader?'Leader, replies for the team':p.rating?'★ '+esc(p.rating):'No ratings yet'}</span></span>${idvChip(p.id,true)}</button>`).join('')}</div>
    <div class="op-foot"><button type="button" class="op-foot-btn" id="tm-contact" onclick="${t.i_am_in?`closeOtherProfile();tmChat('${escJs(id)}')`:'tmContact(this)'}">${t.i_am_in?'Open team chat':'Contact the team'}</button></div>`;
  box.scrollTop=0;
  if(!t.i_am_in&&await contactFindOpenRequest(t.leader_id)&&TM.card===t){const b=document.getElementById('tm-contact');if(b)b.textContent='Contacted · 💬 Chat';} // my open request with the leader, same words as on a profile
}
// A profile opened from here: closing it still goes back to where the first one was opened
function tmProfileOf(id){const p=_opParentModal;openOtherProfile(id);_opParentModal=p;}

// A normal job with the leader (js/contact.js), then the small line in the team's chat. One open request per neighbour and helper,
// so if I'm already talking to the leader, that chat opens.
async function tmContact(btn){
  const t=TM.card;if(!t||!sb||!me)return;
  btn.disabled=true;
  const now=await sb.rpc('team_card',{p_chat:t.chat_id}).then(x=>x,e=>({error:e})); // paused, deleted or handed over while this page was open?
  const open=now.data?await contactFindOpenRequest(now.data.leader_id):null;
  btn.disabled=false;
  if(now.error)return toast('Check your connection and try again');
  if(!now.data)return toast('This team isn\'t available right now');
  if(open){tmAsked(t.chat_id,open);toast('You\'re already chatting with '+now.data.leader);return contactOpenExisting(open);}
  openContactModal(now.data.leader_id,now.data.leader,false,{id:t.chat_id,name:now.data.name});
}
// The team's chat gets "New request for the team. Dana replies." The database decides whether it's due; if this fails, the job is still there.
function tmAsked(team,task){return sb.rpc('team_request',{p_chat:team,p_task:task}).then(r=>{if(r.error)console.warn('team request',r.error.message);},()=>{});}

// ---------- the map: a leader's pin has a people icon (js/map-pins.js) ----------
function _tmSetLeaders(ids){
  TM.leaders=new Set(Array.isArray(ids)?ids:[]);
  if(TM.leaders.size)try{if(map&&(allHelpers||[]).length)renderMapPins();}catch(e){}
}
function tmPin(id){return TM.on&&TM.leaders.has(id)?`<span class="tm-pin" title="Leads a team">${GR_ICON}</span>`:'';}
