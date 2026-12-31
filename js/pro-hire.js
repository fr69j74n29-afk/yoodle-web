// Pro mode, the + menu (29 Dec 2026): hire a helper or a subcontractor, or offer my own days. Same rules and data as + on pro.yoodle.ca.
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix pmh.
//
//  * Available now: helpers with Ready to work on for today or tomorrow. Subcontractors: other pros' offers. Both only show when
//    someone is near the business. A message to either is an ordinary help request (as in js/contact.js), so the database's limits
//    apply: one open request per person, a daily limit, no outside links.
//  * Day help: an ordinary job tagged hire_kind 'day_help'. The database allows it for pros only, and 10 open posts in all.
//  * Offers: subcontract_offers, written only through save_my_subcontract_offer(). They never show on the regular map.

const PMH_CATS=['General Labour','Moving & Lifting','Handyman','Cleaning','Yard & Garden','Snow & Seasonal','Other']; // work a contractor hires a helper for
const PMH_DAYS=60; // offers: up to 60 days ahead
let PMH={ready:[],subs:[],trade:null,to:null,offers:[],offer:null,loc:null,sending:null,seq:0};

(function(){
  const s=document.createElement('style');
  s.textContent=`
.pmh-gh{font-size:13px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:16px 2px 8px}
.pmh-k{display:flex;align-items:center;gap:14px;width:100%;min-height:68px;padding:12px 14px;margin-bottom:8px;border-radius:14px;border:1.5px solid var(--border);background:var(--surface);color:var(--text);text-align:left;font-family:'Nunito',sans-serif;cursor:pointer}
.pmh-k .e{font-size:24px;width:30px;text-align:center;flex-shrink:0}
.pmh-k b{display:block;font-size:16px;font-weight:800}
.pmh-k small{display:block;font-size:13.5px;font-weight:700;color:var(--muted);margin-top:1px}
.pmh-k .n{margin-left:auto;padding:4px 10px;border-radius:99px;background:var(--btn-lime);color:#fff;font-size:12.5px;font-weight:800;white-space:nowrap}
.pmh-sub{font-size:14px;font-weight:700;color:var(--muted);line-height:1.5;margin:-8px 0 16px}
.pmh-c{padding:14px;border:1.5px solid var(--border);border-radius:14px;margin-bottom:10px}
.pmh-c .t{display:flex;justify-content:space-between;gap:12px;font-size:16px;font-weight:800;color:var(--text)}
.pmh-c .t span:last-child{text-align:right;color:var(--lime);font-size:15px}
.pmh-c .m{font-size:13.5px;font-weight:700;color:var(--muted);line-height:1.5;margin-top:2px}
.pmh-c .b{font-size:14px;color:var(--text2);line-height:1.5;margin-top:8px;overflow-wrap:anywhere}
.pmh-none{padding:20px 8px;text-align:center;font-size:14.5px;font-weight:700;color:var(--muted);line-height:1.5}
.pmh-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pmh-2>div,.pmh-f{min-width:0;margin-bottom:14px}
.pmh-f .form-inp,.pmh-2 .form-inp{min-width:0}
.pmh-f input[type=date],.pmh-2 input[type=date]{min-height:52px;-webkit-appearance:none;appearance:none;text-align:left}
body.pro-mode.theme-sage-dark #pmh-sheet input[type=date]{color-scheme:dark}
.pmh-chk{display:flex;align-items:center;gap:10px;min-height:44px;font-size:15px;font-weight:700;color:var(--text);cursor:pointer}
.pmh-chk input{width:20px;height:20px;accent-color:var(--btn-a);flex-shrink:0}
.pmh-err{min-height:20px;margin-top:10px;font-size:14px;font-weight:700;color:#DC5046}`;
  document.head.appendChild(s);
})();

// One sheet for every step of the + menu. Returns its number: a slow answer checks pmhIs(n) before drawing over a newer step.
function pmhSheet(title,sub,body){
  let ov=document.getElementById('pmh-sheet');
  if(!ov){
    ov=document.createElement('div');ov.id='pmh-sheet';ov.className='modal-ov';
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('pmh-sheet');});
    for(const t of ['input','change','click'])ov.addEventListener(t,()=>pmhErr(''),true); // correcting something clears the old error (capture: before a button sets a new one)
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="${esc(title)}"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px"><div style="font-size:22px;font-weight:800;min-width:0">${esc(title)}</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('pmh-sheet')">✕</button></div>
    ${sub?`<div class="pmh-sub">${esc(sub)}</div>`:''}<div id="pmh-body">${body}</div></div>`;
  openOv('pmh-sheet');
  return ++PMH.seq;
}
function pmhIs(n){return n===PMH.seq&&pmOn()&&!!document.getElementById('pmh-sheet')?.classList.contains('open');}
function pmhErr(t){const e=document.getElementById('pmh-err');if(e)e.textContent=t||'';return false;}
function pmhBusy(on,label){const b=document.getElementById('pmh-go');if(b){b.disabled=on;b.textContent=label;}}
function pmhVal(id){return (document.getElementById(id)?.value||'').trim();}
function pmhKm(){return Math.min(50,Math.max(5,+PM.pro?.service_radius_km||25));}
function pmhFar(km){return km<1?'Under 1 km away':Math.round(km)+' km away';}
function pmhFirst(name,none){return String(name||'').trim().split(/\s+/)[0]||none;}

// ── The menu ──
function pmhOpen(){
  if(!PM.pro)return toast(PM.failed?'Couldn\u2019t load your Pro profile. Open Profile and tap Try again.':'One moment, your Pro profile is loading.');
  if(PM.pro.status==='suspended')return toast('Your Pro listing is suspended. Contact support@yoodle.ca.');
  const k=(fn,e,t,d)=>`<button type="button" class="pmh-k" onclick="${fn}"><span class="e" aria-hidden="true">${e}</span><span><b>${t}</b><small>${d}</small></span></button>`;
  const n=pmhSheet('What do you need?','Hire a helper or a subcontractor, or offer your own days to other trades.',
    `<div class="pmh-gh">Hire help</div><div id="pmh-now"></div><div id="pmh-subs"></div>${k('pmhDay()','🧰','Day help','Post a one-off job for a helper')}
     <div class="pmh-gh">Offer subcontract work</div>${k('pmhOffer()','👷','Just me or my crew','Offer your days to other trades')}`);
  // Shown only when there's someone nearby; a failed load leaves the row out
  const row=(id,fn,e,t,d,c)=>{const el=document.getElementById(id);if(el&&pmhIs(n)&&c)el.innerHTML=k(fn,e,t,d).replace('</button>',`<span class="n">${c} near you</span></button>`);};
  pmhLoadReady().then(r=>row('pmh-now','pmhReady()','⚡','Available now','Helpers ready today or tomorrow',r.length),()=>{});
  pmhLoadSubs().then(r=>row('pmh-subs','pmhSubs()','👷','Subcontractors','Trades and crews offering their days',r.length),()=>{});
}

// ── Available now ──
async function pmhLoadReady(){
  if(!pmmHasHome())return PMH.ready=[];
  const[rd,hn]=await Promise.all([sb.rpc('get_ready_ids'),
    sb.rpc('get_helpers_near',{user_lat:PM.pro.lat,user_lng:PM.pro.lng,radius_km:pmhKm(),lim:300,exclude_user_id:myProfileId||me.id})]);
  if(rd.error||hn.error)throw rd.error||hn.error;
  const ready=new Map((rd.data||[]).map(r=>[r.profile_id,r]));
  return PMH.ready=(hn.data||[]).filter(h=>ready.has(h.id)&&!hiddenUserIds.has(h.id))
    .map(h=>({...h,today:!!ready.get(h.id).today,tomorrow:!!ready.get(h.id).tomorrow}))
    .sort((a,b)=>(b.today-a.today)||(a.distance_km-b.distance_km));
}
function pmhWhen(h){return h.today&&h.tomorrow?'Ready today and tomorrow':h.today?'Ready today':'Ready tomorrow';}
function pmhRate(h){return +h.helper_rate>0&&h.helper_rate_type&&h.helper_rate_type!=='free'?'$'+Number(h.helper_rate)+(h.helper_rate_type==='hourly'?'/hr':h.helper_rate_type==='daily'?'/day':''):'';}
async function pmhReady(){
  const n=pmhSheet('Available now',`Helpers within ${pmhKm()} km of your business who are ready to work today or tomorrow.`,spin());
  try{await pmhLoadReady();}catch(e){if(pmhIs(n))_pmhRetry('pmhReady()');return;}
  if(!pmhIs(n))return;
  document.getElementById('pmh-body').innerHTML=PMH.ready.map(h=>`<div class="pmh-c"><div class="t"><span>${esc(h.name||'Helper')}</span><span>${esc(pmhRate(h))}</span></div>
      <div class="m">⚡ ${pmhWhen(h)} · ${pmhFar(h.distance_km)}${isIdVerified(h.id)?' · ✓ ID verified':''}</div>
      <div class="m">${esc((h.helper_categories||[]).filter(c=>c&&c!=='Other').slice(0,3).join(' · '))}</div>
      ${h.helper_bio?`<div class="b">${esc(h.helper_bio)}</div>`:''}
      <button class="pf-btn" onclick="pmhTo('ready','${esc(h.id)}')">Message</button></div>`).join('')
    ||`<div class="pmh-none">No one is ready near you right now. Post Day help instead, and helpers nearby can tap I\u2019m Interested.</div><button class="pf-btn" onclick="pmhDay()">Post Day help</button>`;
}
function _pmhRetry(fn){document.getElementById('pmh-body').innerHTML=`<div class="pmh-none">Couldn\u2019t load the list. Check your connection.</div><button class="pf-btn sec" onclick="${fn}">Try again</button>`;}

// ── Subcontractors ──
async function pmhLoadSubs(){
  if(!pmmHasHome())return PMH.subs=[];
  const{data,error}=await sb.rpc('get_subcontract_offers_near',{user_lat:PM.pro.lat,user_lng:PM.pro.lng,radius_km:pmhKm(),lim:200});
  if(error)throw error;
  return PMH.subs=(data||[]).filter(o=>!hiddenUserIds.has(o.profile_id));
}
function pmhMoney(v){return '$'+Number(v).toLocaleString('en-CA',{maximumFractionDigits:2});}
function pmhOfferTitle(o){const l=proTrade(o.trade).label;return o.crew_size>1?`${l}, crew of ${+o.crew_size}`:l;}
function pmhOfferPrice(o){return o.day_rate==null?'Price on request':pmhMoney(o.day_rate)+(o.crew_size>1?(o.rate_basis==='person'?' a day per person':' a day for the crew'):' a day');}
function pmhOfferDays(o){return o.available_from===o.available_to?pmDay(o.available_from):pmDay(o.available_from)+' – '+pmDay(o.available_to);}
async function pmhSubs(){
  PMH.trade=null;
  const n=pmhSheet('Subcontractors',`Trades and crews within ${pmhKm()} km of your business.`,spin());
  try{await pmhLoadSubs();}catch(e){if(pmhIs(n))_pmhRetry('pmhSubs()');return;}
  if(pmhIs(n))pmhSubList(null);
}
function pmhSubList(trade){
  PMH.trade=trade;
  const cnt={};PMH.subs.forEach(o=>cnt[o.trade]=(cnt[o.trade]||0)+1);
  const keys=Object.keys(cnt).sort((a,b)=>proTrade(a).label.localeCompare(proTrade(b).label));
  const chip=(k,t,c)=>`<button type="button" class="jx-chip${PMH.trade===k?' on':''}" onclick="pmhSubList(${k?`'${ysAttr(k)}'`:'null'})">${esc(t)} ${c}</button>`;
  document.getElementById('pmh-body').innerHTML=(keys.length>1?`<div class="jx-chips" style="margin-bottom:14px">${chip(null,'All',PMH.subs.length)}${keys.map(k=>chip(k,proTrade(k).label,cnt[k])).join('')}</div>`:'')
    +(PMH.subs.filter(o=>!trade||o.trade===trade).map(o=>{
      const inc=[o.own_tools&&'Own hand tools',o.own_transport&&'Own transport',o.power_tools&&'Power tools',o.wsib_on_file&&'WSIB clearance',o.insured&&'Liability insurance'].filter(Boolean).join(' · ');
      return `<div class="pmh-c"><div class="t"><span>${esc(proTrade(o.trade).emoji+' '+pmhOfferTitle(o))}</span><span>${esc(pmhOfferPrice(o))}</span></div>
        <div class="m">${esc(o.business_name||o.name||'Pro')} · ${pmhFar(o.distance_km)}${isIdVerified(o.profile_id)?' · ✓ ID verified':''}</div>
        <div class="m">📅 ${esc([pmhOfferDays(o),PM_PAY[o.pay_terms]].filter(Boolean).join(' · '))}</div>
        ${inc?`<div class="m">${inc}</div>`:''}${o.note?`<div class="b">${esc(o.note)}</div>`:''}
        <button class="pf-btn" onclick="pmhTo('sub','${esc(o.id)}')">${o.crew_size>1?'Request this crew':'Request'}</button></div>`;}).join('')
    ||'<div class="pmh-none">No subcontract offers near you right now.</div><button class="pf-btn" onclick="pmhOffer()">Offer my own days</button>');
}

// ── Message a helper or a subcontractor ──
// Is there a chat on this request? No: the connection dropped after the request was saved and before the chat was made. Throws if unknown.
async function pmhHasChat(taskId){
  const pid=myProfileId||me.id;
  const{data,error}=await sb.from('conversations').select('id').eq('task_id',taskId).eq('status','active').or(`poster_id.eq.${pid},applicant_id.eq.${pid}`).limit(1);
  if(error)throw error;
  return !!(data&&data.length);
}
async function pmhTo(kind,id){
  const x=(kind==='sub'?PMH.subs:PMH.ready).find(r=>r.id===id);if(!x)return;
  const uid=kind==='sub'?x.profile_id:x.id,first=pmhFirst(x.name,kind==='sub'?'there':'Helper'),from=PMH.seq;
  if(PMH.sending?.busy&&PMH.sending.uid===uid)return toast('Still sending your message to '+first);
  const[open,mine]=await Promise.all([contactFindOpenRequest(uid),getMyName().catch(()=>null)]);
  if(!pmhIs(from))return; // closed, or another step, meanwhile
  let chat=false;
  if(open){try{chat=await pmhHasChat(open);}catch(e){return pmhIs(from)&&toast('Couldn\u2019t open the chat. Check your connection and try again.');}if(!pmhIs(from))return;}
  if(chat){closeOv('pmh-sheet');toast('You\u2019re already chatting with '+first);return contactOpenExisting(open);}
  const biz=PM.pro.business_name||'',my=pmhFirst(mine,''),hi=`Hi ${first}, ${my?`I\u2019m ${my}${biz?' from '+biz:''}`:biz?'this is '+biz:'hello'}.`;
  const text=kind==='sub'
    ?`${hi} I saw your offer (${pmhOfferTitle(x)}, ${pmhOfferDays(x)}, ${x.day_rate==null?'price on request':pmhOfferPrice(x)}). I\u2019d like to book:\n\nDays: \nSite address: \nStart time: \nScope: \n\n${x.day_rate==null?'What would your price be? ':''}Are you available?`
    :`${hi} I saw you\u2019re ready to work ${x.today?'today':'tomorrow'}. I need a hand with: \n\nWhere: \nPay: \n\nAre you available?`;
  // task / conv: how far sending got, so trying again after a dropped connection carries on instead of asking twice
  PMH.to={uid,first,task:open||null,conv:null,title:kind==='sub'?'Subcontract request: '+pmhOfferTitle(x):'Help request to '+(x.name||'helper'),
    lat:(kind==='sub'?PM.pro.lat:x.last_lat)||0,lng:(kind==='sub'?PM.pro.lng:x.last_lng)||0};
  pmhSheet((kind==='sub'?'Request ':'Message ')+first,kind==='sub'?`${pmhOfferTitle(x)} · ${pmhOfferDays(x)} · ${pmhOfferPrice(x)}`:`${pmhWhen(x)} · ${pmhFar(x.distance_km)}`,
    `<div class="pmh-f"><label class="form-lbl" for="pmh-msg">Your message</label><textarea class="form-ta" id="pmh-msg" maxlength="1000" rows="9">${esc(text)}</textarea></div>
     <button class="pf-btn" id="pmh-go" onclick="pmhSend()">Send</button><button class="pf-btn sec" onclick="${kind==='sub'?'pmhSubs()':'pmhReady()'}">Back to the list</button><div class="pmh-err" id="pmh-err" role="alert"></div>`);
}
async function pmhSend(){
  const r=PMH.to,msg=pmhVal('pmh-msg'),pid=myProfileId||me?.id;if(!r||!pid||r.busy)return;
  if(msg.length<10)return pmhErr('Add a short message about the job.');
  if(hasOutsideLink(msg))return pmhErr('Messages can only include links to yoodle.ca.');
  pmhErr('');pmhBusy(true,'Sending…');r.busy=true;PMH.sending=r;
  const n=PMH.seq,here=()=>n===PMH.seq; // another step may be on the sheet by the time this is done: leave that one alone
  const fail=t=>{r.busy=false;if(here()){pmhBusy(false,'Send');pmhErr(t);}if(!pmhIs(n))toast(`❌ Your message to ${r.first} wasn\u2019t sent. Tap + to try again.`);};
  try{
    if(!r.task){
      const{data,error}=await sb.from('tasks').insert({poster_id:pid,doer_id:r.uid,title:r.title,description:msg,price:0,category:'Other',type:'help_offer',status:'claimed',
        lat:r.lat,lng:r.lng,address:'',expires_at:new Date(Date.now()+90*864e5).toISOString()}).select('id').single();
      if(error){
        const old=error.message==='YOODLE_ALREADY_CONTACTED'&&error.details;
        if(old&&!(await pmhHasChat(old)))r.task=old; // an earlier try got this far: carry on from there
        else if(old){r.busy=false;if(!here())return toast('You\u2019re already chatting with '+r.first);closeOv('pmh-sheet');toast('You\u2019re already chatting with '+r.first);return contactOpenExisting(old);}
        else if(error.message==='YOODLE_CONTACT_LIMIT')return fail(contactLimitText(error));
        else return fail(/words/i.test(error.message)?'Your message contains words that aren\u2019t allowed on Yoodle.':/suspend/i.test(error.message)?'Your account is suspended.'
          :/test accounts/i.test(error.message)?'Test accounts can only work with other test accounts.':'Couldn\u2019t send. Please try again.');
      }
      else r.task=data.id;
    }
    if(!r.conv){
      const{data,error}=await sb.rpc('create_conversation',{p_task_id:r.task,p_poster_id:pid,p_applicant_id:r.uid});
      if(error||!data)return fail('Couldn\u2019t start the chat. Please try again.');
      r.conv=data;
    }
    const{error}=await sb.from('messages').insert({conversation_id:r.conv,task_id:r.task,sender_id:pid,receiver_id:r.uid,body:msg});
    if(error)return fail(/words/i.test(error.message)?'Your message contains words that aren\u2019t allowed on Yoodle.':'Your message didn\u2019t send. Please try again.');
  }catch(e){console.warn('[pro hire]',e);return fail('Couldn\u2019t send. Check your connection and try again.');}
  r.busy=false;if(PMH.to===r)PMH.to=null;if(here())closeOv('pmh-sheet');
  if(!pushAsk('contact','Message sent to '+r.first,r.conv))toast(`✅ Message sent to ${r.first}. Their reply shows in Messages.`); // js/push-ask.js
  tabDirty();
}

// ── Day help ──
const pmhAddr=makeAddrSearch({sugId:'pmh-sugg',statusId:'pmh-locst',pickFn:'pmhPick',noResults:'No addresses found. Try the street name and city.',format:jobAddrFormat});
function pmhDay(){
  PMH.loc=null;
  const cats=PMH_CATS.map(n=>ysCats.find(c=>c.name===n)).filter(Boolean);
  pmhSheet('Day help','Shows on the Yoodle map for up to 2 weeks. Helpers tap I\u2019m Interested and you pick one.',
    `<div class="pmh-f"><label class="form-lbl" for="pmh-title">What\u2019s the job?</label><input class="form-inp" id="pmh-title" maxlength="80" placeholder="e.g. Helper for a bathroom demo"></div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-when">When</label><input class="form-inp" id="pmh-when" maxlength="60" placeholder="e.g. Saturday, 8 am to 4 pm"></div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-desc">Details</label><textarea class="form-ta" id="pmh-desc" maxlength="1000" rows="4" placeholder="What the helper will do and what to bring"></textarea></div>
     <div class="pmh-2"><div><label class="form-lbl" for="pmh-pay">Pay for the day ($)</label><input class="form-inp" id="pmh-pay" type="number" inputmode="numeric" min="1" max="10000" step="1" placeholder="150"></div>
       <div><label class="form-lbl" for="pmh-cat">Category</label><select class="form-inp" id="pmh-cat">${(cats.length?cats:PMH_CATS.map(name=>({name}))).map(c=>`<option value="${esc(c.name)}">${esc((c.emoji?c.emoji+' ':'')+c.name)}</option>`).join('')}</select></div></div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-loc">Job site address</label>
       <div style="position:relative"><input class="form-inp" id="pmh-loc" autocomplete="off" placeholder="Start typing the street…" oninput="pmhLocInput(this.value)" onblur="setTimeout(()=>closeOv('pmh-sugg'),200)"><div class="loc-suggestions" id="pmh-sugg"></div></div>
       <div class="loc-status" id="pmh-locst">Pick the address from the suggestions. The pin shows near it, not on it.</div>
       ${pmmHasHome()&&PM.pro.address?'<button type="button" class="jx-chip" onclick="pmhBiz()">Use my business address</button>':''}</div>
     <div class="pmh-f"><div class="form-lbl">How long should it stay up?</div><div id="pmh-exp"></div></div>
     <button class="pf-btn" id="pmh-go" onclick="pmhPost()">Post</button><div class="pmh-err" id="pmh-err" role="alert"></div>`);
  jobExpiryRender('pmh-exp');
}
function pmhLocInput(v){PMH.loc=null;const s=document.getElementById('pmh-locst');s.textContent=v.trim().length>=3?'Searching…':'';s.className='loc-status loading';pmhAddr.input(v);}
function _pmhSetLoc(l){PMH.loc=l;document.getElementById('pmh-loc').value=l.address;const s=document.getElementById('pmh-locst');s.textContent='✓ '+l.address;s.className='loc-status verified';closeOv('pmh-sugg');}
function pmhPick(i){
  const it=pmhAddr.item(i);if(!it)return;
  const a=it.address||{};
  if(!(a.road||a.pedestrian||a.footway||a.path)){PMH.loc=null;closeOv('pmh-sugg');const s=document.getElementById('pmh-locst');s.textContent='That\u2019s a whole area. Please pick a street.';s.className='loc-status manual';return;}
  _pmhSetLoc({address:jobAddrText(it),lat:+it.lat,lng:+it.lon});
}
function pmhBiz(){_pmhSetLoc({address:PM.pro.address,lat:+PM.pro.lat,lng:+PM.pro.lng});}
// The first thing wrong with a Day help post, or ''. Pure: unit tested.
function pmhDayError(d){
  return d.title.length<3?'Add a short title for the job.':d.desc.length<5?'Add a few details about the job.':!(d.pay>=1&&d.pay<=10000)?'Add the pay for the day, from $1 to $10,000.'
    :!d.loc?'Pick the job site address from the suggestions.':!d.until?'Pick the last day for your post.':'';
}
async function pmhPost(){
  if(!sb||!me)return;
  const when=pmhVal('pmh-when'),d={title:pmhVal('pmh-title'),desc:pmhVal('pmh-desc'),pay:Math.round(+pmhVal('pmh-pay')),loc:PMH.loc,until:jobExpiryValue('pmh-exp')};
  const bad=pmhDayError(d);if(bad)return pmhErr(bad);
  pmhErr('');pmhBusy(true,'Posting…');
  const n=PMH.seq;
  const{error}=await sb.from('tasks').insert({poster_id:myProfileId||me.id,title:d.title,description:when?`📅 ${when}\n\n${d.desc}`:d.desc,price:d.pay,category:pmhVal('pmh-cat')||'General Labour',
    address:d.loc.address,lat:d.loc.lat,lng:d.loc.lng,location_verified:false,status:'open',show_on_map:true,hire_kind:'day_help',...jobExpiryFields(d.until,jobExpiryPicked('pmh-exp'))});
  if(error){
    const m=error.message||'';
    if(n===PMH.seq){pmhBusy(false,'Post');pmhErr(/10 open posts/i.test(m)?'You have 10 open posts. Close or cancel one first.':/words/i.test(m)?'Your post contains words that aren\u2019t allowed on Yoodle.'
      :/suspend/i.test(m)?'Your account is suspended.':/Pro accounts/i.test(m)?'Only Pro accounts can post this.':'Couldn\u2019t post. Please try again.');}
    return;
  }
  _pmhDone(n);
  if(!pushAsk('post',`Posted until ${jobExpiryShort(d.until)}`))toast('🎉 Posted! It stays up until '+jobExpiryShort(d.until)+'.'); // js/push-ask.js
}
function _pmhDone(n){tabDirty('myjobs');if(n===PMH.seq){closeOv('pmh-sheet');nav('myjobs');}}

// ── Offer my days (new, or Edit from Activity) ──
function pmhYmd(days){const d=new Date();d.setDate(d.getDate()+days);return pmYmd(d);}
// Trades I may offer: my own, then every trade that doesn't need a licence (the database checks the same)
function pmhTrades(own,all){return own.concat(Object.keys(all||{}).filter(k=>!own.includes(k)&&!all[k].lic).sort((a,b)=>all[a].label.localeCompare(all[b].label)));}
// Why other pros can't see my offers right now, or ''. Same rules as get_subcontract_offers_near(). Pure: unit tested.
function pmhUnseen(p,now){
  return p.status==='pending'?'Other pros see your offers once your Pro profile is approved.':p.visible===false?'Your Pro listing is paused, so other pros can\u2019t see your offers. Resume it in Profile.'
    :!p.expires_at||Date.parse(p.expires_at)<=now?'Your Pro listing has expired, so other pros can\u2019t see your offers. Renew it in Profile.'
    :p.lat==null||p.lng==null?'Add your business address on the Yoodle Pros website so other pros can see your offers.':'';
}
// First day to show when editing: an offer that has already started now starts today (the database refuses past days). Pure: unit tested.
function pmhOfferFrom(o,today){return o.available_from<today?today:o.available_from;}
function pmhOffer(id){
  const o=id?PMH.offers.find(x=>x.id===id):null,own=PM.pro?.trades||[];
  if(id&&!o)return;
  if(!own.length)return toast('Add your trade on the Yoodle Pros website first.');
  PMH.offer=o?o.id:null;
  const trades=pmhTrades(own,PRO_TRADES),cur=o?o.trade:own[0];if(!trades.includes(cur))trades.unshift(cur);
  const opt=(v,t,sel)=>`<option value="${esc(v)}"${sel?' selected':''}>${esc(t)}</option>`,crew=o?Math.max(1,+o.crew_size):1,ask=!!o&&o.day_rate==null;
  const chk=(k,t,on)=>`<label class="pmh-chk"><input type="checkbox" id="pmh-${k}"${on?' checked':''}>${t}</label>`;
  const began=!!o&&o.available_from<pmhYmd(0),unseen=pmhUnseen(PM.pro,Date.now());
  const date=(k,t,v)=>`<div><label class="form-lbl" for="pmh-${k}">${t}</label><input class="form-inp" type="date" id="pmh-${k}" min="${pmhYmd(0)}" max="${pmhYmd(PMH_DAYS)}" value="${esc(v)}"></div>`;
  pmhSheet(o?'Edit your offer':'Offer my days','Pros near you see this and send you a request. It never shows on the regular Yoodle map.',
    `<div class="pmh-f"><label class="form-lbl" for="pmh-trade">Trade</label><select class="form-inp" id="pmh-trade">${trades.map(k=>opt(k,proTrade(k).emoji+' '+proTrade(k).label+(own.includes(k)?' (your trade)':''),k===cur)).join('')}</select></div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-crew">How many people?</label><select class="form-inp" id="pmh-crew" onchange="pmhOfferPaint()">${Array.from({length:20},(_,i)=>opt(i+1,i?`${i+1} people, including me`:'Just me',i+1===crew)).join('')}</select></div>
     <div class="pmh-2">${date('from','Available from',o?pmhOfferFrom(o,pmhYmd(0)):pmhYmd(1))}${date('to','Until',o?o.available_to:pmhYmd(1))}</div>
     ${began?'<div class="pmh-sub" style="margin:0 0 14px">This offer has already started, so its first day is now today.</div>':''}
     ${chk('ask','Price on request',ask)}
     <div class="pmh-2" id="pmh-price"><div><label class="form-lbl" for="pmh-rate">Day rate ($)</label><input class="form-inp" id="pmh-rate" type="number" inputmode="decimal" min="1" max="50000" step="1" placeholder="600" value="${o&&o.day_rate!=null?+o.day_rate:''}"></div>
       <div id="pmh-basisf"><label class="form-lbl" for="pmh-basis">Rate is for</label><select class="form-inp" id="pmh-basis">${opt('crew','The whole crew',o?.rate_basis!=='person')}${opt('person','Each person',crew>1&&o?.rate_basis==='person')}</select></div></div>
     <div class="pmh-sub" style="margin:0 0 14px">Labour only, plus HST, for an 8-hour day.</div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-terms">Payment terms</label><select class="form-inp" id="pmh-terms">${Object.keys(PM_PAY).map(k=>opt(k,PM_PAY[k],k===(o?o.pay_terms:'net7'))).join('')}</select></div>
     <div class="pmh-f"><div class="form-lbl">Included</div>${chk('tools','Own hand tools',o?o.own_tools:true)}${chk('trans','Own transport',o?o.own_transport:true)}${chk('power','Power tools or equipment',!!o?.power_tools)}</div>
     <div class="pmh-f"><div class="form-lbl">On file</div>${chk('wsib','WSIB clearance certificate',!!o?.wsib_on_file)}${chk('ins','Liability insurance',!!o?.insured)}</div>
     <div class="pmh-f"><label class="form-lbl" for="pmh-note">Anything else? (optional)</label><textarea class="form-ta" id="pmh-note" maxlength="300" rows="3">${esc(o?.note||'')}</textarea></div>
     ${unseen?`<div class="pmh-sub" style="margin:0 0 12px">${unseen}</div>`:''}
     <button class="pf-btn" id="pmh-go" onclick="pmhSaveOffer()">${o?'Save changes':'Post offer'}</button><div class="pmh-err" id="pmh-err" role="alert"></div>`);
  document.getElementById('pmh-ask').onchange=pmhOfferPaint;
  document.getElementById('pmh-from').onchange=()=>{const a=pmhVal('pmh-from'),z=document.getElementById('pmh-to');if(a&&z.value<a)z.value=a;};
  pmhOfferPaint();
}
function pmhOfferPaint(){
  document.getElementById('pmh-price').style.display=document.getElementById('pmh-ask').checked?'none':'';
  document.getElementById('pmh-basisf').style.display=+pmhVal('pmh-crew')>1?'':'none';
}
// The first thing wrong with an offer, or ''. iPhones ignore min / max on dates. Pure: unit tested.
function pmhOfferError(o,today,last){
  return !o.from||!o.to?'Pick your available dates.':o.from<today?'The first day can\u2019t be in the past.':o.to<o.from?'The last day must be on or after the first day.'
    :o.to>last?`You can offer days up to ${PMH_DAYS} days ahead.`:!o.ask&&!(o.rate>0&&o.rate<=50000)?'Enter your day rate, or choose Price on request.':'';
}
async function pmhSaveOffer(){
  if(!sb||!me)return;
  const on=k=>document.getElementById('pmh-'+k).checked,crew=+pmhVal('pmh-crew')||1,id=PMH.offer,n=PMH.seq,label=id?'Save changes':'Post offer';
  const o={from:pmhVal('pmh-from'),to:pmhVal('pmh-to'),ask:on('ask'),rate:+pmhVal('pmh-rate')};
  const bad=pmhOfferError(o,pmhYmd(0),pmhYmd(PMH_DAYS));if(bad)return pmhErr(bad);
  pmhErr('');pmhBusy(true,'Saving…');
  const{error}=await sb.rpc('save_my_subcontract_offer',{p_id:id,p_kind:crew>1?'crew':'solo',p_crew_size:crew,p_from:o.from,p_to:o.to,
    p_day_rate:o.ask?null:Math.round(o.rate*100)/100,p_rate_basis:crew>1?pmhVal('pmh-basis'):'person',p_own_tools:on('tools'),p_own_transport:on('trans'),p_power_tools:on('power'),
    p_pay_terms:pmhVal('pmh-terms'),p_wsib:on('wsib'),p_insured:on('ins'),p_note:pmhVal('pmh-note')||null,p_trade:pmhVal('pmh-trade')});
  if(error){
    const m=error.message||'';
    if(n===PMH.seq){pmhBusy(false,label);pmhErr(/words/i.test(m)?'Your note contains words that aren\u2019t allowed on Yoodle.':/10 open/i.test(m)?'You have 10 open posts. Close or cancel one first.'
      :/suspend/i.test(m)?'Your Pro listing is suspended. Contact support@yoodle.ca.':/dates/i.test(m)?`Pick dates from today up to ${PMH_DAYS} days ahead.`
      :/licensed trade/i.test(m)?'That trade needs a licence. Only pros in that trade can offer it.':/not found/i.test(m)?'This offer is no longer open.':'Couldn\u2019t save. Please try again.');}
    return;
  }
  const unseen=PM.pro?pmhUnseen(PM.pro,Date.now()):'';
  toast(unseen?'✅ Offer saved. '+unseen:id?'✅ Offer updated':'✅ Offer posted. Pros near you can see it.');_pmhDone(n);
}
