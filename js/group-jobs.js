// Share an agreed plan with a group (Yoodle Connect, Milestone 4; 24 Dec 2026).
// Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md.
//
// How it fits in:
//  * The Handshake plan (js/plans.js) stays the only copy of the job. The group (js/groups.js) sees a limited view of it on a card:
//    job and time, and the price and the address only if the helper ticked them (Roman, 24 Dec); without the address, the general area.
//    Never the customer's name or chat.
//  * The database makes every decision (group_job_share, group_job_answer, group_job_stop, group_jobs_in): only the helper of an
//    agreed plan shares it, with one group at a time; a new time asks everyone again; a cancelled plan tells the group.
//  * Each step is a group message of kind 'handshake' that names only the time, because not everyone in the group may be allowed to see
//    the job. The card is drawn at the latest step (job.message_id). Never add details to those lines here.
//  * The same card also shows jobs shared from a job chat with a team, and plans made in a group or team (job.team, job.plan, js/team-jobs.js). The helper typed everything on those.
//  * The person being helped sees who is coming under their own plan card (plan.group, from chat_plans_in).
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.gjX)…). Prefix gj.

var GJ={rows:[],failed:false,busy:false};

(function(){
  const s=document.createElement('style');
  s.textContent=`
.gj-lead{margin-left:auto;font-size:14px;font-weight:700;text-align:right;overflow-wrap:anywhere;min-width:0}
.gj-in{border-top:1px solid var(--border);padding-top:11px;font-size:15px;font-weight:800;line-height:1.35;overflow-wrap:anywhere}
.gj-share{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;margin:0 0 12px}
.gj-share svg{width:20px;height:20px}
.gj-pick{display:flex;align-items:center;gap:12px;min-height:60px;margin-bottom:10px;padding:8px 14px;border:1.5px solid var(--border);border-radius:14px;cursor:pointer}
.gj-pick:has(input:checked){border-color:var(--btn-a)}
.gj-pick>span:not(.gr-ic){flex:1;min-width:0;overflow-wrap:anywhere}
.gj-pick input{width:22px;height:22px;margin:0;flex:none;accent-color:var(--btn-a)}`;
  document.head.appendChild(s);
})();

// ---------- the card in the group ----------
// js/new-chats.js ncLoad(), together with the group's messages. null if it fails: the last cards stay.
async function gjLoad(chat){
  if(!window.pnWhen)return null; // js/plans.js didn't load: the group still opens
  let r;try{r=await sb.rpc('group_jobs_in',{p_chat:chat});}catch(e){r={error:e};}
  if(r.error)console.warn('group jobs',r.error.message);
  return Array.isArray(r.data)?r.data:null;
}
function gjSet(rows){GJ.failed=!rows;if(rows)GJ.rows=rows;}
function _gjNames(a){a=a.map(x=>esc(x));return a.length<2?a[0]||'':a.slice(0,-1).join(', ')+' and '+a[a.length-1];} // everyone, never "3 others"
function gjClose(){GJ.rows=[];GJ.failed=false;} // js/groups.js grClose(): the group is left
// A step about a shared job: the card at the latest one, a small line for the others
function gjMsgHtml(m,isMe){
  const j=GJ.rows.find(x=>x.message_id===m.id);
  if(j)return _gjCard(j);
  if(m.kind!=='handshake')return '';
  return `<div class="pn-note">${isMe?'You':esc(GR.names[m.sender_id]||'Someone')}: ${esc((m.body||'').replace(/^🤝 /,''))}</div>`;
}
// Open jobs whose step is more than 200 messages ago
function gjRest(msgs){
  if(GJ.failed&&!GJ.rows.length)return msgs.some(m=>m.kind==='handshake')?`<button type="button" class="pn-line" style="width:100%;margin:8px 0" onclick="ncLoad(true)">Couldn’t load the shared job. Tap to try again</button>`:'';
  const ids=new Set(msgs.map(m=>m.id));return GJ.rows.filter(j=>j.state==='open'&&!ids.has(j.message_id)).map(_gjCard).join('');}
function _gjFact(k,t){return `<div class="pn-fact">${_pnIc(k)}<span>${esc(t)}</span></div>`;}
function _gjCard(j){
  const q=escJs(j.id),lead=esc(j.lead),open=j.state==='open';
  const head={open:j.plan?'Plan':'Job agreed',done:'Done',expired:'Expired',cancelled:'Cancelled',stopped:j.plan?'Cancelled':'No longer needs help'}[j.state]||'Closed';
  let b=j.title?`<div class="pn-title">${esc(j.title)}</div>`+_gjFact('cal',pnWhen(j)):'';
  if(open){
    b+=(j.team&&j.price==null)?'':_gjFact('cash',j.price_hidden&&!j.mine?'Price not shown':_pnPrice(j)+(j.price_hidden?' (hidden from the group)':''));
    b+=(j.address||j.place?_gjFact('pin',(j.address||j.place)+(j.mine&&j.address_hidden?' (hidden from the group)':'')):'');
    const me=_ncPid(),who=[j.mine?'You':j.lead].concat(j.coming.map(c=>c.id===me?'you':c.name)),past=_pnPast(j);
    b+=`<div class="gj-in">${_gjNames(who)} ${who.length===1&&who[0]!=='You'?'is':'are'} in</div>`;
    const yes=t=>`<button type="button" class="btn-primary" onclick="gjAnswer('${q}',true)">${t}</button>`,no=`<div class="pn-two"><button type="button" class="q" onclick="gjAnswer('${q}',false)">Can’t make it</button></div>`;
    if(j.mine)b+=`<div class="pn-two"><button type="button" class="q" onclick="tapConfirm(this,'Tap again to ${j.plan?'cancel':'stop'}',()=>gjStop('${q}'))">${j.plan?'Cancel plan':'Stop sharing'}</button></div>`;
    else if(past)b+='';
    else if(j.i_am_in)b+=(j.address?'':`<div class="pn-hint" style="margin:0">${lead} tells you exactly where to go.</div>`)+no;
    else if(j.ask_again)b+=`<div class="pn-fact pn-new"><span><b>The time changed. Are you still in?</b></span></div>${yes('Still in')}${no}`;
    else b+=yes('I’m in')+(j.plan?'':`<div class="pn-hint" style="margin:0">The person being helped sees your name if you’re in.</div>`)+(j.team?no:''); // a private group: group_job_answer ignores a first "no"
  }
  return `<div class="pn-card ${open?'pn-on':'pn-off'}" data-job="${esc(j.id)}"><div class="pn-head">${PN_SHAKE}<span>${head}</span><span class="gj-lead">${j.plan?(j.mine?'By you':'By '+lead):j.mine?'Shared by you':'Led by '+lead}</span></div>${b?`<div class="pn-body">${b}</div>`:''}</div>`;
}
// One call at a time; whatever happens the group is read again, so the card always shows what the database says
async function _gjCall(fn,args){
  if(GJ.busy||!grActive())return false;
  const chat=ncChatId();
  GJ.busy=true;
  try{
    let r;try{r=await sb.rpc(fn,args);}catch(e){r={error:e};}
    tabDirty('messages');
    if(r.error)toast('❌ '+(r.error.message||'Check your connection and try again'));
    if(ncChatId()===chat)await ncLoad(true);
    return !r.error;
  }finally{GJ.busy=false;}
}
async function gjAnswer(id,yes){
  const j=GJ.rows.find(x=>x.id===id);if(!j)return;
  if(await (j.team?_gjCall('team_job_answer',{p_job:id,p_coming:yes}):_gjCall('group_job_answer',{p_job:id,p_coming:yes,p_at:j.starts_at})))toast(yes?'🤝 You’re in':`We’ll tell ${j.lead}`);
}
// The two ticks (Roman): ticked means shared, also when it's added or changed later
function _gjTicks(a){
  const t=(i,on,l,v)=>`<label class="pn-chk" style="margin-bottom:6px"><input type="checkbox" id="${i}"${on?' checked':''}><span style="min-width:0;overflow-wrap:anywhere">${l}<span class="ct-sub">${esc(v)}</span></span></label>`;
  return t('gj-address',false,'Share the address',a.address||(a.place==='Address after you agree'?'':a.place)||'None yet. Shared once it’s added')+t('gj-price',true,'Share the price',a.price==null?'None yet. Shared if you agree on one':_pnPrice(a));
}
function _gjTicked(i){return !!document.getElementById(i)?.checked;}
async function gjStop(id){const j=GJ.rows.find(x=>x.id===id),t=!!j?.team;if(await _gjCall(t?'team_job_stop':'group_job_stop',{p_job:id}))toast(j?.plan?'Plan cancelled':t?'Your team doesn’t need to come anymore':'The group no longer sees this job');}

// ---------- under the plan card, in the chat with the person being helped ----------
// js/plans.js pnCard(): an agreed plan
function gjPlan(p){
  if(!window.GR_ICON)return ''; // js/groups.js didn't load
  const g=p.group,a=p.agreed;
  if(!p.i_help)return !g?'':`<div class="pn-note">${g.coming.length?`${_gjNames(g.coming)} ${g.coming.length===1?'is':'are'} coming too.`:`${esc(_pnName())} asked a group to help. You’ll see here who is coming.`}</div>`;
  if(g)return `<button type="button" class="pn-line gj-share" onclick="ncOpen('${escJs(g.chat_id)}')">${_grIsTeam(g.chat_id)?GR_ICON:GR_LOCK}<span style="min-width:0;overflow-wrap:anywhere">Shared with ${esc(g.name)}${g.coming.length?`: ${g.coming.length} in`:''}</span></button>`;
  return _pnPast(a)?'':`<button type="button" class="pn-line gj-share" onclick="gjForm('${escJs(p.id)}')">${_gjAny()==='a group'?GR_LOCK:GR_ICON}Share with ${_gjAny()}</button>`;
}
// Teams are in the list too, once this person has one
function _gjAny(){return window.TM&&TM.on&&TM.rows.length?'a group or team':'a group';}
function gjForm(id){
  const p=_pnPlan(id),a=p&&p.agreed;if(!a||p.status!=='agreed')return;
  const groups=NC.rows.filter(c=>c.kind==='group').sort((x,y)=>(y.members>1)-(x.members>1)),ready=groups.some(g=>g.members>1),n=esc(_pnName());
  if(!groups.length)return cnSheet('Share this job',`<div class="modal-title" style="margin-bottom:8px">You don’t have a group yet</div><p class="ct-p">Make one with your contacts. Once someone has joined, come back here to share this job.</p><button type="button" class="btn-primary" onclick="gjNew()">Create group</button>`);
  cnSheet('Share this job',`<div class="modal-title">Share this job with ${_gjAny()}</div><form id="gj-form" onsubmit="event.preventDefault();gjShare('${escJs(id)}')">
    <div role="radiogroup" aria-label="Group">${groups.map((g,i)=>`<label class="gj-pick"${g.members>1?'':' style="opacity:.6;cursor:default"'}>${grIcon('36px',_grIsTeam(g.chat_id))}<span><span class="ct-nm">${esc(g.name)}</span><span class="ct-sub">${window.tmIs&&tmIs(g.chat_id)?'Team, ':''}${g.members>1?_grCount(g.members):'Nobody else has joined yet'}</span></span><input type="radio" name="gj-g" value="${esc(g.chat_id)}"${g.members>1?'':' disabled'}${i||!ready?'':' checked'}></label>`).join('')}</div>
    ${_gjTicks(a)}
    <p class="pn-hint" style="margin:4px 0 14px">They see the job and the time, never this chat. ${n} is told, and sees the names of the people who are coming. Someone who joins later doesn’t see this job.</p>
    <button class="btn-primary" id="gj-go"${ready?'':' disabled'}>${ready?'Share':'Wait until someone joins'}</button></form>`);
}
async function gjNew(){for(let i=0;i<3&&!CT.loaded;i++)await ctLoad();if(!CT.loaded)return toast('Check your connection and try again');grNew();}
async function gjShare(id){
  const g=document.querySelector('#gj-form input[name=gj-g]:checked');if(!g)return toast(`Choose ${_gjAny()}`);
  const row=NC.rows.find(c=>c.chat_id===g.value);
  if(!await _pnCall('group_job_share',{p_plan:id,p_chat:g.value,p_show_price:_gjTicked('gj-price'),p_show_address:_gjTicked('gj-address')},document.getElementById('gj-go')))return;
  closeOv('ct-sheet');toast('Shared with '+(row?row.name:'the group'));
}
