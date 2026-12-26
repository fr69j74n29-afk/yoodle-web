// Contacts (Yoodle Connect, step 6 of 9; 23 Dec 2026): people who agreed to stay in touch, and requests to connect.
// Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md, Milestone 2.
//
// How it fits in:
//  * No tabs (Roman): a "Contacts and groups" row above the chats in Messages opens Contacts as its own screen
//    (#app-contacts) with a back button. The red count on the row = people who want to connect.
//  * Shown only where the new chats are on (NC.on, js/new-chats.js: the switch, test accounts, admins). When off, the icon
//    stays hidden and nothing is called.
//  * Everything goes through database functions (my_contacts, contact_respond, contact_set_consent, contact_set_note,
//    contact_remove, chat_open_direct); the tables can't be read directly.
//  * Consent: each person decides when the other may write: "Only when I'm active" (default) or "Anytime". can_message says
//    whether I may write to them now; their choice itself is never shown.
//  * Declines are silent. No emails.
//  * Ways to connect (from a job chat, after a job, link): js/connect.js.
// Classic script, same global scope as the other js/ files (js/README.md). Others call it through guarded hooks
// (if(window.ctX)…): if this file fails to load, the app works as before.

var CT={rows:[],at:0,loaded:false,sheet:null,pick:'active',seq:0};
var CT_CHAT='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
var CT_ACTIVE={today:'Active today',week:'Active this week',month:'Active this month',older:'Active a while ago'};

(function(){ // styles live here so index.html stays small
  const s=document.createElement('style');
  s.textContent=`
.ct-btn{display:none;align-items:center;gap:12px;width:100%;min-height:54px;margin-bottom:14px;padding:8px 16px;border:1.5px solid var(--btn-a);border-radius:14px;background:var(--surface);color:var(--text);font:800 16px 'Nunito',sans-serif;text-align:left;cursor:pointer}
.ct-btn.on{display:flex}
.ct-btn svg{width:22px;height:22px;flex:none;color:var(--btn-a)}
.ct-btn .ct-btn-go{width:18px;height:18px;color:var(--muted)}
.ct-btn-t{flex:1;min-width:0}
.ct-btn .nt-badge{position:static;flex:none}
.ct-head{display:flex;align-items:center;gap:12px;margin-bottom:20px}
.ct-back{width:44px;height:44px;flex-shrink:0;border:none;border-radius:50%;background:var(--surface2);color:var(--text);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.ct-back svg{width:20px;height:20px}
.ct-acts{display:flex;gap:10px;margin-bottom:20px}
.ct-act{flex:1 1 0;min-width:0;min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 8px;border:1.5px solid var(--btn-a);border-radius:14px;background:var(--surface);color:var(--text);font:800 15px 'Nunito',sans-serif;line-height:1.2;cursor:pointer}
.ct-act svg{width:20px;height:20px;flex:none}
.ct-act.main{background:var(--btn-a);color:#fff}
.ct-h{font-size:14px;font-weight:800;color:var(--muted);margin:0 0 8px}
.ct-sec{margin-bottom:20px}
.ct-row{display:flex;align-items:center;gap:12px;padding:12px 14px;margin-bottom:8px;background:var(--surface);border:1.5px solid var(--border);border-radius:12px;color:var(--text);font-family:'Nunito',sans-serif}
.ct-row.ask{border-color:var(--purple)}
.ct-who{flex:1;min-width:0;display:flex;align-items:center;gap:12px;min-height:44px;padding:0;border:none;background:none;color:inherit;font-family:inherit;text-align:left;cursor:pointer}
.ct-who>span{min-width:0;flex:1}
.ct-nm{display:block;font-size:16px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ct-sub{display:block;font-size:13.5px;font-weight:700;color:var(--muted);line-height:1.35;overflow-wrap:anywhere}
.ct-msg{width:44px;height:44px;flex-shrink:0;border:none;border-radius:50%;background:var(--surface2);color:var(--lime);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.ct-msg svg{width:20px;height:20px}
.ct-pill{min-height:44px;padding:0 18px;flex-shrink:0;border:none;border-radius:100px;background:linear-gradient(135deg,var(--btn-a),var(--btn-b));color:#fff;font:800 14px 'Nunito',sans-serif;cursor:pointer}
.ct-pill.line{background:none;border:1.5px solid var(--border);color:var(--muted)}
.ct-top{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.ct-top b{display:block;font-size:21px;font-weight:800;line-height:1.25;overflow-wrap:anywhere}
.ct-p{font-size:15px;font-weight:700;line-height:1.45;margin:0 0 14px}
.ct-opt{width:100%;display:flex;align-items:center;gap:12px;padding:12px 14px;margin-bottom:8px;border-radius:12px;border:2px solid var(--border);background:var(--surface);color:var(--text);font-family:'Nunito',sans-serif;text-align:left;cursor:pointer}
.ct-opt i{width:22px;height:22px;flex-shrink:0;box-sizing:border-box;border-radius:50%;border:2px solid var(--muted)}
.ct-opt[aria-checked="true"]{border-color:var(--purple);background:var(--surface2)}
.ct-opt[aria-checked="true"] i{border:7px solid var(--purple)}
.ct-opt b{display:block;font-size:16px;font-weight:800}
.ct-opt small{display:block;font-size:14px;font-weight:700;color:var(--muted)}
.ct-x{position:sticky;top:0;z-index:3;height:0;display:flex;justify-content:flex-end}
.ct-x .op-close{width:44px;height:44px;margin-top:-10px}
#ct-body .modal-title{padding-right:52px}
.ct-quiet{display:block;width:100%;min-height:48px;margin-top:4px;border:none;background:none;color:var(--muted);font:800 15px 'Nunito',sans-serif;cursor:pointer}
.ct-quiet.bad{color:#DC5046}
.ct-foot{font-size:13.5px;font-weight:700;color:var(--muted);text-align:center;line-height:1.45}
.ct-note{display:flex;gap:8px;margin-bottom:18px}
.ct-note input{flex:1;min-width:0;min-height:44px;box-sizing:border-box;padding:0 14px;border-radius:12px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:700 16px 'Nunito',sans-serif;outline:none}
.ct-note input:focus{border-color:var(--purple)}`;
  document.head.appendChild(s);
})();

function _ctOn(){return !!(window.NC&&NC.on&&sb&&me);}
function _ctView(){return !!document.getElementById('app-contacts')?.classList.contains('active');}
function _ctRow(id){return CT.rows.find(r=>r.other_id===id);}

// ---------- loading and the count on the icon ----------
async function ctLoad(){
  if(!_ctOn())return;
  const seq=++CT.seq,who=myProfileId||me.id;
  const{data,error}=await sb.rpc('my_contacts');
  if(seq!==CT.seq||!_ctOn()||who!==(myProfileId||me.id))return; // a newer load, or another account
  if(error){console.warn('contacts',error.message);if(_ctView()&&!CT.loaded)_ctPut(emptyState('😕','Could not load your contacts','Check your connection and try again'));return;}
  CT.rows=data||[];CT.at=Date.now();CT.loaded=true;
  ctBadge();
  if(_ctView())ctRender();
  if(window.cnCard)cnCard();       // the card in an open job chat (js/connect.js)
}
// js/new-chats.js once the switch is known, js/realtime.js when a request or an answer arrives
function ctRefresh(){return ctLoad();}
// js/realtime.js, with the unread check (every minute) and back in the app
function ctStale(){if(Date.now()-CT.at>50000)ctLoad();}
// js/realtime.js: requests waiting for me also light the dot on the Messages tab (nothing goes to the bell: Roman, 23 Dec)
function ctAsks(){return _ctOn()&&CT.rows.some(r=>r.state==='incoming');}
// Signed out (js/new-chats.js ncReset, js/auth.js)
function ctReset(){
  CT.rows=[];CT.at=0;CT.loaded=false;CT.sheet=null;CT.seq++;
  ctBadge();closeOv('ct-sheet');if(window.ppClose)ppClose(); // js/people-picker.js
  if(window.cnReset)cnReset(); // js/connect.js
  _ctPut('');
}
function ctBadge(){
  const b=document.getElementById('ct-btn');if(!b)return;
  b.classList.toggle('on',_ctOn());
  const n=CT.rows.filter(r=>r.state==='incoming').length,c=document.getElementById('ct-badge'),t=window._tmOn&&_tmOn()?'Contacts, groups, teams':'Contacts and groups';
  b.querySelector('.ct-btn-t').textContent=t;
  c.textContent=n>9?'9+':n;c.style.display=n?'block':'none';
  _setMessageBadge(_msgUnread); // redraw the Messages tab dot
  b.setAttribute('aria-label',n?`${t}, ${n} ${n===1?'person wants':'people want'} to connect`:t);
}

// ---------- the screen ----------
function ctOpen(){
  if(!_ctOn())return toast('Contacts aren\'t available yet');
  nav('contacts');
  document.getElementById('ni-messages')?.classList.add('active'); // part of Messages
  if(CT.loaded)ctRender();else _ctPut(spin());
  if(window.ncRows)ncRows().catch(()=>{}); // my groups; draws the list again if they changed
  if(window.tmStale)tmStale(); // my teams (js/teams.js)
  if(Date.now()-CT.at>15000)ctLoad();
}
function ctDay(t){return new Date(t).toLocaleDateString('en-CA',{day:'numeric',month:'short',...(new Date(t).getFullYear()===new Date().getFullYear()?{}:{year:'numeric'})});}
// "Active today. Fence repair, 14 Nov" / "Active this week. You invited Dana" / "Not taking jobs right now"
function ctSub(r){
  if(!r.can_message&&!r.taking_jobs)return'Not taking jobs right now';
  const how=r.job_title?`${r.job_title}, ${ctDay(r.since)}`:r.invited_by_me?`You invited ${r.name}`:`Connected ${ctDay(r.since)}`;
  return[CT_ACTIVE[r.last_active],how].filter(Boolean).join('. ');
}
function ctAsked(r){return r.job_title?`About ${r.job_title}`:r.via==='qr'?'Scanned your QR code':'Wants to stay in touch';}
// Draws the list only when something changed, so a refresh never undoes a "Tap again" or moves the focus
function _ctPut(html){const el=document.getElementById('ct-list');if(el&&CT.html!==html){CT.html=html;el.innerHTML=html;}}
function ctRender(){
  const el=document.getElementById('ct-list');if(!el)return;
  const by=s=>CT.rows.filter(r=>r.state===s),ask=by('incoming'),mine=by('contact'),sent=by('sent');
  const who=(r,sub,tap,grey)=>`<${tap?'button type="button"':'div'} class="ct-who"${tap?` onclick="ctCard('${escJs(r.other_id)}')"`:' style="cursor:default"'}>${avatarCircle(r.name,null,'40px','16px',true,grey?'#8A948C':undefined)}<span><span class="ct-nm">${esc(r.name)}${idvChip(r.other_id,true)}</span><span class="ct-sub">${esc(sub)}</span></span></${tap?'button':'div'}>`;
  let h='';
  if(ask.length)h+=`<div class="ct-sec"><h2 class="ct-h">Wants to connect</h2>`+ask.map(r=>`<div class="ct-row ask">${who(r,ctAsked(r),false)}<button type="button" class="ct-pill" onclick="ctCard('${escJs(r.other_id)}')">Respond</button></div>`).join('')+'</div>';
  if(window.tmContacts)h+=tmContacts(); // js/teams.js
  if(window.grContacts)h+=grContacts(); // js/groups.js
  if(mine.length)h+=`<div class="ct-sec"><h2 class="ct-h">Your contacts</h2>`+mine.map(r=>`<div class="ct-row">${who(r,ctSub(r),true,!r.can_message)}${r.can_message?`<button type="button" class="ct-msg" aria-label="Message ${esc(r.name)}" onclick="ctMessage('${escJs(r.other_id)}')">${CT_CHAT}</button>`:''}</div>`).join('')+'</div>';
  if(sent.length)h+=`<div class="ct-sec"><h2 class="ct-h">Waiting for a reply</h2>`+sent.map(r=>`<div class="ct-row">${who(r,`Asked ${ctDay(r.since)}`,false)}<button type="button" class="ct-pill line" onclick="tapConfirm(this,'Tap again',()=>ctRemove('${escJs(r.other_id)}'))">Cancel</button></div>`).join('')+'</div>';
  const three=!!(mine.length&&window._tmOn&&_tmOn()&&window.grNewBtn);
  const acts=(window.cnInviteBtn?cnInviteBtn():'')+(mine.length&&window.grNewBtn?grNewBtn():'')+(three?tmNewBtn():''); // js/connect.js, js/groups.js: always at the top, however long the list is
  _ctPut((acts?`<div class="ct-acts${three?' three':''}">${acts}</div>`:'')+(h||emptyState('👥','No contacts yet','People you agree to stay in touch with show up here, so you can message them without a new job.')));
}

// ---------- one person: a request to answer, or a contact ----------
function _ctSheetEl(){
  let el=document.getElementById('ct-sheet');
  if(!el){
    el=document.createElement('div');el.className='modal-ov';el.id='ct-sheet';
    const close=()=>{closeOv('ct-sheet');if(window.cnDismiss)cnDismiss();};
    el.onclick=e=>{if(e.target===el||e.target.closest('.ct-x button'))close();}; // beside the card, or its X
    el.innerHTML='<div class="modal-sheet" role="dialog" aria-modal="true"><div class="modal-handle"></div><div class="ct-x"><button type="button" class="op-close" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div id="ct-body"></div></div>';
    document.getElementById('op-modal').before(el); // under the profile card, so a profile opened from here is on top
  }
  return el;
}
function ctOptions(name){
  const o=(v,t,d)=>`<button type="button" class="ct-opt" role="radio" aria-checked="${CT.pick===v}" data-v="${v}" onclick="ctPick('${v}')"><i aria-hidden="true"></i><span><b>${t}</b><small>${d}</small></span></button>`;
  return `<h2 class="ct-h">When can ${esc(name)} message you?</h2><div role="radiogroup" aria-label="When can ${esc(name)} message you?">${o('active','Only when I\'m active','My helper profile is on, or I have an open job')}${o('anytime','Anytime','Even when my profile is off')}</div>`;
}
function ctCard(id){
  const r=_ctRow(id);if(!r)return;
  CT.sheet=id;CT.pick=r.state==='contact'?r.my_consent:'active';
  const el=_ctSheetEl(),b=document.getElementById('ct-body'),n=esc(r.name),q=escJs(id);
  const top=(t,s)=>`<div class="ct-top">${avatarCircle(r.name,null,'52px','21px')}<div style="min-width:0"><b>${t}</b><button type="button" class="pf-edit" onclick="openOtherProfile('${q}')">View profile ›</button>${s?`<span class="ct-sub">${esc(s)}</span>`:''}</div></div>`;
  if(r.state==='incoming'){
    b.innerHTML=top(`${n} wants to connect`,r.job_title?`You worked on ${r.job_title}`:r.via==='qr'?'Scanned your QR code':'')
      +`<p class="ct-p">Stay in touch on Yoodle for next time. Your phone, email and address are never shared.</p>`+ctOptions(r.name)
      +`<button type="button" class="btn-primary" id="ct-yes" onclick="ctRespond(true)">Connect</button><button type="button" class="ct-quiet" onclick="ctRespond(false)">Not now</button><div class="ct-foot">${n} isn't told if you choose Not now.</div>`;
  }else if(r.state==='contact'){
    b.innerHTML=top(n,ctSub(r))
      +(r.can_message?`<button type="button" class="btn-primary" style="margin:0 0 18px" onclick="ctMessage('${q}')">Message</button>`:`<p class="ct-p">You can message ${n} when they're active on Yoodle, or after they write to you.</p>`)
      +`<h2 class="ct-h">Private note, only you see it</h2><form class="ct-note" onsubmit="event.preventDefault();ctNote()"><input id="ct-note" maxlength="300" autocomplete="off" aria-label="Private note about ${n}" placeholder="Great with drywall, prefers weekends" value="${esc(r.note||'')}"><button class="ct-pill line">Save</button></form>`
      +ctOptions(r.name)
      +`<button type="button" class="ct-quiet bad" onclick="tapConfirm(this,'Tap again to remove',()=>ctRemove('${q}'))">Remove contact</button><div class="ct-foot">${n} isn't told. Your chat goes too.</div>`;
  }else return;
  el.querySelector('.modal-sheet').setAttribute('aria-label',r.state==='incoming'?`${r.name} wants to connect`:r.name);
  el.querySelector('.modal-sheet').scrollTop=0;
  openOv('ct-sheet');
}
async function ctPick(v){
  const r=_ctRow(CT.sheet);if(CT.pick===v)return;
  const show=x=>{CT.pick=x;document.querySelectorAll('#ct-body .ct-opt').forEach(o=>o.setAttribute('aria-checked',o.dataset.v===x));};
  const was=CT.pick;show(v);
  if(!r||r.state!=='contact')return; // a request or an invitation (js/connect.js): sent with Connect
  const{error}=await sb.rpc('contact_set_consent',{p_other:r.other_id,p_consent:v});
  if(error){if(CT.sheet===r.other_id)show(was);return toast('❌ '+error.message);}
  r.my_consent=v;toast(v==='anytime'?`${r.name} can message you anytime`:`${r.name} can message you when you're active`);
}
let _ctBusy=false;
async function ctRespond(yes){
  const r=_ctRow(CT.sheet);
  if(!r){closeOv('ct-sheet');return toast('This request is no longer available');} // taken back while the card was open
  if(_ctBusy)return;
  _ctBusy=true;const btn=document.getElementById('ct-yes');if(btn)btn.disabled=true;
  const{data,error}=await sb.rpc('contact_respond',{p_id:r.friendship_id,p_accept:yes,p_consent:CT.pick});
  _ctBusy=false;
  if(error){if(btn)btn.disabled=false;return toast('❌ '+error.message);}
  closeOv('ct-sheet');
  toast(data?.result==='connected'?`You and ${r.name} are now contacts`:data?.result==='gone'?'This request is no longer available':'Request removed');
  await ctLoad();
  if(data?.result==='connected'&&window.maybeAskPushAfterSend)maybeAskPushAfterSend('Get notified when they write'); // js/chat.js, at most once a week
}
async function ctNote(){
  const r=_ctRow(CT.sheet);if(!r)return;
  const v=document.getElementById('ct-note').value.trim();
  const{error}=await sb.rpc('contact_set_note',{p_other:r.other_id,p_note:v});
  if(error)return toast('❌ '+error.message);
  r.note=v||null;toast(v?'Note saved':'Note removed');
}
// Remove a contact, or take back a request I sent
async function ctRemove(id){
  const r=_ctRow(id);if(!r)return;
  const{error}=await sb.rpc('contact_remove',{p_other:id});
  if(error)return toast('❌ '+error.message);
  closeOv('ct-sheet');toast(r.state==='contact'?'Contact removed':'Request cancelled');
  tabDirty('messages');refreshUnreadCount(); // their chat leaves Messages
  await ctLoad();
}
// Opens our chat (creates it the first time)
async function ctMessage(id){
  const r=_ctRow(id);if(!r||_ctBusy)return;
  _ctBusy=true;
  const{data,error}=await sb.rpc('chat_open_direct',{p_other:id});
  if(!error)await ncRows();
  _ctBusy=false;
  if(error)return toast('❌ '+error.message);
  closeOv('ct-sheet');
  ncOpen(data,{chat_id:data,kind:'direct',name:r.name,other_id:id}); // a chat I deleted isn't listed until a new message: open it empty
}
