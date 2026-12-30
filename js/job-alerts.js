// Job alerts (30 Dec 2026, Rhea): a push the moment a job is posted in the categories the member picks, within 10, 25 or 50 km.
// $1 a month (plus tax), any number of categories. Part of the app's main code. Classic script, same global scope as the
// other js/ files: see js/README.md. Prefix ja.
//
//  * Card on Profile (#ja-card, filled by loadProfile() in js/profile.js) and a sheet to choose. For every member, helper or not.
//  * Choices: job_alerts, through set_my_job_alerts() / my_job_alerts(). Sending: notify_job_alerts() in the database, only to
//    members who have paid. Distance is from the member's saved area, as for "New job nearby".
//  * Paying: Stripe, through the Edge Function job-alerts-billing; Stripe reports to job-alerts-webhook. Back here: ?ja=done|cancel|back
//    (js/main.js → jaReturn()). Migrations 20261230_001 and _002.
//  * The card is hidden until it's on sale (_job_alerts_on_sale() in the database; test accounts see it before that), and in the
//    apps for anyone who hasn't subscribed: the stores want their own payment there, which isn't built yet. A member who
//    subscribed on yoodle.ca can change their choices in the app.

const JA_KM=[10,25,50], JA_PRICE='$1 a month';
const JA_PATH=location.pathname.startsWith('/staging')?'/staging/':'/'; // read at load: js/main.js later tidies the address to '/'
let JA={uid:null,cats:[],km:25,place:true,offer:false,paid:false,sub:null,all:null,pick:[]};

(function(){
  const s=document.createElement('style');
  s.textContent=`
#ja-card:empty{display:none}
#ja-card{margin-bottom:12px}
.ja-cats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px}
.ja-cat{padding:10px 14px;border-radius:99px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:800 14.5px 'Nunito',sans-serif;cursor:pointer}
.ja-cat[aria-pressed="true"]{border-color:var(--btn-a);background:var(--btn-a);color:#fff}
.ja-price{display:flex;justify-content:space-between;align-items:center;gap:12px;background:var(--surface2);border-radius:var(--radius-sm);padding:11px 14px;margin-bottom:12px;font-size:14px;font-weight:800}
.ja-price span+span{font-weight:700;color:var(--muted)}
#ja-err{min-height:20px;margin-top:10px;font-size:14px;font-weight:700;color:#DC5046}`;
  document.head.appendChild(s);
})();

const _jaDay=t=>new Date(t).toLocaleDateString('en-CA',{month:'long',day:'numeric'});
const _jaLate=()=>!!JA.sub&&!JA.paid; // subscribed, but the last payment failed
async function jaLoad(){
  const el=document.getElementById('ja-card');if(!el)return;
  if(!sb||!me){el.innerHTML='';return;}
  const uid=me.id;if(JA.uid!==uid){el.innerHTML='';JA={uid,cats:[],km:25,place:true,offer:false,paid:false,sub:null,all:JA.all,pick:[]};}
  const{data,error}=await sb.rpc('my_job_alerts').then(r=>r,e=>({error:e}));
  if(me?.id!==uid||error||!data)return; // not there yet, or no connection: leave what's on screen
  JA.cats=data.categories||[];JA.km=data.radius_km||25;JA.place=data.has_place!==false;
  JA.offer=!!data.offer;JA.paid=!!data.paid;JA.sub=data.sub||null;
  jaCard();
}
function jaCard(){
  const el=document.getElementById('ja-card');if(!el)return;
  if(!JA.paid&&(IS_NATIVE||!(JA.offer||JA.sub))){el.innerHTML='';return;}
  const list=JA.cats.length>3?JA.cats.slice(0,3).join(', ')+` and ${JA.cats.length-3} more`:JA.cats.join(', ');
  const until=JA.sub?.until?_jaDay(JA.sub.until):'';
  let d,btn;
  if(_jaLate()){d='<b style="color:var(--text)">Your last payment didn\u2019t go through</b>, so your alerts are paused. Update your card to turn them back on.';btn=['jaManage(this)','Update your card'];}
  else if(JA.paid){
    d=(list?`<b style="color:var(--text)">${esc(list)}</b>, within ${+JA.km} km.`:'You\u2019re subscribed. Pick the categories you want.')
      +(until?` ${JA.sub.ending?`Cancelled: your alerts stop on ${until}.`:`Renews ${until}.`}`:'');
    btn=['jaOpen()',list?'Change job alerts':'Choose categories'];
  }else{d=`Get a notification the moment a job you want is posted. ${JA_PRICE}, for as many categories as you like.`;btn=['jaOpen()','Choose categories'];}
  el.innerHTML=`<div class="pf-card"><div class="pf-row"><div class="pf-ic" aria-hidden="true">📣</div><div style="flex:1;min-width:0">
    <div class="pf-t">Job alerts</div>
    <div class="pf-d">${d}</div>
    ${JA.paid&&!JA.place?'<div class="pf-d" style="margin-top:6px">We don\u2019t know your area yet. Open the map and allow your location, or your alerts can\u2019t reach you.</div>':''}
    <button class="pf-edit" style="margin-top:8px" onclick="${btn[0]}">${btn[1]} ›</button></div></div></div>`;
}
async function jaOpen(){
  if(!sb||!me)return;
  const uid=me.id;
  if(!JA.all){
    const{data}=await sb.from('helper_categories').select('name,emoji,active,sort_order').order('sort_order').then(r=>r,()=>({}));
    if(me?.id!==uid)return;
    if(!data||!data.length)return toast('Couldn\u2019t load the categories. Check your connection and try again.');
    JA.all=data.filter(c=>c.active!==false);
  }
  JA.pick=JA.cats.filter(n=>JA.all.some(c=>c.name===n));
  let ov=document.getElementById('ja-sheet');
  if(!ov){
    ov=document.createElement('div');ov.id='ja-sheet';ov.className='modal-ov';
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('ja-sheet');});
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="Job alerts"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px"><div style="font-size:22px;font-weight:800">Job alerts</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('ja-sheet')">✕</button></div>
    <div class="pf-d" style="margin-bottom:14px">Pick as many categories as you like. We notify you the moment a matching job is posted near you.</div>
    <div class="ja-cats" id="ja-cats"></div>
    <div class="pf-d" id="ja-n" role="status" style="margin-bottom:14px"></div>
    <label class="form-lbl" for="ja-km">How far away?</label>
    <select class="form-inp" id="ja-km" style="margin-bottom:16px">${JA_KM.map(k=>`<option value="${k}"${k===JA.km?' selected':''}>Within ${k} km</option>`).join('')}</select>
    ${JA.paid?'':`<div class="ja-price"><span>${JA_PRICE} + tax</span><span>cancel any time</span></div>`}
    <button class="pf-btn" id="ja-go" onclick="jaSave()">${JA.paid?'Save job alerts':'Continue to payment'}</button>
    ${JA.paid&&!IS_NATIVE?'<button class="pf-btn sec" id="ja-mng" onclick="jaManage(this)">Manage or cancel subscription</button>':''}
    <div id="ja-err" role="alert"></div>
    ${JA.paid?'':'<div style="font-size:12px;color:var(--muted);text-align:center;font-weight:700;line-height:1.5">Renews every month until you cancel. If you cancel, alerts run to the end of the month you paid for. Next: Stripe\u2019s secure payment page. <a href="https://yoodle.ca/terms#job-alerts" target="_blank" rel="noopener" style="color:var(--purple)">Terms</a></div>'}</div>`;
  jaDraw();openOv('ja-sheet');
}
function jaDraw(){
  document.getElementById('ja-cats').innerHTML=JA.all.map((c,i)=>
    `<button type="button" class="ja-cat" aria-pressed="${JA.pick.includes(c.name)}" onclick="jaPick(${i})">${esc((c.emoji?c.emoji+' ':'')+c.name)}</button>`).join('');
  document.getElementById('ja-n').textContent=`${JA.pick.length} picked`;
}
function jaPick(i){
  const n=JA.all[i]?.name;if(!n)return;
  if(JA.pick.includes(n))JA.pick=JA.pick.filter(x=>x!==n);else JA.pick.push(n);
  document.getElementById('ja-err').textContent='';jaDraw();
}
const JA_ERR={not_signed_in:'Please sign in again.',not_available:'Job alerts aren\u2019t on sale yet.',network:'No connection. Please try again.'};
const _jaBill=action=>_idvCall('job-alerts-billing',{action,return_path:JA_PATH});
async function jaSave(){
  const err=document.getElementById('ja-err'),go=document.getElementById('ja-go'),uid=me?.id;if(!sb||!uid||go.disabled)return;
  const cats=JA.pick.slice(),km=+document.getElementById('ja-km').value,paid=JA.paid,label=go.textContent;
  if(!cats.length){err.textContent='Pick at least one category.';return;}
  // Never asked for notifications on this device: ask now, before any waiting (Safari only allows it straight from a tap).
  // Said no before: the Push notifications card under this one says how to turn them on.
  if((IS_NATIVE?npPermission():window.Notification?.permission)==='default')requestNotifPermission();
  const stop=m=>{go.disabled=false;go.textContent=label;err.textContent=m||'';};
  err.textContent='';go.disabled=true;
  const{error}=await sb.rpc('set_my_job_alerts',{p_categories:cats,p_radius_km:km}).then(r=>r,e=>({error:e}));
  if(me?.id!==uid)return;
  if(error){console.warn('[job alerts]',error);return stop('Couldn\u2019t save. Check your connection and try again.');}
  JA.cats=cats;JA.km=km;
  if(paid){stop();closeOv('ja-sheet');jaCard();return toast('📣 Job alerts saved');}
  go.textContent='Opening Stripe…';
  const b=await _jaBill('checkout');
  if(me?.id!==uid)return;
  if(b.url){jaGo(b.url);return;} // Stripe Checkout → back to ?ja=done|cancel
  if(b.error==='already_subscribed'){stop();closeOv('ja-sheet');await jaLoad();return toast(JA.paid?'📣 Job alerts are on':'You\u2019re already subscribed. It can take a minute to show.');}
  stop(JA_ERR[b.error]||'Something went wrong. Nothing was charged. Please try again.');
}
function jaGo(url){window.location.href=url;}
async function jaManage(btn){
  if(!btn||btn.disabled)return;
  btn.disabled=true;
  const b=await _jaBill('portal');
  if(b.url){jaGo(b.url);return;}
  btn.disabled=false;toast('❌ '+(JA_ERR[b.error]||'Something went wrong. Please try again.'));
}
// Coming back with the Back button can show this page as it was left: buttons still off
window.addEventListener('pageshow',e=>{if(e.persisted&&JA.uid){closeOv('ja-sheet');jaLoad();}});
// Back from Stripe (js/session.js, once signed in)
async function jaReturn(){
  const r=window._jaReturn;window._jaReturn=null;
  if(!r)return;
  nav('profile');
  if(r==='cancel')return toast('Payment cancelled. Nothing was charged');
  if(r==='back')return; // Stripe's manage page: loadProfile() has the new state
  const uid=me?.id;
  for(let i=0;i<8;i++){ // Stripe's message to us can land a few seconds after the member does
    await jaLoad();if(me?.id!==uid)return;
    if(JA.paid)return toast('📣 Job alerts are on');
    await new Promise(r=>setTimeout(r,2000));
  }
  toast('Thanks! Your payment is being confirmed. Check your profile in a minute');
}
// Before the account is deleted (js/settings.js): no more renewals. → false if that couldn't be done
async function jaStopRenewal(){
  const{data,error}=await sb.rpc('my_job_alerts').then(r=>r,e=>({error:e}));
  if(error||!data)return true; // the database refuses the deletion itself if there's a subscription still renewing
  if(!data.sub||data.sub.ending)return true;
  return !!(await _jaBill('stop')).ok;
}
