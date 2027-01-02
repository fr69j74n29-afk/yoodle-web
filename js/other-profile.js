// Another member's profile sheet.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

function opProOf(id){const p=_opParentModal;openOtherProfile(id,'pro');_opParentModal=p;} // the Pro card from a profile: X still goes back to where the profile was opened
// Profiles opened in the last 5 min are kept in memory, so opening one again is instant (Roman, 1 Jan 2027). Kept: the profile, area,
// last active, Pro listing and fixed prices. Never kept: my own, and a load with an error. Asked each time: an open request
// ("Contacted · Chat") and teams; hidden and blocked people are checked on the device before anything is drawn.
// Forgotten after I rate them, and at sign-out (tabClearAll, js/core-state.js).
const OP_KEEP_MS=300000,_opKept=new Map();
let _opSeq=0; // the profile opened last: a slower answer for the one before is dropped
function opForget(id){if(id)_opKept.delete(id);else _opKept.clear();}
function _opGet(id){const k=_opKept.get(id);return k&&k.owner===_tabOwner()&&Date.now()-k.at<OP_KEEP_MS?k.res:null;}
function _opKeep(id,owner,at,res){
  if(id===_tabOwner()||owner!==_tabOwner()||!res[0].data||res[0].noArea||res.some(r=>!r||r.error))return;
  _opKept.delete(id);_opKept.set(id,{owner,at,res});
  if(_opKept.size>50)_opKept.delete(_opKept.keys().next().value); // the oldest
}
async function openOtherProfile(userId, mode){ // mode 'pro' = Pro card only (pro pin / pro share link)
  if(hiddenUserIds.has(userId)&&!iBlockedIds.has(userId)){toast('This profile is not available');return;}
  // Remember whichever modal is currently open so we can restore it on close
  _opParentModal=document.querySelector('.modal-ov.open')||null;
  // Hide it so only the profile modal shows
  if(_opParentModal)_opParentModal.classList.remove('open');

  const modal=document.getElementById('op-modal');
  const content=document.getElementById('op-content');
  content.innerHTML='<div class="loading"><div class="spinner"></div></div>';
  const opShareBtn=document.getElementById('op-share-btn');
  if(opShareBtn)opShareBtn.style.display='none';
  window._opShare=null;
  if(window.svBtn)svBtn('op-save-btn','helper',userId,null); // hidden until the profile is here
  modal.classList.add('open');

  const seq=++_opSeq,owner=_tabOwner(),at=Date.now(),kept=_opGet(userId);
  const res=kept||await Promise.all([
    sb.from('profiles').select('id,name,bio,rating,task_count,avatar_color,helper_categories,helper_bio,helper_rate,helper_rate_type,visible_on_map').eq('id',userId).maybeSingle()
      .then(async r=>{ // another member's helper address: the area only, for the share text (location privacy, 1 Dec 2026)
        if(r.data&&r.data.visible_on_map){try{const{data:l,error:le}=await sb.rpc('helper_public_location',{p_id:userId});if(le)r.noArea=true;r.data.helper_address=(l&&l[0]&&l[0].area)||null;}catch(e){r.noArea=true;}}
        return r;}),
    sb.rpc('get_last_active',{p_user:userId}),
    sb.rpc('get_public_pros',{p_profile:userId}).maybeSingle()   // approved pros only (database-enforced)
  ]);
  if(!kept)_opKeep(userId,owner,at,res);
  if(seq!==_opSeq)return; // another profile was opened meanwhile
  content.scrollTop=0; // a kept profile is drawn before the spinner is ever painted, so it would open where the last one was scrolled to
  const [profRes,lastActiveRes,proRes]=res;

  const prof=profRes.data;
  // Last active: coarse bucket only: today / week / month / older; blank if unknown or RPC missing
  const _la=lastActiveRes&&!lastActiveRes.error?lastActiveRes.data:null;
  const _laTxt={today:'Active today',week:'Active this week',month:'Active this month',older:'Last active over a month ago'}[_la]||'';
  const lastActiveHtml=(_laTxt&&userId!==(myProfileId||me?.id))?`<div class="op-active${_la==='today'?' on':''}"><span class="dot"></span>${_laTxt}</div>`:'';
  if(!prof){content.innerHTML='<div style="text-align:center;padding:60px 20px;color:var(--muted);font-size:14px;font-weight:700">👤 Profile not found.</div>';return;}

    const initial=((prof.name||'?')[0]).toUpperCase();
    window._opName=prof.name||'this person';
    // Share button (header): only for active helpers: their public page yoodle.ca/helpers/{id} needs visible_on_map
    if(prof.visible_on_map&&userId!==(myProfileId||me?.id)&&!iBlockedIds.has(userId)){
      window._opShare={id:userId,address:prof.helper_address,categories:prof.helper_categories};
      if(opShareBtn)opShareBtn.style.display='flex';
    if(window.svBtn)svBtn('op-save-btn','helper',userId,userId); // js/saved.js
    }

  // Pro listing block (pro.yoodle.ca): shown when the person has a live Pro listing
  const _pro=proRes&&!proRes.error?proRes.data:null;
  const _proLive=_pro&&_pro.visible&&_pro.status==='approved'&&_pro.expires_at&&new Date(_pro.expires_at)>new Date();
  const proHtml=_proLive?(()=>{
    const isMe=userId===(myProfileId||me?.id);
    const area=String(_pro.address||'').trim(); // full business address (public per Yoodle Pro Terms)
    return `<div class="op-bio" style="margin-top:12px;border-top:1px solid var(--border);padding-top:16px">
      <div class="op-bio-lbl" style="color:${PRO_PIN}">Yoodle Pro</div>
      ${_pro.business_name?`<div style="font-size:15px;font-weight:800;margin-bottom:6px">${esc(_pro.business_name)}</div>`:''}
      <div style="font-size:14px;font-weight:800;margin-bottom:8px">${esc(proTradesText(_pro.trades))}</div>
      <!-- licence pill: ✓ if verified; "not verified" only for trades that need a licence. ID pill always (Roman, 25 Oct 2026) -->
      <div style="margin-bottom:10px;display:flex;flex-wrap:wrap;gap:6px">${_pro.licence_verified_at
        ?'<span style="font-size:12.5px;font-weight:800;color:#1F8E5A;background:rgba(31,142,90,.1);border-radius:100px;padding:3px 10px">✓ Verified licence</span>'
        :proNeedsLicence(_pro.trades)?'<span style="font-size:12.5px;font-weight:800;color:var(--muted);background:rgba(127,127,127,.12);border-radius:100px;padding:3px 10px">Licence not verified</span>':''}${isIdVerified(userId)
        ?'<span style="font-size:12.5px;font-weight:800;color:var(--idv);background:var(--idv-soft);border:1px solid var(--idv-line);border-radius:100px;padding:2px 10px">✓ ID verified</span>'
        :'<span style="font-size:12.5px;font-weight:800;color:var(--muted);background:rgba(127,127,127,.12);border-radius:100px;padding:3px 10px">ID not verified</span>'}</div>
      ${_pro.bio?`<div class="op-bio-text op-pro-bio">${esc(_pro.bio)}</div>`:''}
      <div style="font-size:13px;color:var(--muted)">📍 ${area?`<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(area)}" target="_blank" rel="noopener" style="color:inherit">${esc(area)}</a>`:'Address not set'}<br>Travels up to ${Number(_pro.service_radius_km)||25} km</div>
      ${!isMe?`<button class="op-contact-btn" onclick="openContactModal('${userId}','${escJs(prof.name||'Pro')}',true)" style="width:100%;margin-top:16px;padding:14px;border-radius:var(--radius);background:${PRO_PIN};border:none;color:#fff;font-family:'Nunito',sans-serif;font-size:15px;font-weight:800;cursor:pointer">Contact Pro</button>`:''}
    </div>`;
  })():'';
  const proMode=mode==='pro'&&_proLive;
  // Share (header button) on the Pro card: also on your own Pro card so pros can promote themselves.
  // No public /pros page yet, so the link opens the Pro card in the app: yoodle.ca/?helper={id}&s=pro
  if(proMode&&!iBlockedIds.has(userId)){
    const _sa=_pro.address?helperShareArea(_pro.address):'';   // same rule as helper shares: neighbourhood, never the street
    window._opShare={id:userId,pro:{trades:_pro.trades,business:_pro.business_name,verified:!!_pro.licence_verified_at,area:_sa&&_sa!=='my area'?_sa:''}};
    if(opShareBtn)opShareBtn.style.display='flex';
    if(window.svBtn)svBtn('op-save-btn','helper',userId,userId); // js/saved.js
  }

  const mine=userId===(myProfileId||me?.id),helper=!!prof.visible_on_map;
  const rate=rateText(prof.helper_rate_type,prof.helper_rate); // js/core-ui.js
  const hero=`<div class="op-hero big">
      <div class="op-av">${esc(initial)}</div>
      <div style="min-width:0">
        <div class="op-name">${esc(prof.name||'Yoodler')}${idvChip(userId)}${rtwChip(userId)}</div>
        <div class="op-facts"><span style="color:${prof.rating?'var(--yellow)':'var(--muted)'}">${prof.rating?`★ ${prof.rating}`:'New'}</span>${helper&&!proMode?`<span>${esc(rate)}</span>`:''}${lastActiveHtml}</div><!-- one blended rating, profiles.rating -->
      </div>
    </div>`;
  const end=me&&!mine?`<div class="op-end">
      <button onclick="openReport('${userId}',window._opName,null,null)">Report</button><span aria-hidden="true">·</span>
      ${iBlockedIds.has(userId)?`<button onclick="unblockUser('${userId}')">Unblock</button>`:`<button onclick="openBlock('${userId}',window._opName)">Block</button>`}
    </div>`:'';
  if(proMode){ // the Pro card: only the name and the Pro block; the rest belongs to the person's yoodle.ca profile
    content.innerHTML=hero+proHtml+end;
    const b=content.querySelector('.op-pro-bio');if(b)clipText(b,4);
  }else{
    const text=opText(prof.helper_bio,prof.bio),cats=helper?prof.helper_categories||[]:[];
    content.innerHTML=`${hero}
      ${text||cats.length||!helper?`<div>${text?'<div class="op-bio-text op-text"></div>':helper?'':'<div class="op-bio-empty">No bio yet.</div>'}
        ${cats.length?`<div class="op-sk">${cats.map((c,i)=>`<span${i>2&&cats.length>4?' class="x"':''}>${esc(c)}</span>`).join('')}${cats.length>4?`<button type="button" aria-label="Show all skills" onclick="this.parentNode.classList.add('all')">+${cats.length-3}</button>`:''}</div>`:''}</div>`:''}
      <div>${helper&&window.hsvcProfileSlot?hsvcProfileSlot(userId,!!res.full):''}${window.tmProfileSlot?tmProfileSlot(userId):''}${_proLive?opRow(OP_IC.pro,'Yoodle Pro',[(_pro.trades||[]).map(k=>proTrade(k).label).join(', '),_pro.licence_verified_at?'licence verified':''].filter(Boolean).join(', '),'',null,`opProOf('${userId}')`):''}${end}</div>
      ${helper&&!mine?`<div class="op-foot"><button type="button" class="op-foot-btn op-contact-btn" onclick="openContactModal('${userId}','${escJs(prof.name||'Helper')}')">Contact ${esc(prof.name||'Helper')}</button></div>`:''}<!-- always in view, however long the profile is (Roman, 25 Dec 2026) -->`;
    res.full=true; // its prices were asked too: not so when only the Pro card was opened
    const el=content.querySelector('.op-text');if(el){el.textContent=text;clipText(el,3);}
  }
  // Contact limits (28 Nov 2026): "Contacted · Chat" when I already have an open request with this person (js/contact.js)
  if(me&&userId!==(myProfileId||me.id)&&window.contactMarkButtons)contactMarkButtons(userId);
}

// ---------- the profile's layout (26 Dec 2026, Roman) ----------
// Two texts today: what they offer (helper_bio) and About (bio). Shown as one, the offer first; the same text twice is shown once.
function opText(offer,about){
  const c=t=>String(t||'').replace(/\r/g,'').replace(/\n{3,}/g,'\n\n').trim(),k=t=>t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,''),a=c(offer),b=c(about);
  if(!a||!b)return a||b;
  return k(a).includes(k(b))?a:k(b).includes(k(a))?b:a+'\n\n'+b;
}
// One row for each thing a member has (fixed prices, teams, Yoodle Pro). Something new later is one more row.
// body: opens in place, one at a time. go: what a tap does instead, when there's nothing to open here.
var OP_IC={
  price:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><path d="M7.5 7.5h.01"/></svg>',
  pro:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6.5a4 4 0 0 1 5-3.800l-2.700 2.700 1.800 1.800 2.700-2.700a4 4 0 0 1-5.300 4.900L7.5 18a2 2 0 0 1-3-3z"/></svg>'};
function opRow(icon,title,sub,val,body,go){
  return `<div class="op-r"><button type="button" class="op-rh"${body?' aria-expanded="false"':''} onclick="${go||'opRowTap(this)'}"><span class="op-ri">${icon}</span><span class="op-rt"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${val?`<span class="op-rv">${esc(val)}</span>`:''}<span class="op-rc" aria-hidden="true">›</span></button>${body?`<div class="op-rb" hidden>${body}</div>`:''}</div>`;
}
function opRowTap(btn){
  const open=btn.getAttribute('aria-expanded')!=='true';
  document.querySelectorAll('#op-content .op-rh[aria-expanded]').forEach(b=>{const on=open&&b===btn;b.setAttribute('aria-expanded',String(on));b.nextElementSibling.hidden=!on;});
}
// "Snow removal", "Snow removal and Lawn care", "Snow removal and 3 more"
function opNames(a){return a.length<3?a.join(' and '):`${a[0]} and ${a.length-1} more`;}
