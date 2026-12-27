// Share a job from a job chat with a team, and Plan in a group's or team's chat (Yoodle Connect, Milestone 5; 25 and 26 Dec 2026).
//
// How it fits in:
//  * The job stays between the neighbour and the helper. The team sees only what the helper types in this form: what, when, and if they
//    want the address and price. Never the neighbour's name or chat.
//  * In the job chat, a strip under the buttons: the helper shares, or sees which team has it; the neighbour sees who else is coming.
//  * The card in the team's chat is the one of shared plans (js/group-jobs.js, job.team). It closes with the job, or after its day.
//    Another time: stop sharing, then share again.
//  * The database makes every decision (team_job_share, team_job_answer, team_job_stop, team_job_of).
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.tjX)…). Prefix tj.

var TJ={task:null,mine:false,job:null,seq:0};

(function(){
  const s=document.createElement('style');
  s.textContent='#tj-strip:empty{display:none}#tj-strip{flex-shrink:0;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--surface)}#tj-strip .gj-share{margin:0}#tj-strip .pn-note{margin:0}#tj-form .gj-pick input{width:22px;height:22px;min-height:0;padding:0;flex:none;-webkit-appearance:auto;appearance:auto}';
  document.head.appendChild(s);
})();

function _tjPut(h){
  let e=document.getElementById('tj-strip');
  if(!e){if(!h)return;e=document.createElement('div');e.id='tj-strip';document.getElementById('chat-actions').after(e);}
  e.innerHTML=h;
}
function tjReset(){if(document.querySelector('#ct-sheet.open #tj-form'))closeOv('ct-sheet');TJ.seq++;TJ.task=null;TJ.job=null;_tjPut('');} // another chat opens (js/chat.js, js/new-chats.js)
// js/chat.js openChat(), once it knows the job
async function tjChat(t){
  if(!(window._tmOn&&_tmOn())||t.status!=='claimed'||t.from_offer||!['job','help_offer'].includes(t.type))return;
  const pid=_ncPid(),mine=t.doer_id===pid;
  if(!mine&&t.poster_id!==pid)return;
  if(mine&&!TM.rows.some(x=>x.people>1))return; // no team to share with
  TJ.task=t;TJ.mine=mine;
  const seq=++TJ.seq,r=await sb.rpc('team_job_of',{p_task:t.id}).then(x=>x,e=>({error:e}));
  if(seq!==TJ.seq||r.error)return;
  TJ.job=r.data||null;
  _tjDraw();
}
function _tjDraw(){
  const j=TJ.job,line=(fn,t)=>`<button type="button" class="pn-line gj-share" onclick="${fn}">${GR_ICON}<span style="min-width:0;overflow-wrap:anywhere">${t}</span></button>`;
  if(TJ.mine)return _tjPut(j?line(`tjOpen('${escJs(j.chat_id)}')`,`Shared with ${esc(j.name)}${j.coming.length?`: ${j.coming.length} in`:''} ›`):line('tjForm()','Share with a team'));
  _tjPut(j&&j.coming.length?`<div class="pn-note">${_gjNames(j.coming)} ${j.coming.length===1?'is':'are'} coming too.</div>`:'');
}
function tjOpen(chat){ncOpen(chat,{chat_id:chat,kind:'group',name:TJ.job?TJ.job.name:'Team'});}

// ---------- the form ----------
function _tjFields(what){ // what, when, where and price: the same for a shared job and a plan
  const d=new Date();d.setDate(d.getDate()+1);
  const last=new Date();last.setDate(last.getDate()+364);
  const f=(l,i,a)=>`<div><label class="l" for="${i}">${l}</label><input id="${i}" ${a}></div>`;
  return f('What','tj-title',`maxlength="120" autocomplete="off" placeholder="${what}"`)
    +`<div class="pn-grid">${f('Date','tj-date',`type="date" min="${_pnDay(new Date())}" max="${_pnDay(last)}" value="${_pnDay(d)}"`)}${f('Time','tj-time','type="time" value="10:00"')}</div>`
    +f('Address (optional)','tj-address','maxlength="300" autocomplete="off"')
    +f('Price in $ (optional)','tj-price','inputmode="decimal" autocomplete="off" placeholder="80"');
}
// What was typed, or null after saying what's missing
function _tjRead(what){
  const v=i=>document.getElementById(i).value.trim();
  if(!v('tj-title')){document.getElementById('tj-title').focus();toast(`Say what the ${what} is`);return null;}
  if(!v('tj-date')||!v('tj-time')){toast('Pick a date and time');return null;}
  return{title:v('tj-title'),date:v('tj-date'),time:v('tj-time'),tz:_pnTz(),address:v('tj-address'),price:v('tj-price').replace(/[$\s]/g,'').replace(/,(\d{1,2})$/,'.$1').replace(/,/g,'')};
}
function tjForm(){
  const t=TJ.task;if(!t)return;
  const teams=TM.rows.filter(x=>x.people>1),title=document.getElementById('chat-title').textContent,asked=/^Team request to (.*)$/.exec(title); // js/contact.js
  const at=Math.max(0,teams.findIndex(x=>asked&&x.name===asked[1]));
  cnSheet('Share this job with a team',`<div class="modal-title" style="margin-bottom:0">Share this job with a team</div>
    <form class="pn-f" id="tj-form" onsubmit="event.preventDefault();tjShare()">
    <div role="radiogroup" aria-label="Team">${teams.map((x,i)=>`<label class="gj-pick">${grIcon('36px',true)}<span><span class="ct-nm">${esc(x.name)}</span><span class="ct-sub">${_grCount(x.people)}</span></span><input type="radio" name="tj-g" value="${esc(x.chat_id)}"${i===at?' checked':''}></label>`).join('')}</div>
    ${_tjFields('Clear driveway and walkway')}
    <p class="pn-hint" style="margin:0">The team sees only what you write here, never this chat. ${esc(activeChatOtherName)} sees the names of the people who are coming. It closes by itself after the day.</p>
    <button class="btn-primary" id="tj-go">Share with the team</button></form>`);
}
async function tjShare(){
  const t=TJ.task,g=document.querySelector('#tj-form input[name=tj-g]:checked'),p=t&&g&&_tjRead('job');
  if(!p)return;
  const r=await _grCall('team_job_share',{p_task:t.id,p_chat:g.value,p},document.getElementById('tj-go'));
  if(!r)return;
  closeOv('ct-sheet');
  const x=_tmRow(g.value);toast('Shared with '+(x?x.name:'the team'));
  tabDirty('messages');
  if(TJ.task===t)tjChat(t);
}

// ---------- Plan in a group's or team's chat (Roman, 26 Dec 2026) ----------
// + menu (js/plans.js pnForm). Anyone in the chat can make one. Same card and answers as a shared job, but no job behind it (job.plan).
function tjPlan(){
  if(!grActive())return;
  const id=ncChatId(),w=_grIsTeam(id)?'team':'group';
  cnSheet('Plan something',`<div class="modal-title" style="margin-bottom:0">Plan something</div><div class="ct-sub">With ${esc(GR.info?GR.info.name:NC.chat.name)}</div>
    <form class="pn-f" id="tj-form" onsubmit="event.preventDefault();tjPlanGo('${escJs(id)}','${w}')">
    ${_tjFields('Clear three driveways')}
    <p class="pn-hint" style="margin:0">Only the ${w} sees it, and everyone can say if they’re in. It closes by itself after the day.</p>
    <button class="btn-primary" id="tj-go">Send to the ${w}</button></form>`);
}
async function tjPlanGo(chat,w){
  const p=_tjRead('plan');if(!p)return;
  if(!await _grCall('team_job_share',{p_task:null,p_chat:chat,p},document.getElementById('tj-go')))return;
  closeOv('ct-sheet');toast('🤝 Sent to the '+w);
  tabDirty('messages');
  if(ncChatId()===chat)ncLoad(true);
}
