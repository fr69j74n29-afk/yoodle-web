// Pro mode (29 Dec 2026): members with a Yoodle Pros profile can switch Yoodle to the Pro look with a toggle on Profile.
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix pm.
//
//  * On yoodle.ca and in the apps (Rhea, 29 Dec 2026). pro.yoodle.ca stays as it is, with the same account and data.
//  * The toggle shows to every member. Without a pro_profiles row it opens a prompt (pmNoPro) and stays off. Website: Continue goes
//    to pro.yoodle.ca. Apps: the prompt only says there's no Pro account: no Pro sign-up, plan, price or link in the apps
//    (Pro plans are paid on the website; Apple 3.1.1; Roman, decision 1, 4 Dec 2026).
//  * Here: the toggle, colours, Pro Profile, Pro Activity (js/my-jobs.js asks pmOn()). The map: js/pro-map.js. The + menu:
//    js/pro-hire.js. Messages are the same in both modes.
//  * The choice is kept on this device, per account (yoodle-pro-mode = the account's id).

const PM_KEY='yoodle-pro-mode';
const PM_TERMS='pro-2026-10'; // same constant as upsert_my_pro_profile() and pro.yoodle.ca
const PM_PAY={on_completion:'Pay when done',net7:'Pay in 7 days',net14:'Pay in 14 days'};
const PM_KM=[10,25,50,100];
let PM_AT=0, PM_SEQ=0; // when my Pro rows were last asked for; only the newest answer counts
let PM={owner:null,pro:null,cred:null,failed:false}; // the signed-in member's own Pro rows

(function(){
  const s=document.createElement('style');
  s.textContent=`
.pm-tag{display:none}
body.pro-mode{
  --purple:#C4560B;--lime:#C4560B;--pink:#C4560B;--teal:#1F8E5A;--orange:#EA6A12;--yellow:#9A6A12;
  --btn-a:#EA6A12;--btn-b:#C4560B;--btn-lime:#C4560B;
  --bg:#F5F7F9;--surface:#FFFFFF;--surface2:#EDF1F4;--x-bg:#E1E7EC;
  --border:#E1E7EC;--text:#0F2A3D;--muted:#5F7280;--text2:#4A5F6E;
}
body.pro-mode.theme-sage-dark{
  --purple:#FF9A4D;--lime:#FF9A4D;--pink:#FF9A4D;--teal:#4CC38A;--yellow:#F0CF5A;
  --bg:#0B141B;--surface:#121E27;--surface2:#1A2833;--x-bg:#33454F;
  --border:#263643;--text:#F1F4F6;--muted:#93A5B2;--text2:#C7D1D9;
}
body.pro-mode .top-bar,body.pro-mode.theme-sage-dark .top-bar{background:#000;border-bottom-color:#000}
body.pro-mode .top-wm{display:flex;align-items:center;color:#fff}
body.pro-mode .top-wm span:not(.pm-tag){color:#fff}
body.pro-mode .pm-tag{display:inline-block;margin-left:9px;padding:4px 8px;border-radius:7px;background:#C4560B;color:#fff;font:800 12px/1.2 'Nunito',sans-serif;letter-spacing:.6px;text-transform:uppercase}
body.pro-mode:not(.theme-sage-dark) .nav-i.active{color:#C4560B}
body.pro-mode .bottom-nav{background:#fff}
body.pro-mode.theme-sage-dark .bottom-nav{background:#0E1820}
body.pro-mode .job-card::before{background:var(--orange)}
body.pro-mode #helper-status-block,body.pro-mode #rtw-block,body.pro-mode #sv-list,body.pro-mode #vw-btn{display:none!important}
#pm-switch,#pm-card{margin-bottom:12px}
#pm-switch:empty,#pm-card:empty{display:none}
.pm-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.pm-pill{padding:4px 10px;border-radius:99px;font-size:12.5px;font-weight:800;background:var(--surface2);color:var(--text2)}
.pm-pill.ok{background:rgba(31,142,90,.13);color:var(--teal)}
.pm-pill.bad{background:rgba(220,80,70,.12);color:#DC5046}
.pm-kv{margin:14px 0 0;border-top:1px solid var(--border)}
.pm-kv div{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--border);font-size:14px}
.pm-kv dt{color:var(--muted);font-weight:700;flex-shrink:0}
.pm-kv dd{margin:0;font-weight:800;color:var(--text);text-align:right;min-width:0;overflow-wrap:anywhere}
.pm-bio{margin-top:12px;font-size:14px;line-height:1.5;color:var(--text2);white-space:pre-wrap;overflow-wrap:anywhere}
.pm-f{margin-bottom:14px}
#pm-err{min-height:20px;margin-top:10px;font-size:14px;font-weight:700;color:#DC5046}`;
  document.head.appendChild(s);
})();

function pmOn(){return document.body.classList.contains('pro-mode');}

// Turns the look on or off. Activity shows different cards in each mode, so its saved list is dropped; seq+1 also drops
// a load that is still running for the other mode (js/core-state.js).
function pmApply(on,noLoad){
  if(pmOn()===!!on)return;
  document.body.classList.toggle('pro-mode',!!on);
  _syncStatusBar(_curTheme()); // the Pro top bar is black: light clock and battery
  const c=tabCache.myjobs,g=document.getElementById('my-grid');
  c.at=0;c.owner=null;c.seq=(c.seq||0)+1;
  if(g){g._tabHtml=null;g.innerHTML='';}
  if(on)browseMode='map';else pmmLeave(); // no list in Pro mode
  if(PM.pro&&on)pmmEnter();
  if(!noLoad&&me)loadJobs(); // the other mode's pins
  if(!noLoad&&me&&document.getElementById('app-myjobs')?.classList.contains('active'))loadMyJobs();
}
function pmSaved(){try{return !!me&&localStorage.getItem(PM_KEY)===me.id;}catch(e){return false;}}
function pmSave(on){try{if(on)localStorage.setItem(PM_KEY,me.id);else localStorage.removeItem(PM_KEY);}catch(e){}}

// Start of showApp(): the saved choice straight away, so a pro doesn't see the regular colours first
function pmEarly(){PMM.started=Date.now();PMM.want=null;if(pmSaved()!==pmOn())pmApply(pmSaved(),true);}
// Signed out: regular colours, nothing of this account's left. The choice stays saved for this account.
function pmReset(){PM={owner:null,pro:null,cred:null,failed:false};pmApply(false,true);pmRender();}

// My own Pro rows (row level security: own rows only). Throws if either can't be read.
async function pmFetch(uid){
  const[p,c]=await Promise.all([
    sb.from('pro_profiles').select('*').eq('profile_id',uid).maybeSingle(),
    sb.from('pro_credentials').select('*').eq('profile_id',uid).maybeSingle()
  ]);
  if(p.error||c.error)throw p.error||c.error;
  return{pro:p.data||null,cred:c.data||null};
}
async function pmLoad(){
  if(!sb||!me)return;
  const uid=me.id,seq=++PM_SEQ;PM_AT=Date.now();
  try{
    const trades=PRO_TRADES?null:sb.from('pro_trades').select('key,label,emoji,licence_required');
    const[r,tr]=await Promise.all([pmFetch(uid),trades]);
    if(me?.id!==uid||seq!==PM_SEQ)return; // signed out, another account, or a newer load meanwhile
    if(!PRO_TRADES&&tr&&tr.data){PRO_TRADES={};tr.data.forEach(t=>PRO_TRADES[t.key]={emoji:t.emoji||'🔧',label:t.label,lic:!!t.licence_required});}
    PM={owner:uid,pro:r.pro,cred:r.cred,failed:false};
    if(!r.pro){pmSave(false);pmApply(false);} // the Pro profile was deleted
    else if(pmOn()){pmmEnter();loadJobs();}
  }catch(e){
    console.warn('[pro mode]',e);
    if(me?.id!==uid||seq!==PM_SEQ)return;
    if(PM.owner!==uid)PM={owner:uid,pro:null,cred:null,failed:true}; // offline: keep the look, offer Try again
  }
  pmRender();pmmChip();
}

// Something may have been changed on pro.yoodle.ca (terms, address, a new account): called when Profile opens and when the page is
// looked at again. Not while the first load hasn't finished.
function pmRefresh(){if(sb&&me&&PM.owner===me.id&&Date.now()-PM_AT>5000)return pmLoad();}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&(pmOn()||document.getElementById('app-profile')?.classList.contains('active')))pmRefresh();});

// The regular Post a Job form was asked for (a draft written before signing in, a Yoodi draft, an email link): regular jobs belong
// to regular Yoodle and don't show in Pro Activity, so Pro mode goes off. Called by nav() before the form opens.
function pmLeaveToPost(){pmSave(false);pmApply(false);pmRender();toast('Pro mode is off, so you can post a regular job');}

async function pmToggle(on){
  if(on&&!PM.pro){ // look again first: they may have just made a Pro account on pro.yoodle.ca
    const uid=me?.id,box=document.getElementById('pm-toggle');if(!uid)return;
    PM_SEQ++; // a load that is still running must not undo this
    if(box)box.disabled=true;
    let r=null;try{r=await pmFetch(uid);}catch(e){console.warn('[pro mode]',e);}
    if(me?.id!==uid)return; // signed out meanwhile
    if(!r||!r.pro){pmRender();return r?pmNoPro():toast('Couldn\u2019t check for a Pro account. Check your connection and try again.');}
    PM={owner:uid,pro:r.pro,cred:r.cred,failed:false};
  }
  pmSave(on);pmApply(on);pmRender();
  toast(on?'Pro mode is on':'Back to regular Yoodle');
}

// No Pro account yet: what it is and where to make one
function pmNoPro(){
  let ov=document.getElementById('pm-nopro');
  if(!ov){
    ov=document.createElement('div');ov.id='pm-nopro';ov.className='modal-ov';
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('pm-nopro');});
    document.body.appendChild(ov);
  }
  const app=_appGuestCtx(),title=app?'No Pro account on this login':'Create a Pro account';
  ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="${title}"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px"><div style="font-size:22px;font-weight:900">${title}</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('pm-nopro')">✕</button></div>
    <div class="pf-d" style="font-size:15px;line-height:1.5;margin-bottom:16px">${app
      ?'Pro mode is for tradespeople who already have a Yoodle Pros account. If you have one, sign in to Yoodle with the same email.'
      :'Pro mode is for tradespeople with a Yoodle Pros account, and you don\u2019t have one yet. You\u2019ll leave <b>yoodle.ca</b> and set it up on <b>pro.yoodle.ca</b>. Sign in there with the same email you use here, then come back and turn on Pro mode.'}</div>
    ${app?`<button class="pf-btn" onclick="closeOv('pm-nopro')">OK</button>`
      :`<button class="pf-btn" onclick="closeOv('pm-nopro');toast('Opening Yoodle Pros…');fsBecomePro()">Continue to Yoodle Pros</button><button class="pf-btn sec" onclick="closeOv('pm-nopro')">Not now</button>`}
  </div>`;
  openOv('pm-nopro');
}

// What the status line under the business name says. Pure: unit tested.
function pmStatus(p,hasLic,now){
  if(p.status==='suspended')return{listing:'Suspended',note:'Your Pro listing is hidden. Contact support@yoodle.ca.'};
  if(p.visible===false)return{listing:'Paused',note:'Your listing is paused. Homeowners can\u2019t see your pin.'};
  if(!p.expires_at||Date.parse(p.expires_at)<=now)return{listing:'Expired',note:'Your listing has expired. Edit your details and save to renew it.'};
  const until='Live until '+new Date(p.expires_at).toLocaleDateString('en-CA',{month:'short',day:'numeric',year:'numeric'});
  if(p.status!=='approved')return{listing:'Waiting for approval',note:'We\u2019re checking your profile. Homeowners see your pin once it\u2019s approved.'};
  if(p.licence_verified_at)return{listing:until,note:'Homeowners see your Pro pin with the Verified licence badge.'};
  return{listing:until,note:hasLic?'Homeowners can see your Pro pin. We\u2019re checking your licence.':'Homeowners can see your Pro pin.'};
}

function pmRender(){
  const sw=document.getElementById('pm-switch'),card=document.getElementById('pm-card');
  if(!sw||!card)return;
  const mine=!!me&&PM.owner===me.id,p=mine?PM.pro:null,on=pmOn();
  if(!mine&&!on){sw.innerHTML='';card.innerHTML='';return;} // signed out, or not loaded yet
  sw.innerHTML=`<div class="pf-card"><div class="pf-row" style="align-items:center"><div class="pf-ic" aria-hidden="true">🛠️</div>
    <div style="flex:1;min-width:0"><div class="pf-t">Pro mode</div><div class="pf-d">${on?'You\u2019re using Yoodle as a Pro.':p?'Switch to your Yoodle Pros account.':'For tradespeople with a Yoodle Pros account.'}</div></div>
    <label class="sw" aria-label="Pro mode"><input type="checkbox" id="pm-toggle"${on?' checked':''} onchange="pmToggle(this.checked)"><span></span></label></div></div>`;
  if(!on){card.innerHTML='';return;}
  if(!p){
    card.innerHTML=mine&&PM.failed
      ?`<div class="pf-card"><div class="pf-t">Couldn\u2019t load your Pro profile</div><div class="pf-d">Check your connection and try again.</div><button class="pf-btn sec" onclick="pmLoad()">Try again</button></div>`
      :`<div class="pf-card">${spin()}</div>`;
    return;
  }
  const lic=!!PM.cred?.licence_number,st=pmStatus(p,lic,Date.now()),susp=p.status==='suspended',paused=p.visible===false;
  card.innerHTML=`<div class="pf-card">
    <div class="pf-t" style="font-size:18px">${esc(p.business_name||'Your business')}</div>
    <div class="pf-d">${esc(proTradesText(p.trades))}</div>
    <div class="pm-pills">${susp?'<span class="pm-pill bad">Listing suspended</span>':''}<span class="pm-pill${p.licence_verified_at?' ok':''}">${p.licence_verified_at?'✓ Verified licence':lic?'Licence check pending':'No licence added'}</span></div>
    <div class="pf-d" style="margin-top:10px">${esc(st.note)}</div>
    ${p.bio?`<div class="pm-bio">${esc(p.bio)}</div>`:''}
    <dl class="pm-kv">
      <div><dt>Listing</dt><dd>${esc(st.listing)}</dd></div>
      <div><dt>Business address</dt><dd>${esc(p.address||'Not added')}</dd></div>
      <div><dt>Travels up to</dt><dd>${+p.service_radius_km||25} km</dd></div>
    </dl>
    ${susp?'':`<button class="pf-btn" onclick="pmOpenEdit()">Edit Pro details</button>
    <button class="pf-btn sec" onclick="${paused?'pmSetListing(this,true)':`tapConfirm(this,'Tap again to pause',()=>pmSetListing(this,false))`}">${paused?'Resume my listing':'Pause my listing'}</button>`}
  </div>`;
}

async function pmSetListing(btn,visible){
  if(!sb||!me)return;
  btn.disabled=true;
  const{error}=await sb.rpc('set_my_pro_listing',{p_visible:visible});
  if(error){btn.disabled=false;return toast('❌ Couldn\u2019t update your listing. Please try again.');}
  toast(visible?'Your Pro listing is live again':'Pro listing paused');
  await pmLoad();
}

// ── Edit: business name, about, travel distance ──
// Trade, address, licence, insurance, phone and website are still changed on the Yoodle Pros website.
async function pmOpenEdit(){
  if(!PM.pro)return;
  if(PM.pro.pro_terms_version!==PM_TERMS)await pmLoad(); // accepted on the website just now?
  const p=PM.pro;if(!p)return;
  if(p.pro_terms_version!==PM_TERMS)return toast('The Yoodle Pro Terms have changed. Please accept them on the Yoodle Pros website first.');
  let ov=document.getElementById('pm-edit');
  if(!ov){
    ov=document.createElement('div');ov.id='pm-edit';ov.className='modal-ov';
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('pm-edit');});
    document.body.appendChild(ov);
  }
  const km=+p.service_radius_km||25,kms=[...new Set([...PM_KM,km])].sort((a,b)=>a-b);
  ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="Edit Pro details"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px"><div style="font-size:22px;font-weight:800">Edit Pro details</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('pm-edit')">✕</button></div>
    <div class="pm-f"><label class="form-lbl" for="pm-biz">Business name</label><input class="form-inp" id="pm-biz" maxlength="80" autocomplete="organization" value="${esc(p.business_name||'')}"></div>
    <div class="pm-f"><label class="form-lbl" for="pm-bio">About your work</label><textarea class="form-ta" id="pm-bio" maxlength="500" rows="5">${esc(p.bio||'')}</textarea></div>
    <div class="pm-f"><label class="form-lbl" for="pm-km">How far will you travel?</label><select class="form-inp" id="pm-km">${kms.map(k=>`<option value="${k}"${k===km?' selected':''}>Up to ${k} km</option>`).join('')}</select></div>
    <button class="pf-btn" id="pm-go" onclick="pmSaveEdit()">Save changes</button>
    <div id="pm-err" role="alert"></div></div>`;
  openOv('pm-edit');
}

// upsert_my_pro_profile() replaces the WHOLE listing and the licence / insurance row, so everything not edited here is read
// again just before saving and sent back unchanged (it may have been changed on the website meanwhile). Pure: unit tested.
function pmSaveArgs(pro,cred,edit){
  const c=cred||{};
  return{p_trades:pro.trades,p_business_name:edit.name,p_radius:edit.km,p_address:pro.address,p_lat:pro.lat,p_lng:pro.lng,p_bio:edit.bio||null,
    p_licence_type:c.licence_type||null,p_licence_body:c.licence_body||null,p_licence_number:c.licence_number||null,
    p_insurer:c.insurer||null,p_insurance_expires:c.insurance_expires||null,p_terms_version:pro.pro_terms_version};
}
async function pmSaveEdit(){
  if(!sb||!me)return;
  const err=document.getElementById('pm-err'),btn=document.getElementById('pm-go'),uid=me.id;
  const edit={name:document.getElementById('pm-biz').value.trim(),bio:document.getElementById('pm-bio').value.trim(),km:+document.getElementById('pm-km').value};
  err.textContent='';
  if(edit.name.length<2){err.textContent='Please add your business name.';return;}
  btn.disabled=true;btn.textContent='Saving…';
  const fail=t=>{btn.disabled=false;btn.textContent='Save changes';err.textContent=t;};
  let now;
  try{now=await pmFetch(uid);}catch(e){return fail('Couldn\u2019t save. Check your connection and try again.');}
  if(me?.id!==uid)return;
  if(!now.pro)return fail('Your Pro profile no longer exists.');
  const{error}=await sb.rpc('upsert_my_pro_profile',pmSaveArgs(now.pro,now.cred,edit));
  if(error)return fail(/suspended/i.test(error.message)?'Your account is suspended.':/words/i.test(error.message)?'Your profile contains words that aren\u2019t allowed on Yoodle.'
    :/terms/i.test(error.message)?'Please accept the new Yoodle Pro Terms on the Yoodle Pros website first.':'Couldn\u2019t save your details. Please try again.');
  let msg='Saved';
  if(now.pro.visible===false){ // saving always puts the listing back on the map: pause it again
    const r=await sb.rpc('set_my_pro_listing',{p_visible:false});
    msg=r.error?'Saved, but your listing is live again. Pause it on your Profile.':'Saved. Your listing is still paused.';
  }
  closeOv('pm-edit');toast(msg);
  await pmLoad();
}

// ── Activity: my subcontract offers, as cards for js/my-jobs.js (posting and editing: js/pro-hire.js) ──
function pmYmd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function pmDay(s){const[y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('en-CA',{month:'short',day:'numeric'});}
async function pmOffers(){
  const{data,error}=await sb.from('subcontract_offers').select('*').eq('profile_id',me.id).eq('status','open')
    .gte('available_to',pmYmd(new Date())).order('created_at',{ascending:false}).limit(50);
  if(error){console.warn('[pro mode] offers',error.message);return{failed:true,html:''};}
  PMH.offers=data||[];
  return{failed:false,html:PMH.offers.map(pmOfferCard).join('')};
}
function pmOfferCard(o){
  const btn="flex:1;padding:11px;border-radius:var(--radius-sm);font-family:'Nunito',sans-serif;font-size:14px;font-weight:800;cursor:pointer;";
  return `<div class="job-card" style="--jc:var(--orange);cursor:default">
    <div style="color:var(--teal);font-size:13.5px;font-weight:800;margin-bottom:6px">Subcontract offer · until ${esc(pmDay(o.available_to))}</div>
    <div class="jc-title">${esc(proTrade(o.trade).emoji+' '+pmhOfferTitle(o))}</div>
    <div class="jc-desc" style="margin:4px 0 0">${esc([pmhOfferPrice(o),pmhOfferDays(o),PM_PAY[o.pay_terms]].filter(Boolean).join(' · '))}</div>
    <div style="display:flex;gap:8px;margin-top:12px"><button onclick="pmhOffer('${esc(o.id)}')" style="${btn}background:var(--surface2);border:1.5px solid var(--border);color:var(--text)">Edit</button>
    <button onclick="tapConfirm(this,'Tap again to cancel',()=>pmCancelOffer(this,'${esc(o.id)}'))" style="${btn}background:transparent;border:1.5px solid rgba(220,80,70,.25);color:#DC5046">Cancel offer</button></div>
  </div>`;
}
async function pmCancelOffer(btn,id){
  btn.disabled=true;
  const{error}=await sb.rpc('cancel_my_subcontract_offer',{p_id:id});
  if(error){btn.disabled=false;return toast('❌ Couldn\u2019t cancel. Please try again.');}
  toast('Offer cancelled');loadMyJobs();
}
