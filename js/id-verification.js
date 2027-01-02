// ID verification (Stripe Identity) and verified badges.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

// Show / hide a popup, sheet or dropdown by id via its "open" class. Missing element → no-op.
// ── ID VERIFICATION (Stripe Identity) ──
// Any signed-in member pays $2.99 + tax (Stripe Tax picks GST/HST from the billing address), then Stripe checks a photo ID + live selfie. Backend: Edge Functions
// identity-checkout → identity-start → identity-webhook (writes identity_verifications). Members can only READ their own row.
// Badge (Option A): "an ID-checked person owns this account": not tied to the display name.
let verifiedIds=new Set();
async function loadVerifiedIds(){
  if(!sb)return;
  try{
    const{data,error}=await sb.rpc('get_verified_ids');
    if(error)return;
    const s=new Set((data||[]).map(x=>typeof x==='string'?x:(x&&(x.get_verified_ids||x.id))).filter(Boolean));
    const changed=s.size!==verifiedIds.size||[...s].some(id=>!verifiedIds.has(id));
    verifiedIds=s;
    if(!changed)return;
    try{if(map&&(allHelpers||[]).length)renderMapPins();}catch(e){}
    try{if(document.getElementById('app-list')?.classList.contains('active'))renderListTabContent();}catch(e){}
  }catch(e){}
}
function isIdVerified(id){return !!id&&verifiedIds.has(id);}
function idvChip(id,short){return isIdVerified(id)?`<span class="idv-chip" title="ID checked by Stripe">✓ ${short?'ID':'ID verified'}</span>`:'';}
// Stripe Identity last_error.code → plain words
const IDV_ERR={
  document_expired:'Your ID has expired.',
  document_type_not_supported:"That type of ID isn't accepted. Use a driver's licence, passport or provincial ID card.",
  document_unverified_other:"Stripe couldn't verify that ID.",
  selfie_face_mismatch:"The selfie didn't match the photo on your ID.",
  selfie_document_missing_photo:'The ID has no photo of you.',
  selfie_manipulated:"The selfie couldn't be used.",
  selfie_unverified_other:"Stripe couldn't verify the selfie.",
  under_supported_age:'You need to be 18 or older.',
  consent_declined:'The check was stopped before it finished.',
  abandoned:"The check wasn't finished.",
  camera_not_supported:"Your camera isn't supported. Try another phone.",
  device_not_supported:"Your device isn't supported. Try another phone.",
  country_not_supported:"ID from that country isn't supported."
};
const IDV_CALL_ERR={
  not_signed_in:'Please sign in again',
  already_verified:"You're already ID verified ✓",
  not_paid:"Payment hasn't arrived yet. Try again in a moment",
  no_attempts_left:'No tries left. Get verified again for 3 more',
  processing:'Stripe is still checking your last try',
  server:'Something went wrong. Please try again',
  network:'No connection. Please try again'
};
// iOS app 1.1+ (Dec 2026): buy through Apple's in-app purchase (@capgo/native-purchases), then do the ID check in the app.
// Server: identity-iap (asks Apple for the purchase, gives 3 tries) and identity-iap-notify (refunds); yoodle-docs
// app/2026-12-12-id-verification-iap-for-rhea.md. Payment covers the account, wherever it was made: a member who paid on
// yoodle.ca goes straight to the check here (Rhea, 12 Dec). Older app builds have no plugin, so they keep the 1.0
// behaviour (no purchase, the check is finished on yoodle.ca). The product is sold in Canada and the U.S. only: in other
// App Store countries getProducts() returns nothing, so no purchase is offered (a member who paid on the website can still
// do the check).
// Android app (21 Dec 2026): the same purchase through Google Play Billing (same plugin, same product id). Server:
// identity-iap-google (asks Google, gives 3 tries, then consumes the purchase) and identity-iap-google-voided (refunds, daily).
const IAP_PRODUCT='ca.yoodle.app.idv';
const _iapAndroid=()=>IS_NATIVE&&window.Capacitor.getPlatform()==='android';
const _iapStore=()=>_iapAndroid()?'Google Play':'Apple';
function _iap(){
  if(!IS_NATIVE||!['ios','android'].includes(window.Capacitor.getPlatform()))return null;
  const C=window.Capacitor;
  if(C.isPluginAvailable&&!C.isPluginAvailable('NativePurchases'))return null;
  return(C.Plugins&&C.Plugins.NativePurchases)||null;
}
let _iapProd=null; // promise of the product (or null); cleared on failure so the next look tries again
function _iapProduct(){
  const P=_iap();
  if(!P)return Promise.resolve(null);
  if(!_iapProd)_iapProd=P.getProducts({productIdentifiers:[IAP_PRODUCT],productType:'inapp'})
    .then(r=>{
      const p=((r&&r.products)||[]).find(p=>p.identifier===IAP_PRODUCT)||null;
      if(p)document.documentElement.classList.add('iap-idv'); // see below; also when a later look succeeds (first one was offline)
      return p;
    })
    .catch(e=>{console.warn('iap products',e);_iapProd=null;return null;});
  return _iapProd;
}
// Map "Stay safe" card in the app (22 Dec 2026, Roman): index.html hides it in the app unless <html> has .iap-idv, added here
// once the store returns the product. App 1.0 (no plugin) and storefronts without the product never get the class.
if(_iap())_iapProduct();
let _idvRow=null;
const IDV_NO_STATUS='Check your connection and try again';
// null = no verification yet; undefined = couldn't be loaded (offline, server error). Never sell on undefined: they may have paid.
async function loadIdvRow(){
  const pid=myProfileId||me?.id;
  if(!sb||!pid)return null;
  const{data,error}=await sb.from('identity_verifications').select('status,paid_at,attempts_used,max_attempts,last_error_code,verified_at').eq('profile_id',pid).maybeSingle();
  if(error){console.warn('id verification status',error.message);return undefined;}
  // No check of its own but on the badge list: an account linked to its owner's check (Yoodle Partners, 26 Dec 2026)
  if(!data&&!verifiedIds.size)await loadVerifiedIds();
  _idvRow=data||(isIdVerified(pid)?{status:'verified'}:null);
  return _idvRow;
}
// verified | processing | paid | retry | new | used_up  (open to every member)
function idvState(row){
  if(row?.status==='verified')return 'verified';
  if(row?.status==='processing')return 'processing';
  if(row?.paid_at&&row.attempts_used<row.max_attempts)return row.status==='requires_input'?'retry':'paid';
  if(row?.paid_at&&row.attempts_used>=row.max_attempts)return 'used_up';
  return 'new';
}
function _idvLeft(row){const n=Math.max(0,(row?.max_attempts||3)-(row?.attempts_used||0));return `${n} ${n===1?'try':'tries'} left`;}
function _idvBox(icon,title,sub,btnHtml){
  return `<div class="pf-card">
    <div class="pf-row">
      <div class="pf-ic b" aria-hidden="true">${icon}</div>
      <div style="flex:1;min-width:0">
        <div class="pf-t">${title}</div>
        <div class="pf-d">${sub}</div>
      </div>
    </div>${btnHtml||''}</div>`;
}
function _idvBtn(label,fn,ghost){
  return `<button onclick="${fn}" class="pf-btn ${ghost?'sec':'idv'}">${label}</button>`;
}
async function renderIdvBlock(){
  const el=document.getElementById('idv-block');
  const badgeEl=document.getElementById('p-idv');
  if(!el)return;
  const row=await loadIdvRow();
  if(row===undefined){profStale();return;} // couldn't be loaded: keep what's on screen, no offer. Asked again at the next tap on Profile
  const st=idvState(row);
  if(st!=='verified'&&st!=='new')profStale(); // not finished: the next tap on Profile asks again (js/core-state.js)
  if(badgeEl){
    badgeEl.innerHTML=st==='verified'?'<span class="idv-chip" title="ID checked by Stripe">✓ ID verified</span>':'';
    badgeEl.style.display=st==='verified'?'block':'none';
  }
  if(st==='verified'){
    const d=row?.verified_at?new Date(row.verified_at).toLocaleDateString('en-CA',{month:'short',year:'numeric'}):'';
    el.innerHTML=`<div class="pf-card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px"><span class="idv-chip" style="margin-left:0">✓ ID verified</span><span style="font-size:13px;font-weight:700;color:var(--muted)">Checked by Stripe${d?' · '+esc(d):''}</span></div>`;
    return;
  }
  // App 1.0 (no purchase plugin): the ID and selfie check is finished on yoodle.ca only (Roman, decision 3, 4 Dec 2026).
  // App 1.1+: the check is done in the app (Roman, 12 Dec 2026), so this falls through to the website's cards.
  if(IS_NATIVE&&!_iap()&&(st==='paid'||st==='retry')){
    const why=st==='retry'?`${esc(IDV_ERR[row?.last_error_code]||"Stripe couldn't finish the check.")} `:"You've paid. ";
    el.innerHTML=_idvBox(st==='retry'?'⚠️':'🛡️','Finish your ID check on yoodle.ca',`${why}Sign in at yoodle.ca in your browser to do the ID and selfie check. ${_idvLeft(row)}.`,'');return;}
  if(st==='processing'){el.innerHTML=_idvBox('⏳','Checking your ID…','Stripe is checking your ID and selfie. Usually a few minutes.',_idvBtn('Refresh','refreshIdv()',true));return;}
  if(st==='paid'){el.innerHTML=_idvBox('🛡️','Continue your ID check',`You've paid. The ID and selfie check is next. ${_idvLeft(row)}.`,_idvBtn('Continue verification',"startIdvCheck('profile')"));return;}
  if(st==='retry'){el.innerHTML=_idvBox('⚠️',"Your ID check didn't go through",`${esc(IDV_ERR[row?.last_error_code]||"Stripe couldn't finish the check.")} ${_idvLeft(row)}. No extra charge.`,_idvBtn('Try again',"startIdvCheck('profile')"));return;}
  // App: offer the purchase only through Apple (1.1+, where the product is sold). 1.0: none (Apple rules; Roman, 22 Nov).
  let price='$2.99 + tax';
  if(IS_NATIVE){
    const prod=await _iapProduct();
    if(!prod){if(_iap()&&!_iapProd)profStale();el.innerHTML='';return;} // _iapProd is null only after a failure, not where it isn't sold
    price=prod.priceString||'$2.99';
  }
  const sub=(st==='used_up'?"Your 3 tries are used up. ":'')+'Neighbours see a <span class="idv-chip" style="margin-left:0">✓ ID verified</span> badge on your profile and in chats. Checked by Stripe. Takes about 2 minutes.';
  el.innerHTML=_idvBox('🛡️','Get ID verified',sub,_idvBtn('Get verified · '+esc(price),"openIdvConsent('profile')"));
}
// + screen card: every signed-in member who isn't verified yet
async function updateForkIdvCard(){
  const el=document.getElementById('fork-idv-card');
  if(!el)return;
  if(!sb||!me){el.innerHTML='';return;}
  const row=await loadIdvRow();
  if(row===undefined)return; // couldn't be loaded: keep what's on screen, no offer
  const st=idvState(row);
  // App 1.1+: Apple's price, and no purchase offer where the product isn't sold; 1.0 shows only "Checking your ID…" (below)
  let price='$2.99 + tax';
  if(_iap()&&(st==='new'||st==='used_up')){
    const prod=await _iapProduct();
    if(!prod){el.innerHTML='';return;}
    price=prod.priceString||'$2.99';
  }
  const cfg={
    new:['Get ID verified','Show neighbours a ✓ badge · '+esc(price),"openIdvConsent('plus')",true],
    used_up:['Get ID verified','Show neighbours a ✓ badge · '+esc(price),"openIdvConsent('plus')",false],
    paid:['Continue your ID check',"You've paid. The ID + selfie check is next","startIdvCheck('plus')",false],
    retry:['Try your ID check again',`${_idvLeft(row)} · no extra charge`,"startIdvCheck('plus')",false],
    processing:['Checking your ID…','Usually a few minutes',"nav('profile')",false]
  }[st];
  if(!cfg||(IS_NATIVE&&!_iap()&&st!=='processing')){el.innerHTML='';return;} // app 1.0: no purchase offer, and the ID check is finished on yoodle.ca (Profile says so)
  const[title,sub,fn,isNew]=cfg;
  el.innerHTML=`<button onclick="${fn}" style="position:relative;width:100%;min-height:95px;display:flex;align-items:center;gap:16px;padding:20px;margin-top:16px;border-radius:16px;border:1.5px solid var(--idv-line);background:var(--idv-soft);cursor:pointer;text-align:left;font-family:'Nunito',sans-serif">
    ${isNew?`<span style="position:absolute;top:-9px;right:14px;background:var(--idv);color:#fff;font-size:10.5px;font-weight:800;letter-spacing:.5px;padding:2px 8px;border-radius:100px">NEW</span>`:''}
    <div style="width:52px;height:52px;border-radius:14px;background:var(--idv);display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:24px">${st==='processing'?'⏳':'🛡️'}</div>
    <div style="flex:1;min-width:0">
      <div style="font-size:17px;font-weight:800;color:var(--text);margin-bottom:2px">${title}</div>
      <div style="font-size:14px;font-weight:700;color:var(--muted)">${sub}</div>
    </div>
    <span style="font-size:20px;color:var(--idv);font-weight:800;flex-shrink:0">›</span>
  </button>`;
}
async function refreshIdv(){
  const pid=myProfileId||me?.id;
  if(!sb||!pid)return;
  await renderIdvBlock();
  if(document.getElementById('app-post')?.classList.contains('active'))updateForkIdvCard();
}
// Tap tracking: open (from + or Profile) → pay (Continue to payment) → start (Continue verification / Try again / auto after paying) → cancel (back from Stripe). Admin: admin_idv_taps().
// Returns a promise that never rejects; before a redirect to Stripe we wait for it (max 1.5 s) so the tap isn't dropped.
let _idvSrc=null;
function logIdvTap(step,src){try{if(sb&&me)return sb.rpc('log_idv_tap',{p_step:step,p_source:src===undefined?_idvSrc:src}).then(()=>{},()=>{});}catch(e){}return Promise.resolve();}
const _idvLogged=p=>Promise.race([p,new Promise(r=>setTimeout(r,1500))]);
const _idvGoLabel=()=>_iap()?'Continue':'Continue to payment';
async function openIdvConsent(src){
  if(IS_NATIVE&&!_iap())return; // app 1.0: no paid ID verification (all entry points are hidden; this is the safety net)
  if(!me){toast('Sign in first');return;}
  _idvSrc=src==='plus'||src==='profile'?src:null;
  if(_iap()){
    // App: Apple's price and wording. Yoodle doesn't refund; Apple decides app refunds (Terms §6A; line wording: Roman, 13 Dec 2026).
    const prod=await _iapProduct();
    if(!prod){toast("ID verification can't be bought in the app in your country yet");return;}
    const set=(id,t)=>{const x=document.getElementById(id);if(x)x.textContent=t;};
    set('idv-price',prod.priceString||'$2.99');
    if(_iapAndroid()){
      set('idv-price-note','paid with Google Play');
      set('idv-foot','Non-refundable by Yoodle. Google Play purchases follow Google Play\'s refund policy. 3 tries included. Next: Google Play confirms the payment, then Stripe\'s ID check.');
    }else{
      set('idv-price-note','paid with your Apple Account');
      set('idv-foot','Non-refundable by Yoodle. App Store purchases follow Apple\'s refund policy. 3 tries included. Next: Apple confirms the payment, then Stripe\'s ID check.');
    }
  }
  logIdvTap('open');
  const c=document.getElementById('idv-consent');if(c)c.checked=false;
  const g=document.getElementById('idv-go');if(g){g.disabled=true;g.textContent=_idvGoLabel();}
  openOv('idv-modal');
}
async function _idvCall(fn,body){
  try{
    const{data:{session}}=await sb.auth.getSession();
    if(!session)return{error:'not_signed_in'};
    const r=await fetch(SUPABASE_URL+'/functions/v1/'+fn,{method:'POST',
      headers:{'Authorization':'Bearer '+session.access_token,'apikey':SUPABASE_ANON,'Content-Type':'application/json'},body:JSON.stringify(body||{})});
    let b={};try{b=await r.json();}catch(e){}
    return b||{};
  }catch(e){return{error:'network'};}
}
// App only: Stripe opens in the in-app browser sheet. A page navigation would be thrown out to Safari, and Stripe's
// ?idv=paid|done return would then land on the website instead of the app. Stripe's return page loads inside the sheet;
// when the user closes the sheet, check the result here and continue as handleIdvReturn() does on the website.
// kind: 'pay' (Stripe Checkout) | 'check' (Stripe Identity). The app never uses 'pay' (it buys through Apple); app 1.1+ uses
// 'check' for the ID check (Roman, 12 Dec 2026). Stripe's return page (yoodle.ca/?idv=done) just loads inside the sheet.
async function _idvOpenInSheet(url,kind){
  const B=window.Capacitor.Plugins.Browser;
  if(!B){window.location.href=url;return;}
  const paidBefore=_idvRow?.paid_at||null; // a member buying a new set of tries already has an older paid_at
  let l=null;
  try{l=await B.addListener('browserFinished',async()=>{
    if(l)l.remove();
    // the webhook can land a few seconds after the sheet closes
    for(let i=0;i<5;i++){
      const row=await loadIdvRow();
      if(kind==='pay'&&(row?.status==='verified'||(row?.paid_at&&row.paid_at!==paidBefore))){window._idvReturn='paid';return handleIdvReturn();}
      if(kind==='check'&&(row?.status==='processing'||row?.status==='verified')){window._idvReturn='done';return handleIdvReturn();}
      await _idvSleep(2000);
    }
    if(kind==='pay')logIdvTap('cancel');
    refreshIdv(); // closed without finishing: the profile card shows where they are
  });}catch(e){}
  try{await B.open({url});}catch(e){if(l)l.remove();toast('❌ '+IDV_CALL_ERR.server);}
}
// App 1.1+: Apple in-app purchase. The transaction is finished only after identity-iap has recorded it (autoFinishTransactions
// is off in capacitor.config.json), so a paid purchase is never lost: an unfinished one comes back on the next start
// (iapRecover) and is sent again. identity-iap answers duplicate for one it already has.
// Android: identity-iap-google consumes the purchase on the server once it's recorded, so the app never finishes it.
const IAP_MSG={
  get pending(){return _iapAndroid()?'Waiting for your Google Play payment to go through. It continues on its own once it does':'Waiting for Apple to approve the purchase. It continues on its own once approved';},
  get failed(){return _iapStore()+" didn't complete the purchase. Please try again";},
  get later(){return _iapStore()+" took your payment. It's being added to your account: open Yoodle again in a minute";},
  other_member:'This purchase belongs to another Yoodle account. Sign in with that account to use it'
};
const _iapInFlight=new Set();
// → 'ok' | 'duplicate' (recorded before) | 'already_verified' | error code from identity-iap ('not_found' / 'server' / 'network' → try again later)
async function _iapReport(tx){
  const id=tx&&tx.transactionId!=null?String(tx.transactionId):'';
  if(!id)return 'server';
  if(_iapInFlight.has(id))return 'busy';
  _iapInFlight.add(id);
  try{
    if(_iapAndroid()){
      const b=await _idvCall('identity-iap-google',{purchaseToken:String(tx.purchaseToken||id)});
      if(b.ok)return b.already_verified?'already_verified':b.duplicate?'duplicate':'ok';
      return b.error||'server';
    }
    const b=await _idvCall('identity-iap',{transactionId:id});
    // Finish once it's recorded, or when it can never be (not our product, refunded). Not for other_member (that account
    // can still use it), and not for not_found / server / network (try again later).
    if(b.ok||['wrong_product','bad_transaction','refunded'].includes(b.error)){
      try{await _iap().finishTransaction({transactionId:id});}catch(e){console.warn('iap finish',e);}
    }
    if(b.ok)return b.already_verified?'already_verified':b.duplicate?'duplicate':'ok';
    return b.error||'server';
  }finally{_iapInFlight.delete(id);}
}
let _iapBusy=false;
async function _iapBuy(){
  const P=_iap(),g=document.getElementById('idv-go');
  if(!P||_iapBusy)return;
  const uid=me?.id;
  if(!uid){toast('Sign in first');return;}
  _iapBusy=true;
  const done=()=>{_iapBusy=false;if(g){g.disabled=!document.getElementById('idv-consent')?.checked;g.textContent=_idvGoLabel();}};
  if(g){g.disabled=true;g.textContent='Opening '+_iapStore()+'…';}
  // Already paid (in the app or on yoodle.ca: payment covers the account) → straight to the check, no second charge
  const row=await loadIdvRow(),st=idvState(row);
  if(row===undefined){done();toast(IDV_NO_STATUS);return;}
  if(st==='verified'){done();closeOv('idv-modal');toast('✅ '+IDV_CALL_ERR.already_verified);refreshIdv();return;}
  if(st==='processing'){done();closeOv('idv-modal');toast(IDV_CALL_ERR.processing);refreshIdv();return;}
  if(st==='paid'||st==='retry'){done();closeOv('idv-modal');return startIdvCheck(_idvSrc);}
  const logged=logIdvTap('pay');
  let tx;
  try{
    // appAccountToken = the Supabase user id (a UUID): identity-iap checks the purchase belongs to this account
    tx=await P.purchaseProduct({productIdentifier:IAP_PRODUCT,productType:'inapp',appAccountToken:uid,isConsumable:true,quantity:1});
  }catch(e){
    done();
    const m=String((e&&(e.message||e.code))||e);
    if(/cancel/i.test(m)){logIdvTap('cancel');return;}
    if(/pending|deferred/i.test(m)){closeOv('idv-modal');toast(IAP_MSG.pending);return;} // Ask to Buy: iapRecover picks it up
    console.warn('iap purchase',m);
    toast('❌ '+IAP_MSG.failed);return;
  }
  await _idvLogged(logged);
  closeOv('idv-modal');done();
  const r=await _iapReport(tx);
  if(r==='ok'||r==='duplicate'){toast('✅ Payment received. Starting your ID check');await refreshIdv();setTimeout(()=>startIdvCheck(_idvSrc),1200);return;}
  if(r==='already_verified'){toast('✅ '+IDV_CALL_ERR.already_verified);refreshIdv();return;}
  if(r==='other_member'){toast('⚠️ '+IAP_MSG.other_member);return;}
  if(r==='pending'){toast(IAP_MSG.pending);return;} // Android: slow payment method; iapRecover sends it once it's paid
  if(['not_found','server','network','busy','not_signed_in'].includes(r)){toast(IAP_MSG.later);return;}
  toast('❌ '+IDV_CALL_ERR.server);
}
// App start (signed in) and resume: send purchases Apple delivered but we haven't recorded yet (closed during the purchase,
// no connection, Ask to Buy approved later). Only this member's purchases: another account's stay for that account.
let _iapListening=false,_iapResume=false;
async function iapRecover(){
  const P=_iap();
  if(!P||!me?.id)return;
  const mine=tx=>tx&&tx.productIdentifier===IAP_PRODUCT&&String(tx.appAccountToken||'').toLowerCase()===String(me?.id||'').toLowerCase();
  const handle=async tx=>{
    if(!mine(tx))return;
    const r=await _iapReport(tx);
    if(r==='ok'){toast('✅ Your ID verification payment came through. Tap Continue to start the check');refreshIdv();}
  };
  if(!_iapListening){
    _iapListening=true;
    try{await P.addListener('transactionUpdated',tx=>{handle(tx);});}catch(e){_iapListening=false;}
  }
  // Resume: Apple doesn't send an unfinished purchase again, so one whose recording failed ("open Yoodle again in a
  // minute") is retried here. Set up once; signed out → iapRecover returns at the top.
  const A=window.Capacitor.Plugins.App;
  if(!_iapResume&&A){_iapResume=true;try{A.addListener('resume',()=>{iapRecover();});}catch(e){_iapResume=false;}}
  try{
    const{transactions}=await P.getUnfinishedTransactions();
    for(const tx of transactions||[])await handle(tx);
  }catch(e){console.warn('iap unfinished',e);}
}
async function startIdvPayment(){
  if(!document.getElementById('idv-consent')?.checked)return;
  if(_iap())return _iapBuy();
  const g=document.getElementById('idv-go');
  const logged=logIdvTap('pay');   // runs alongside the checkout call
  g.disabled=true;g.textContent='Opening Stripe…';
  const b=await _idvCall('identity-checkout');
  if(b.url){
    await _idvLogged(logged);
    if(IS_NATIVE){closeOv('idv-modal');g.disabled=false;g.textContent='Continue to payment';return _idvOpenInSheet(b.url,'pay');}
    window.location.href=b.url;return;   // Stripe Checkout → back to ?idv=paid|cancel
  }
  if(b.already_paid){closeOv('idv-modal');return startIdvCheck(_idvSrc);}
  g.disabled=false;g.textContent='Continue to payment';
  if(b.error==='already_verified'){closeOv('idv-modal');toast('✅ '+IDV_CALL_ERR.already_verified);refreshIdv();return;}
  toast('❌ '+(IDV_CALL_ERR[b.error]||IDV_CALL_ERR.server));
}
let _idvStarting=false;
async function startIdvCheck(src){
  if(IS_NATIVE&&!_iap()){nav('profile');return;} // app 1.0: ID check on yoodle.ca only (Roman, decision 3, 4 Dec 2026); Profile explains
  if(_idvStarting)return;
  _idvStarting=true;toast('Opening Stripe…');
  const logged=logIdvTap('start',src==='plus'||src==='profile'?src:null);   // src: 'plus' | 'profile' | none (auto-start after paying)
  const b=await _idvCall('identity-start');
  _idvStarting=false;
  if(b.url){
    await _idvLogged(logged);
    if(IS_NATIVE)return _idvOpenInSheet(b.url,'check'); // app 1.1+: Stripe in the in-app browser sheet, result checked when it closes
    window.location.href=b.url;return;   // Stripe Identity → back to ?idv=done (link is single-use, never stored)
  }
  toast('❌ '+(IDV_CALL_ERR[b.error]||IDV_CALL_ERR.server));
  refreshIdv();
}
const _idvSleep=ms=>new Promise(r=>setTimeout(r,ms));
async function handleIdvReturn(){
  const r=window._idvReturn;window._idvReturn=null;
  if(!r)return;
  if(r==='cancel'){_idvSrc=null;logIdvTap('cancel');toast('Payment cancelled. Nothing was charged');return;}
  nav('profile');
  if(r==='paid'){
    // the webhook can land a few seconds after Stripe sends you back
    for(let i=0;i<8;i++){const row=await loadIdvRow();if(row?.paid_at||row?.status==='verified')break;await _idvSleep(2000);}
    await refreshIdv();
    if(_idvRow?.paid_at&&_idvRow.status!=='verified'){toast('✅ Payment received. Starting your ID check');setTimeout(()=>startIdvCheck(),1200);}
    else toast('Payment is processing. Tap Continue in a moment');
    return;
  }
  // r==='done': back from Stripe Identity
  toast('Thanks! Stripe is checking your ID…');
  for(let i=0;i<10;i++){await _idvSleep(2500);const row=await loadIdvRow();if(row&&row.status!=='pending'&&row.status!=='processing')break;}
  await refreshIdv();
  await loadVerifiedIds();
  if(_idvRow?.status==='verified')toast("✅ You're ID verified!");
}
