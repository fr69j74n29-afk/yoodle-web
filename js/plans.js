// Handshake plans (Yoodle Connect, Milestone 3; 24 Dec 2026): two contacts agree on what, when, how much and who helps,
// on a card in their chat. Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md.
//
// How it fits in:
//  * Only in the new chats (js/new-chats.js), so it follows the same switch. "+ Plan" sits beside the message box.
//  * The database holds every rule (chat_plan_send / _change / _agree / _decline / _cancel / _done, chat_plans_in): nothing
//    is booked until both agree, and an agreed plan stays as it is until both agree to a change.
//  * Every step is a chat message of kind 'handshake' ("🤝 New plan: Clean the gutters, Sat 9 Jan, 10:00 am"). The card is
//    drawn at the latest step (plan.message_id); earlier steps are a small line. App versions without this file show the text.
//  * When both agree the database makes a private job: it's in My Jobs (pnJobCard), never on the map or job pages.
//  * Where: the person being helped types the address. The other one sees only the area (pnArea) until both agree.
//    After agreeing, that person can still add or correct the address (chat_plan_address): it saves without a new agreement.
//  * An agreed plan expires when its set date is over. The person helped can still mark it done for 14 days, and is asked once.
//  * Dates and times are the job's own local time (plan.tz), whatever zone the phone is in.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.pnX)…).

var PN={rows:[],busy:false,form:null};
var PN_TIP='yoodle_plan_tip'; // this device has seen the "Ready to agree?" tip
var PN_SHAKE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7l-2-1.500H6L2 9v7l2.500 1.500L10 21l3-1 7-6"/><path d="M12 7l-3.500 4c1.500 1.500 3.500 1 4.500-.5L20 16l2-1.500V9l-4-3.500h-4z"/></svg>';
var PN_I={cal:'<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',cash:'<path d="M12 3v18M16.500 7.500C15.500 6.300 13.900 6 12 6c-2.500 0-4 1.200-4 3s1.500 2.500 4 3 4.500 1.200 4.500 3.200S14.500 18 12 18c-2.200 0-3.900-.5-5-2"/>',
  person:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.400 3.600-7 8-7s8 2.600 8 7"/>',pin:'<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  check:'<path d="M5 12.500l4.500 4.500L19 7.500"/>',close:'<path d="M6 6l12 12M18 6L6 18"/>'};
function _pnIc(k){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PN_I[k]}</svg>`;}

(function(){
  const s=document.createElement('style');
  s.textContent=`
#pn-btn{min-height:44px;padding:0 14px;flex-shrink:0;border:none;border-radius:100px;background:var(--surface2);color:var(--lime);font:800 14px 'Nunito',sans-serif;cursor:pointer}
#chat-modal.nc-chat #chat-input{min-width:0}
.pn-card{background:var(--surface);border:2px solid var(--border);border-radius:18px;overflow:hidden;margin:12px 0;color:var(--text);font-family:'Nunito',sans-serif}
.pn-head{display:flex;align-items:center;gap:8px;padding:9px 16px;background:var(--surface2);font-size:15px;font-weight:800;overflow-wrap:anywhere}
.pn-head svg{width:20px;height:20px;flex-shrink:0}
.pn-on{border-color:var(--btn-a)}
.pn-on .pn-head{background:var(--btn-b);color:#fff}
.pn-off .pn-head,.pn-off .pn-title{color:var(--muted)}
.pn-body{padding:14px 16px;display:flex;flex-direction:column;gap:9px}
.pn-title{font-size:18px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.pn-fact{display:flex;align-items:flex-start;gap:10px;font-size:15px;font-weight:700;line-height:1.35}
.pn-fact svg{width:18px;height:18px;flex-shrink:0;margin-top:1px;color:var(--lime)}
.pn-fact>span{min-width:0;overflow-wrap:anywhere}
.pn-fact small{display:block;font-size:13.5px;font-weight:700}
.pn-new{background:rgba(249,115,22,.14);border-radius:10px;padding:8px 10px;margin:0 -10px}
.pn-signs{display:flex;gap:10px;border-top:1px solid var(--border);padding-top:11px;font-size:14px;font-weight:800}
.pn-signs>span{flex:1;min-width:0;display:flex;align-items:center;gap:7px;overflow-wrap:anywhere}
.pn-signs i{width:22px;height:22px;flex-shrink:0;box-sizing:border-box;border-radius:50%;border:2px dashed var(--muted)}
.pn-signs .y i{border:none;background:var(--btn-a);color:#fff;display:flex;align-items:center;justify-content:center}
.pn-signs .y i svg{width:13px;height:13px;stroke-width:3.6}
.pn-two{display:flex;gap:10px}
.pn-two button,.pn-line{flex:1;min-height:44px;padding:0 10px;border-radius:14px;border:1.5px solid var(--border);background:var(--surface);color:var(--text);font:800 15px 'Nunito',sans-serif;cursor:pointer}
.pn-two button.q{border:none;background:none;color:var(--muted)}
.pn-more{align-self:flex-start;min-height:44px;margin:-6px 0 -10px;padding:0;border:none;background:none;color:var(--lime);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.pn-note{font-size:13.5px;font-weight:700;color:var(--muted);text-align:center;line-height:1.4;margin:0 0 10px}
.pn-stars{display:flex;gap:4px}
.pn-stars button{width:44px;height:44px;padding:0;border:none;background:none;font-size:30px;line-height:1;color:var(--muted);cursor:pointer}
.pn-tip{width:fit-content;max-width:300px;margin:14px 0 4px;padding:12px 14px;border-radius:16px;border:none;background:#2E4A38;color:#fff;font:700 14.5px 'Nunito',sans-serif;line-height:1.4;text-align:left;cursor:pointer;display:block}
.pn-tip b{display:block;font-weight:800}
.pn-f{display:flex;flex-direction:column;gap:14px;margin-top:14px}
.pn-f label.l,.pn-f .l{display:block;font-size:14px;font-weight:800;color:var(--muted);margin-bottom:5px}
.pn-f input:not([type=checkbox]){width:100%;box-sizing:border-box;height:48px;min-width:0;padding:0 14px;border-radius:12px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:700 16px 'Nunito',sans-serif;-webkit-appearance:none;appearance:none}
body.theme-sage-dark .pn-f input{color-scheme:dark}
@media(max-width:350px){.pn-grid input{padding:0 8px!important;font-size:15px!important}}
.pn-f input.chg{border:2px solid var(--orange)}
.pn-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.pn-seg{display:flex;gap:6px;padding:4px;border-radius:12px;background:var(--surface2)}
.pn-seg button{flex:1;min-width:0;min-height:44px;padding:4px 6px;border:none;border-radius:8px;background:none;color:var(--muted);font:800 15px 'Nunito',sans-serif;overflow-wrap:anywhere;cursor:pointer}
.pn-seg button[aria-pressed=true]{background:var(--surface);color:var(--text)}
.pn-chk{display:flex;align-items:center;gap:10px;min-height:44px;font-size:15px;font-weight:700;cursor:pointer}
.pn-chk input{width:22px;height:22px;margin:0;accent-color:var(--btn-a)}
.pn-hint{font-size:13.5px;font-weight:700;color:var(--muted);line-height:1.4;margin-top:6px}
.pn-opt{width:100%;min-height:60px;display:flex;align-items:center;gap:14px;margin-bottom:10px;padding:8px 14px;border:1.5px solid var(--border);border-radius:14px;background:var(--surface);color:var(--text);font:800 16px 'Nunito',sans-serif;text-align:left;cursor:pointer}
.pn-opt svg{width:22px;height:22px;flex-shrink:0}
.pn-opt small{display:block;font-size:14px;font-weight:700;color:var(--muted)}
.pn-opt.bad{color:#C0392B}
body.theme-sage-dark .pn-opt.bad{color:#FF8A7A}
.pn-red{background:#A3261B!important}`;
  document.head.appendChild(s);
})();

// ---------- words ----------
function _pnName(){return (NC.chat&&NC.chat.name)||activeChatOtherName||'your contact';}
// "Sat 9 Jan, 1:00 pm" from the job's own date and time; its city is added if the phone is in another time zone
function pnWhen(v){
  const[y,m,d]=v.date.split('-').map(Number),[h,mi]=v.time.split(':').map(Number),x=new Date(Date.UTC(y,m-1,d));
  let t=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][x.getUTCDay()]+' '+d+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]
    +(y!==new Date().getFullYear()?' '+y:'')+', '+(h%12||12)+':'+String(mi).padStart(2,'0')+(h<12?' am':' pm');
  const s=new Date(v.starts_at);
  if(s.getHours()!==h||s.getMinutes()!==mi)t+=' ('+v.tz.split('/').pop().replace(/_/g,' ')+' time)';
  return t;
}
function _pnPrice(v){return v.price==null?'No price, neighbours helping':'$'+(Number.isInteger(+v.price)?+v.price:(+v.price).toFixed(2));}
// whole days from today to the plan's day, in the job's own time zone (as the reminder counts them)
function _pnDaysTo(v){
  let t;try{t=new Date().toLocaleDateString('en-CA',{timeZone:v.tz});}catch(e){t=_pnDay(new Date());}
  return Math.round((Date.parse(v.date)-Date.parse(t))/864e5);
}
function _pnPast(v){return Date.parse(v.starts_at)<Date.now();}
// The area the other person sees before both agree: "12 Maple Street, Toronto, ON M4B 1B3" → "Near Maple Street, Toronto".
// The form shows it, so the person can see exactly what is shared.
function pnArea(a){
  const parts=String(a||'').split(',').map(s=>s.trim()).filter(s=>s&&!/^(unit|apt|apartment|suite|ste|floor|fl|buzzer|buzz|room|rm)\b/i.test(s)&&!/^#?\d+[a-z]?$/i.test(s));
  let s=(parts[0]||'').replace(/^#\s*\w+\s+(?=\d)/,'').replace(/^#?\d+[a-z]?(\s*[-\/–]\s*\d+[a-z]?)*\s+/i,'').replace(/\s*(#|\b(unit|apt|apartment|suite|ste|buzzer|floor|fl|room|rm)\b\.?)\s*[\w-]+\s*$/i,'').trim();
  if(!s||/^(street|st|avenue|ave|road|rd|drive|dr)\.?(\s+[nsew]{1,2})?$/i.test(s))return ''; // "100 Street": nothing left to name
  const cut=s!==(parts[0]||'')||parts.length!==String(a).split(',').filter(x=>x.trim()).length;
  const city=(parts[1]||'').replace(/\b[a-z]\d[a-z]\s*\d[a-z]\d\b/ig,'').replace(/\b\d{5}(-\d{4})?\b/g,'').trim();
  s+=city?', '+city:'';
  // A number that isn't part of a street's name could be the house, the unit or a door code: then share nothing early
  const left=s.replace(/^\d+ (street|avenue)\b(?! (road|rd)\b)/i,'').replace(/\b\d+(st|nd|rd|th) (street|st|avenue|ave|road|rd|line|concession|sideroad)\b/ig,'').replace(/\b(highway|hwy|route|concession|line|sideroad) \d+/ig,'');
  if(/[\d¼½¾]/.test(left)||/\b(unit|apt|apartment|suite|ste|ph|penthouse)\b/i.test(s)||/, [a-z]$/i.test(s))return '';
  return ((cut&&!/^near\b/i.test(s)?'Near ':'')+s).slice(0,120);
}

// ---------- the cards ----------
// js/new-chats.js ncLoad(): plans of the chat on screen, read together with its messages. [] if there are none or it fails.
async function pnLoad(chat){
  const{data,error}=await sb.rpc('chat_plans_in',{p_chat:chat});
  if(error)console.warn('plans',error.message);
  return Array.isArray(data)?data:null;
}
function pnSet(rows){PN.failed=!rows;if(rows)PN.rows=rows;}
function _pnPlan(id){return PN.rows.find(p=>p.id===id);}
// A message of kind 'handshake' (or a system note about a plan): the card at the latest step, a small line for earlier ones
function pnMsgHtml(m,isMe){
  const p=PN.rows.find(x=>x.message_id===m.id);
  if(p)return pnCard(p);
  if(m.kind!=='handshake')return '';
  return `<div class="pn-note">${isMe?'You':esc(_pnName())}: ${esc((m.body||'').replace(/^🤝 /,''))}</div>`;
}
// Open plans (and expired ones I can still mark done) whose step isn't among the messages shown (chat deleted for me, or more than 200 messages ago)
function pnRest(msgs){
  if(PN.failed&&!PN.rows.length)return msgs.some(m=>m.kind==='handshake')?`<button type="button" class="pn-line" style="width:100%;margin:8px 0" onclick="ncLoad(true)">Couldn’t load your plans. Tap to try again</button>`:'';
  const ids=new Set(msgs.map(m=>m.id));
  return PN.rows.filter(p=>(p.status==='proposed'||p.status==='agreed'||_pnLate(p))&&!ids.has(p.message_id)).map(pnCard).join('');
}
// Expired, and I can still say it happened
function _pnLate(p){return p.status==='closed'&&!p.i_help&&Date.now()-Date.parse(p.closed_at)<14*864e5;}
function _pnFacts(p,v,was){
  const n=esc(_pnName()),f=(k,now,old)=>old===undefined||old===now?`<div class="pn-fact">${_pnIc(k)}<span>${esc(now)}</span></div>`
    :`<div class="pn-fact pn-new">${_pnIc(k)}<span><b>${esc(now)}</b><small>Was ${old?`<s>${esc(old)}</s>`:'not set'}</small></span></div>`;
  const w=x=>x.address||x.place||'';
  return f('cal',pnWhen(v),was?pnWhen(was):undefined)+f('cash',_pnPrice(v),was?_pnPrice(was):undefined)
    +`<div class="pn-fact">${_pnIc('person')}<span>${p.i_help?`You help ${n}`:`${n} helps you`}</span></div>`
    +(w(v)||(was&&w(was))?f('pin',w(v)||'No place set',was?('address' in was===('address' in v)?w(was):was.place||''):undefined):'');
}
function _pnSigns(mine,theirs){
  const y=t=>`<span class="y"><i>${_pnIc('check')}</i>${t}</span>`,w=t=>`<span><i></i>${t}</span>`,n=esc(_pnName());
  return `<div class="pn-signs">${mine?y('You agreed'):w('Your turn')}${theirs?y(n+' agreed'):w('Waiting for '+n)}</div>`;
}
function pnCard(p){
  const n=esc(_pnName()),q=escJs(p.id),w=p.waiting,a=p.agreed,b=p.before;
  const box=(cls,head,title,body,after)=>`<div class="pn-card ${cls}" data-plan="${esc(p.id)}"><div class="pn-head">${PN_SHAKE}<span>${head}</span></div><div class="pn-body"><div class="pn-title">${esc(title)}</div>${body}</div></div>${after?`<div class="pn-note">${after}</div>`:''}`;
  const btn=(cls,t,fn)=>`<button type="button" class="${cls}" onclick="${fn}">${t}</button>`;
  const title=(v,was)=>was&&was.title!==v.title?`<div class="pn-fact pn-new"><span><small>Was <s>${esc(was.title)}</s></small></span></div>`:'';
  if(p.status==='proposed'&&w){
    const was=w.mine?null:b;
    if(w.mine)return box('',b?'Change sent':'Handshake sent',w.title,_pnFacts(p,w)+_pnSigns(true,false)
      +`<div class="pn-two">${btn('','Change',`pnForm('${q}')`)}${btn('q','Cancel',`pnCancel('${q}')`)}</div>`,`Nothing is booked until ${n} agrees.`);
    return box('',was?`${n} suggests a change`:`${n} wants to shake on it`,w.title,title(w,was)+_pnFacts(p,w,was)+_pnSigns(false,true)+_pnAnswer(p,w,'No thanks'),
      _pnPast(w)?'':'Nothing is booked until you agree.');
  }
  if(p.status==='agreed'&&a){
    const plan=box('pn-on','Handshake: it’s a plan',a.title,_pnFacts(p,a)
      +(a.address?'':p.i_help?`<div class="pn-hint" style="margin:0">${n} hasn’t added the exact address yet.</div>`:`<div class="pn-two">${btn('','Add the address',`pnAddress('${q}')`)}</div><div class="pn-hint" style="margin:0">So ${n} knows where to come. ${n} can also share it with a group that helps.</div>`)
      +_pnSigns(true,true)
      +(!p.i_help&&_pnPast(a)?btn('btn-primary','✅ Mark as done',`pnDone('${q}')`):'')+btn('pn-more',p.i_help?'Change or cancel ›':'Done, change or cancel ›',`pnOptions('${q}')`),_pnDaysTo(a)>1?'We’ll remind you both the day before.':'')+(window.gjPlan?gjPlan(p):''); // share with a group, who is coming (js/group-jobs.js)
    if(!w)return plan;
    if(w.mine)return plan+box('','You suggested a change',w.title,title(w,a)+_pnFacts(p,w,a)+`<div class="pn-two">${btn('q','Take it back',`pnDecline('${q}')`)}</div>`,`The plan stays as it is until ${n} agrees.`);
    return plan+box('',`${n} suggests a change`,w.title,title(w,a)+_pnFacts(p,w,a)+_pnAnswer(p,w,'Keep it as it is'),'The plan stays as it is until you agree.');
  }
  const v=a||b;if(!v)return '';
  if(p.status==='done')return box('pn-on','Done',v.title,_pnFacts(p,v)+(p.rated?`<div class="pn-fact"><span>You rated ${n}. Thank you!</span></div>`
    :`<div class="pn-signs" style="display:block">How ${p.i_help?`was it helping ${n}`:`did ${n} do`}?<div class="pn-stars">${[1,2,3,4,5].map(i=>`<button type="button" aria-label="${i} star${i>1?'s':''}" onclick="pnRate('${q}',${i})">☆</button>`).join('')}</div></div>`));
  if(p.status==='closed'){ // its date is over; for 14 days the person helped can still say it happened (chat_plan_done)
    return box('pn-off','Expired',v.title,`<div class="pn-fact" style="color:var(--muted)"><span>${esc(pnWhen(v))}</span></div>`+(_pnLate(p)?`<div class="pn-two">${btn('','It happened, mark as done',`pnDone('${q}')`)}</div>`:''));
  }
  const who=p.closed_by_me===true?'you':p.closed_by_me===false?n:'';
  return box('pn-off',p.status==='declined'?(p.closed_by_me?'You said no thanks':`${n} said no thanks`):'Cancelled'+(who?' by '+who:''),v.title,`<div class="pn-fact" style="color:var(--muted)"><span>${esc(pnWhen(v))}</span></div>`);
}
function _pnAnswer(p,w,no){
  const q=escJs(p.id),past=_pnPast(w);
  return (past?'<div class="pn-fact"><span>That time has passed. Suggest a new one.</span></div>'
      :`<button type="button" class="btn-primary" onclick="pnAgree('${q}')">${p.before&&p.before.time!==w.time&&p.before.date===w.date?'Agree to '+esc(pnWhen(w).split(', ')[1]):'Agree'}</button>`)
    +`<div class="pn-two"><button type="button" onclick="pnForm('${q}')">Suggest a change</button><button type="button" class="q" onclick="pnDecline('${q}')">${no}</button></div>`;
}

// ---------- the first-time tip ----------
function pnTip(msgs,pid){
  if(PN.failed||PN.rows.length||!msgs.some(m=>m.sender_id===pid)||!msgs.some(m=>m.sender_id&&m.sender_id!==pid))return '';
  try{if(localStorage.getItem(PN_TIP))return '';}catch(e){return '';}
  return `<button type="button" class="pn-tip" onclick="pnTipDone();pnForm()"><b>Ready to agree?</b>Tap Plan to send ${esc(_pnName())} a Handshake.</button>`;
}
function pnTipDone(){try{localStorage.setItem(PN_TIP,'1');}catch(e){}document.querySelector('.pn-tip')?.remove();}

// ---------- the form ----------
// no id: a new plan. With id: "Change" (mine, not answered yet), "Suggest a change" or "Change the plan".
function pnForm(id){
  if(!ncActive())return;
  const p=id?_pnPlan(id):null,v=p?(p.waiting||p.agreed):null;
  if(id&&!v)return;
  pnTipDone();
  const n=esc(_pnName()),own=!!(p&&p.status==='proposed'&&p.waiting.mine);
  let date='',time='10:00';
  if(v){date=v.date;time=v.time;}
  else{const d=new Date();d.setDate(d.getDate()+1);date=_pnDay(d);}
  // a helper changing a plan never has the exact address in the form, only the area
  const iHelp=p?p.i_help:false,where=v?(iHelp?v.place||'':v.address||v.place||''):'';
  PN.form={id:id||null,chat:ncChatId(),version:v?v.version:null,tz:v?v.tz:_pnTz(),iHelp,v,where,own};
  const last=new Date();last.setDate(last.getDate()+364);
  const fl=(l,i,at)=>`<div><label class="l" for="${i}">${l}</label><input id="${i}" ${at}></div>`;
  cnSheet(p?(own?'Change your plan':'Suggest a change'):'Plan something',
    `<div class="modal-title" style="margin-bottom:0">${p?(own?'Change your plan':'Suggest a change'):'Plan something'}</div><div class="ct-sub">With ${n}</div>
    <form class="pn-f" onsubmit="event.preventDefault();pnSend()" oninput="pnFormChanged()">
      ${fl('What','pn-title',`maxlength="120" autocomplete="off" placeholder="Clean the gutters" value="${esc(v?v.title:'')}"`)}
      <div class="pn-grid">${fl('Date','pn-date',`type="date" min="${_pnDay(new Date())}" max="${_pnDay(last)}" value="${esc(date)}"`)}${fl('Time'+(v&&/ \((.+)\)$/.test(pnWhen(v))?' ('+esc(/ \((.+)\)$/.exec(pnWhen(v))[1])+')':''),'pn-time',`type="time" value="${esc(time)}"`)}</div>
      ${p?'':`<div role="group" aria-labelledby="pn-who"><div class="l" id="pn-who">Who is helping?</div><div class="pn-seg"><button type="button" id="pn-they" aria-pressed="true" onclick="pnWho(false)">${n} helps me</button><button type="button" id="pn-me" aria-pressed="false" onclick="pnWho(true)">I help ${n}</button></div></div>`}
      <div>${fl('How much ($)','pn-price',`inputmode="decimal" autocomplete="off" placeholder="80" value="${v&&v.price!=null?esc(String(+v.price)):''}"${v&&v.price==null?' disabled':''}`)}
        <label class="pn-chk"><input type="checkbox" id="pn-free"${v&&v.price==null?' checked':''}>No price, just neighbours helping</label></div>
      <div>${fl('Where (optional)','pn-where',`maxlength="300" autocomplete="off" value="${esc(where)}"`)}<div class="pn-hint" id="pn-hint"></div></div>
      ${p&&!own?fl(`Message to ${n} (optional)`,'pn-msg','maxlength="500" autocomplete="off"'):''}
      <button type="submit" class="btn-primary" id="pn-go">${p?(own?'Save':`Send to ${n}`):'Send Handshake'}</button>
      <div class="ct-foot">${p?(p.status==='agreed'?`The plan stays as it is until ${n} agrees.`:`It’s booked once ${n} agrees.`):'This never appears on the map.'}</div>
    </form>`);
  pnFormChanged();
}
function _pnDay(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function _pnTz(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'America/Toronto';}catch(e){return 'America/Toronto';}}
function pnWho(iHelp){
  if(!PN.form)return;
  PN.form.iHelp=iHelp;
  document.getElementById('pn-they').setAttribute('aria-pressed',String(!iHelp));
  document.getElementById('pn-me').setAttribute('aria-pressed',String(iHelp));
  pnFormChanged();
}
function pnFormChanged(){
  const f=PN.form,$=i=>document.getElementById(i);if(!f||!$('pn-where'))return;
  $('pn-price').disabled=$('pn-free').checked;
  const w=$('pn-where'),area=pnArea(w.value),n=esc(_pnName());
  w.placeholder=f.iHelp?'Near Maple Street':'12 Maple Street, Toronto';
  $('pn-hint').innerHTML=f.iHelp?'':!w.value.trim()?`${n} sees only the area until you both agree.`:`${n} sees “${esc(area||'Address after you agree')}” until you both agree. Then the full address, and ${n} can share it with a group that helps.`;
  if(f.v){ // what's different gets an orange edge, as on the other person's card
    const m={'pn-title':f.v.title,'pn-date':f.v.date,'pn-time':f.v.time,'pn-price':f.v.price==null?'':String(+f.v.price),'pn-where':f.where};
    Object.keys(m).forEach(k=>$(k).classList.toggle('chg',$(k).value.trim()!==m[k]));
  }
}
async function pnSend(){
  const f=PN.form,$=i=>document.getElementById(i);if(!f||PN.busy)return;
  const title=$('pn-title').value.trim(),free=$('pn-free').checked,raw=$('pn-price').value.replace(/[$\s]/g,'').replace(/,(\d{1,2})$/,'.$1').replace(/,/g,''),where=$('pn-where').value.trim();
  if(!title){$('pn-title').focus();return toast('Say what the plan is');}
  if(!$('pn-date').value||!$('pn-time').value)return toast('Pick a date and time');
  if(!free&&!/^\d+(\.\d{1,2})?$/.test(raw)){$('pn-price').focus();return toast('Enter a price, or tick “No price”');}
  const d={title,date:$('pn-date').value,time:$('pn-time').value.slice(0,5),tz:f.tz,price:free?null:+raw};
  if(f.iHelp)d.place=where.slice(0,120);
  else if(f.v&&where===f.where)d.place=f.v.place||'';                                // unchanged: the saved address stays
  else{d.address=where;d.place=where?(pnArea(where)||'Address after you agree'):'';}
  const ok=await _pnCall(f.id?'chat_plan_change':'chat_plan_send',f.id?{p_plan:f.id,p_version:f.version,p:d,p_note:$('pn-msg')?.value||null}:{p_chat:f.chat,p_i_help:f.iHelp,p:d},$('pn-go'));
  if(!ok||PN.form!==f)return;
  PN.form=null;closeOv('ct-sheet');
  toast(!f.id?'🤝 Handshake sent':f.own?'Saved':'Sent to '+_pnName());
  maybeAskPushAfterSend();
}

// ---------- answers ----------
// One call at a time; whatever happens the chat is read again, so the cards always show what the database says.
async function _pnCall(fn,args,btn){
  if(PN.busy||!sb||!me)return false;
  const chat=ncChatId();
  PN.busy=true;if(btn)btn.disabled=true;
  let r;
  try{
  try{r=await sb.rpc(fn,args);}catch(e){r={error:e};}
  tabDirty('messages');tabDirty('myjobs');refreshUnreadCount();
  if(r.error)toast('❌ '+(r.error.message||'Could not save. Check your connection'));
  if(ncChatId()!==chat)return false; // another chat was opened meanwhile: leave its screen alone
  const h=r.error&&r.error.hint;
  if(h==='yoodle_plan_changed'||h==='yoodle_plan_closed'||h==='yoodle_plan_gone'){PN.form=null;closeOv('ct-sheet');}
  if(ncActive())await ncLoad(true);
  return !r.error&&ncChatId()===chat;
  }finally{PN.busy=false;if(btn)btn.disabled=false;}
}
async function pnAgree(id){const p=_pnPlan(id);if(p&&p.waiting&&await _pnCall('chat_plan_agree',{p_plan:id,p_version:p.waiting.version}))toast('🤝 It’s a plan');}
async function pnDecline(id){const p=_pnPlan(id);if(p&&p.waiting)await _pnCall('chat_plan_decline',{p_plan:id,p_version:p.waiting.version});}
async function pnDone(id){
  const p=_pnPlan(id);if(!p)return;
  if(await _pnCall('chat_plan_done',{p_plan:id})){closeOv('ct-sheet');toast('✅ Done');}
}
function pnOptions(id){
  const p=_pnPlan(id),a=p&&p.agreed;if(!a||p.status!=='agreed')return;
  const n=esc(_pnName()),q=escJs(id),o=(cls,k,t,s,fn)=>`<button type="button" class="pn-opt ${cls}" onclick="${fn}">${_pnIc(k)}<span>${t}<small>${s}</small></span></button>`;
  cnSheet(a.title,`<div class="modal-title" style="margin-bottom:2px;overflow-wrap:anywhere">${esc(a.title)}</div><div class="ct-sub" style="margin-bottom:16px">${esc(pnWhen(a))}, with ${n}</div>`
    +(p.i_help?'':o('','check','Mark as done',`Then you can rate ${n}`,`tapConfirm(this,'Tap again if it’s done',()=>pnDone('${q}'))`))
    +(p.waiting?'':o('','cal','Change the plan',`This plan stays until ${n} agrees`,`pnForm('${q}')`))
    +(p.i_help||!a.address?'':o('','pin','Change the address',`${n} sees it right away`,`pnAddress('${q}')`))
    +o('bad','close','Cancel the plan',`${n} is told right away`,`pnCancel('${q}')`)
    +`<button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Close</button>`);
}
// The exact address after both agreed: saved right away, the other one is told
function pnAddress(id){
  const p=_pnPlan(id),a=p&&p.agreed;if(!a||p.i_help||p.status!=='agreed')return;
  const n=esc(_pnName()),t=a.address?'Change the address':'Add the address';
  cnSheet(t,`<div class="modal-title" style="margin-bottom:0">${t}</div><div class="ct-sub">${esc(a.title)}, ${esc(pnWhen(a))}</div>
    <form class="pn-f" onsubmit="event.preventDefault();pnAddressGo('${escJs(id)}')"><div><label class="l" for="pn-addr">Address</label><input id="pn-addr" maxlength="300" autocomplete="street-address" placeholder="12 Maple Street, Toronto" value="${esc(a.address||'')}"><div class="pn-hint">${n} sees it right away, and can share it with a group that helps.</div></div>
    <button type="submit" class="btn-primary" id="pn-a">Save</button></form><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Close</button>`);
}
async function pnAddressGo(id){
  const v=document.getElementById('pn-addr').value.trim();
  if(!v)return toast('Type the address first');
  if(await _pnCall('chat_plan_address',{p_plan:id,p_address:v,p_place:pnArea(v)||'Address after you agree'},document.getElementById('pn-a'))){closeOv('ct-sheet');toast('Address saved');}
}
function pnCancel(id){
  const p=_pnPlan(id),v=p&&(p.agreed||p.waiting);if(!v)return;
  const n=esc(_pnName()),on=p.status==='agreed';
  cnSheet('Cancel this plan?',`<div class="modal-title" style="margin-bottom:8px">Cancel this plan?</div><p class="ct-p">${on?(p.i_help?`${n} is counting on you for ${esc(pnWhen(v))}.`:`${n} has kept ${esc(pnWhen(v))} free for you.`)+' ':''}We’ll tell ${n} right away. Your chat stays.</p>
    <form class="pn-f" style="margin-top:0" onsubmit="event.preventDefault();pnCancelGo('${escJs(id)}')"><div><label class="l" for="pn-why">Message to ${n} (optional)</label><input id="pn-why" maxlength="500" autocomplete="off"></div>
    <button type="submit" class="btn-primary pn-red" id="pn-x">Cancel the plan</button></form><button type="button" class="ct-quiet" onclick="closeOv('ct-sheet')">Keep the plan</button>`);
}
async function pnCancelGo(id){if(await _pnCall('chat_plan_cancel',{p_plan:id,p_note:document.getElementById('pn-why').value||null},document.getElementById('pn-x'))){closeOv('ct-sheet');toast('Plan cancelled');}}
// The usual rating window, with the star already picked; js/ratings.js saves it
function pnRate(id,stars){
  const p=_pnPlan(id);if(!p||!p.task_id)return;
  openRatingModal(p.task_id,p.other_id,p.i_help?`How was it helping ${_pnName()}?`:`How did ${_pnName()} do?`);
  setRating(stars);
}
function pnRated(){if(window.ncActive&&ncActive()&&PN.rows.length)ncLoad(true);} // js/ratings.js saveRating()

// ---------- My Jobs ----------
// A planned job (from_offer, claimed): everything about it is done in the chat, so the card only leads there. other = the other person's name.
function pnJobCard(j,other,iHelp){
  const id=iHelp?j.poster_id:j.doer_id;
  return `<div class="job-card" style="--jc:#3D6B50;cursor:default">
    <div style="margin-bottom:4px"><span style="color:var(--teal);font-size:13.5px;font-weight:800">🤝 ${iHelp?'You help':'Plan with'} ${esc(other)}</span></div>
    <div class="jc-top"><div class="jc-title">${esc(j.title)}</div><div class="jc-budget">${j.price==null?'':'$'+esc(String(+j.price))}</div></div>
    <div class="jc-desc">${esc(j.description||'')}</div>
    <button type="button" class="pn-line" style="width:100%;margin-top:10px" onclick="pnOpenChat('${escJs(id||'')}')">Open the chat</button></div>`;
}

async function pnOpenChat(id){
  for(let i=0;i<3&&!CT.loaded;i++)await ctLoad(); // a newer load can drop this one's answer
  if(!CT.loaded)return toast('Check your connection and try again');
  if(!_ctRow(id))return toast('This chat isn\'t available');
  ctMessage(id);
}

// Leaving the chat, another chat opening, sign-out (js/new-chats.js)
function pnClose(){PN.rows=[];if(PN.form){PN.form=null;closeOv('ct-sheet');}}
