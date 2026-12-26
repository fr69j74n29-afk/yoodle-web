// Choosing contacts for a group or a team, full screen (Roman, 25 Dec 2026, the way WhatsApp does it): search, tap a person, their
// picture appears at the top, search for the next one. Used by "Create group" and "Add people" (js/groups.js) and "Create team" (js/teams.js).
//
//  * Two steps for something new: who, then the name (and, for a team, what it does). Adding people is only the first step.
//  * Next / Create / Invite sits at the top right, so the keyboard never covers it.
//  * Only my contacts can be chosen; for anyone else there's "Invite contact" (js/connect.js).
//  * This file only chooses. grCreate(), grAddGo() and tmCreate() do the rest with what's in PP.
// Classic script, same global scope as the other js/ files. Prefix pp.

var PP={mode:null,rows:[],sel:[],room:0,chat:null,name:'',work:'',step:1};
var PP_X='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
#pp-modal{background:var(--bg);align-items:stretch}
.pp{width:100%;max-width:560px;display:flex;flex-direction:column;min-height:0;color:var(--text);font-family:'Nunito',sans-serif}
.pp-top{flex:none;display:grid;grid-template-columns:minmax(76px,auto) 1fr minmax(76px,auto);align-items:center;gap:8px;padding:calc(var(--sat) + 10px) 16px 10px}
.pp-ic{width:44px;height:44px;padding:0;border:none;border-radius:50%;background:var(--surface2);color:var(--text);display:flex;align-items:center;justify-content:center;cursor:pointer}
.pp-ic svg{width:20px;height:20px}
.pp-ttl{text-align:center;min-width:0}
.pp-ttl b{display:block;font-size:18px;font-weight:800;line-height:1.2}
.pp-ttl span{display:block;font-size:13px;font-weight:700;color:var(--muted)}
.pp-go{justify-self:end;min-height:44px;padding:0 18px;border:none;border-radius:100px;background:linear-gradient(135deg,var(--btn-a),var(--btn-b));color:#fff;font:800 16px 'Nunito',sans-serif;cursor:pointer}
.pp-go:disabled{background:var(--surface2);color:var(--muted);cursor:default}
.pp-find{flex:none;position:relative;padding:0 16px 10px}
.pp-find svg{position:absolute;left:30px;top:14px;width:20px;height:20px;color:var(--muted);pointer-events:none}
.pp-find input{width:100%;box-sizing:border-box;height:48px;padding:0 16px 0 44px;border:1.5px solid var(--border);border-radius:100px;background:var(--surface);color:var(--text);font:700 16px 'Nunito',sans-serif;outline:none;-webkit-appearance:none;appearance:none}
.pp-find input:focus{border-color:var(--btn-a)}
.pp-sel{flex:none;display:flex;gap:6px;overflow-x:auto;padding:2px 16px 10px;scrollbar-width:none}
.pp-sel::-webkit-scrollbar{display:none}
.pp-sel:empty{display:none}
.pp-chip{position:relative;flex:none;width:68px;padding:4px 0 0;border:none;background:none;color:var(--text);font:700 13px 'Nunito',sans-serif;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px}
.pp-chip>span{width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}
.pp-chip i{position:absolute;top:0;right:4px;width:22px;height:22px;border-radius:50%;background:#5F6B63;color:#fff;display:flex;align-items:center;justify-content:center}
.pp-chip i svg{width:12px;height:12px}
.pp-list{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 16px calc(var(--sab) + 24px)}
.pp:has(.pp-find input:focus) .pp-list{padding-bottom:45vh}
.pp-row{width:100%;display:flex;align-items:center;gap:12px;min-height:62px;padding:8px 4px;border:none;border-bottom:1px solid var(--border);background:none;color:var(--text);font-family:inherit;text-align:left;cursor:pointer}
.pp-row>span{flex:1;min-width:0}
.pp-row:disabled{opacity:.5;cursor:default}
.pp-row>i{flex:none;width:26px;height:26px;box-sizing:border-box;border:2px solid var(--muted);border-radius:50%;color:#fff;display:flex;align-items:center;justify-content:center}
.pp-row>i svg{width:16px;height:16px;visibility:hidden}
.pp-row[aria-checked="true"]>i{background:var(--btn-a);border-color:var(--btn-a)}
.pp-row[aria-checked="true"]>i svg{visibility:visible}
.pp-none{padding:28px 8px;text-align:center;font-size:15px;font-weight:700;color:var(--muted);overflow-wrap:anywhere}
.pp-none .ct-act{margin:16px auto 0;max-width:260px}`;
  document.head.appendChild(s);
})();

function _ppEl(){
  let el=document.getElementById('pp-modal');
  if(!el){el=document.createElement('div');el.className='modal-ov';el.id='pp-modal';_ctSheetEl().after(el);} // over the people sheet, under a profile
  return el;
}
// mode: 'group' | 'team' | 'add' (chat: the group to add to). rows: my contacts who can be chosen. room: how many still fit.
function ppStart(mode,rows,room,chat){
  PP={mode,room,chat:chat||null,sel:[],name:'',work:'',step:1,rows:rows.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name)))};
  if(mode!=='add')closeOv('ct-sheet');
  ppWho();
  openOv('pp-modal');
}
function ppClose(){closeOv('pp-modal');}
function ppChosen(){return PP.sel.slice();}
function _ppTitle(){return PP.mode==='team'?'Create team':PP.mode==='add'?'Add people':'Create group';}
function _ppTop(left,label,title,sub,go,fn){
  return `<div class="pp-top"><button type="button" class="pp-ic" aria-label="${label}" onclick="${left}">${label==='Back'?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>':PP_X}</button>
    <div class="pp-ttl"><b>${title}</b><span id="pp-n" aria-live="polite">${sub}</span></div><button type="button" class="pp-go" id="pp-go" onclick="${fn}">${go}</button></div>`;
}

// ---------- step 1: who ----------
function ppWho(){
  PP.step=1;
  const el=_ppEl();
  el.innerHTML=`<div class="pp" role="dialog" aria-modal="true" aria-label="${_ppTitle()}">${_ppTop('ppClose()','Close',_ppTitle(),'',PP.mode==='add'?'Invite':'Next',PP.mode==='add'?'grAddGo()':'ppName()')}
    <div class="pp-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="pp-q" type="search" placeholder="Search your contacts" aria-label="Search your contacts" autocomplete="off" autocorrect="off" enterkeyhint="search" oninput="ppList()" onkeydown="if(event.key==='Enter')this.blur()"></div>
    <div class="pp-sel" id="pp-sel"></div><div class="pp-list" id="pp-list"></div></div>`;
  ppList();_ppSel();
}
function _ppKey(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();} // "Zoe" finds Zoë
function ppList(){
  const list=document.getElementById('pp-list');if(!list)return;
  const raw=document.getElementById('pp-q').value.trim(),q=_ppKey(raw),full=PP.sel.length>=PP.room;
  const rows=q?PP.rows.filter(r=>_ppKey(r.name).includes(q)):PP.rows;
  list.innerHTML=rows.map(r=>{const on=PP.sel.includes(r.other_id);
    return `<button type="button" class="pp-row" role="checkbox" aria-checked="${on}"${!on&&full?' disabled':''} onclick="ppTap('${escJs(r.other_id)}')">${avatarCircle(r.name,null,'44px','17px',true,r.can_message?undefined:'#8A948C')}<span><span class="ct-nm">${esc(r.name)}</span><span class="ct-sub">${esc(!r.can_message&&!r.taking_jobs?'Not taking jobs right now':CT_ACTIVE[r.last_active]||'')}</span></span><i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></i></button>`;}).join('')
    +(rows.length?'':`<div class="pp-none">${raw?`None of your contacts is called “${esc(raw)}”.`:'Everyone in your contacts is already here.'} Invite someone to connect first, then add them.${window.cnInviteBtn?cnInviteBtn():''}</div>`);
}
function _ppSel(){
  const box=document.getElementById('pp-sel'),n=PP.sel.length;if(!box)return;
  box.innerHTML=PP.sel.map(id=>{const r=PP.rows.find(x=>x.other_id===id);return `<button type="button" class="pp-chip" aria-label="Remove ${esc(r.name)}" onclick="ppTap('${escJs(id)}')">${avatarCircle(r.name,null,'52px','21px')}<span>${esc(r.name)}</span><i aria-hidden="true">${PP_X}</i></button>`;}).join('');
  document.getElementById('pp-n').textContent=n>=PP.room?`${n} of ${PP.room}, full`:`${n} of ${PP.room}`;
  document.getElementById('pp-go').disabled=!n;
}
// Tap a person, or their picture at the top. The search starts over for the next one.
function ppTap(id){
  const at=PP.sel.indexOf(id);
  if(at>=0)PP.sel.splice(at,1);else if(PP.sel.length<PP.room)PP.sel.push(id);else return;
  const q=document.getElementById('pp-q'),list=document.getElementById('pp-list'),top=list.scrollTop,had=!!q.value;
  q.value='';ppList();_ppSel();
  if(had){list.scrollTop=0;q.focus();}else list.scrollTop=top; // keep typing after a search, stay in place after a scroll
  if(at<0){const s=document.getElementById('pp-sel');s.scrollLeft=s.scrollWidth;}
}

// ---------- step 2: the name ----------
function ppName(){
  if(!PP.sel.length)return;
  PP.step=2;
  const team=PP.mode==='team',names=PP.sel.map(id=>PP.rows.find(r=>r.other_id===id).name);
  _ppEl().innerHTML=`<div class="pp" role="dialog" aria-modal="true" aria-label="${_ppTitle()}">${_ppTop('ppBack()','Back',_ppTitle(),_grCount(names.length+1),'Create',team?'tmCreate()':'grCreate()')}
    <form class="pp-list" style="padding-top:8px" onsubmit="event.preventDefault();document.getElementById('pp-go').click()">
    ${team?'<p class="ct-p">Teams are public. Neighbours see the team and who is in it, and you reply for the team.</p>':''}
    <label class="ct-h" for="pp-name">${team?'Team':'Group'} name</label><input class="gr-name" id="pp-name" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="${team?'Maple Street Snow':'Snow season'}" value="${esc(PP.name)}">
    ${team?`<label class="ct-h" for="pp-work">What does the team do?</label><select class="gr-name" id="pp-work">${_tmWorks(PP.work)}</select>`:''}
    <h2 class="ct-h">People</h2><p class="ct-p" style="overflow-wrap:anywhere">You, ${_grAll(names)}</p>
    <p class="ct-foot" style="text-align:left">${team?'Everyone agrees before their name is shown.':'Everyone accepts before they join.'} Up to 10 people, and anyone can leave at any time.</p></form></div>`;
  if(!PP.name)document.getElementById('pp-name').focus();
}
function _grAll(a){return a.map(x=>esc(x)).join(', ');}
function ppBack(){
  PP.name=document.getElementById('pp-name').value;PP.work=document.getElementById('pp-work')?.value||'';
  ppWho();
}
