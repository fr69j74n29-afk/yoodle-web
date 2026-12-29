// Pro mode, first set-up (29 Dec 2026): the Pro mode toggle opens this form when the member has no Pro profile yet. Same data, rules
// and terms as the set-up form on pro.yoodle.ca (openSetup / btn-save there); saved with the same upsert_my_pro_profile().
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix pms.
//
//  * Website and apps (Rhea, 29 Dec 2026). A basic Pro profile costs nothing. No plan, price or link to pro.yoodle.ca in here: paid plans
//    are sold on that site only (Apple 3.1.1; Roman, decision 1, 4 Dec 2026).
//  * PMS_IN_APP=false puts the apps back to "No Pro account on this login" (pmNoPro in js/pro-mode.js).
//  * Phone, website, licence, insurance and partner code are added on pro.yoodle.ca, not here.

const PMS_IN_APP=true;
const PMS_TERMS_URL='https://pro.yoodle.ca/terms.html'; // read and shown inside Yoodle, so there is one text to keep up to date
let PMS={uid:null,loc:null,name:''};

function pmsAllowed(){return PMS_IN_APP||!_appGuestCtx();} // _appGuestCtx: the apps, and staging ?app=1 (js/guest-map.js)

// ── Address: same format as pro.yoodle.ca (street number needed; the unit goes after the street). Pure: unit tested. ──
const PMS_UNIT=/^(unit|suite|ste\.?|apt\.?|apartment|#)\s*#?\s*/i;
function pmsUnit(v){ // '' = none, null = not a unit, else "Unit 42" / "Suite 200" / "Apt 3"
  v=String(v||'').trim().replace(/,+$/,'');if(!v)return '';
  const m=v.match(PMS_UNIT),w=m?m[1].toLowerCase():'',n=(m?v.slice(m[0].length):v).trim();
  return /^[A-Za-z0-9-]{1,10}$/.test(n)?(/^s/.test(w)?'Suite':/^a/.test(w)?'Apt':'Unit')+' '+n.toUpperCase():null;
}
function pmsWithUnit(addr,unit){if(!unit)return addr;const p=addr.split(', ');p.splice(1,0,unit);return p.join(', ');}
function pmsPullUnit(q){ // the map search doesn't know units: "42-254 Main St", "254 Main St #42", "Unit 42, 254 Main St" → {q, unit}
  let unit='',m;
  if((m=q.match(/\b(unit|suite|ste\.?|apt\.?|apartment)\s*#?\s*([A-Za-z0-9-]{1,10})\b,?/i))){unit=m[1]+' '+m[2];q=q.replace(m[0],' ');}
  else if((m=q.match(/#\s*([A-Za-z0-9-]{1,10})\b,?/))){unit=m[1];q=q.replace(m[0],' ');}
  else if((m=q.match(/^\s*([A-Za-z0-9]{1,6})\s*-\s*(\d+\s)/))){unit=m[1];q=q.replace(m[0],m[2]);}
  return{q:q.replace(/\s+,/g,',').replace(/\s{2,}/g,' ').replace(/^[\s,]+|[\s,]+$/g,''),unit};
}
function pmsAddress(it){ // a search result → {address,lat,lng}, or {error}
  const a=it.address||{};
  if(a.country_code&&a.country_code!=='ca')return{error:'Yoodle Pros is only in Canada for now. Please pick a Canadian address.'};
  if(!a.house_number||!a.road)return{error:'Please pick an address with a street number, e.g. 25 King St W, Toronto.'};
  return{address:addrDisplay([a.house_number+' '+a.road,a.neighbourhood||a.suburb||a.quarter||a.residential,a.city||a.town||a.village||a.municipality,a.state||a.province,a.postcode]),
    lat:Math.round(+it.lat*1e6)/1e6,lng:Math.round(+it.lon*1e6)/1e6};
}
// The first thing missing, as [message, field], or null. Pure: unit tested.
function pmsError(d){
  return !d.trade?['Pick your trade.','trade']:d.name.length<2||d.name.includes('@')?['Please add your name.','name']:d.biz.length<2?['Please add your business name.','biz']
    :!d.loc?['Pick your business address from the suggestions.','loc']:d.unit===null?['Enter just the unit number, e.g. 42 or Suite 200, or leave it empty.','unit']
    :!d.agreed?['Please agree to the Yoodle Pro Terms.','ok']:null;
}

const pmsAddr=makeAddrSearch({sugId:'pms-sugg',statusId:'pms-locst',pickFn:'pmsPick',noResults:'No addresses found. Try the street name and city.',format:jobAddrFormat});
function pmsVal(k){return (document.getElementById('pms-'+k)?.value||'').trim();}
function pmsErr(t){const e=document.getElementById('pms-err');if(e)e.textContent=t||'';}
function pmsLocNote(t,cls){const s=document.getElementById('pms-locst');s.textContent=t;s.className='loc-status '+cls;}

async function pmsOpen(){
  if(!sb||!me)return;
  const uid=me.id,old=document.getElementById('pm-setup');
  if(old&&PMS.uid===uid){openOv('pm-setup');return;} // closed by accident: what they typed is still there
  if(old)old.remove();
  if(!PRO_TRADES)await pmLoad(); // also loads the list of trades
  const name=await getMyName().catch(()=>null);
  if(me?.id!==uid||document.getElementById('pm-setup'))return;
  if(!PRO_TRADES||!Object.keys(PRO_TRADES).length)return toast('Couldn\u2019t load the list of trades. Check your connection and try again.');
  PMS={uid,loc:null,name:name||''};
  const by=lic=>Object.keys(PRO_TRADES).filter(k=>PRO_TRADES[k].lic===lic).sort((a,b)=>PRO_TRADES[a].label.localeCompare(PRO_TRADES[b].label))
    .map(k=>`<option value="${esc(k)}">${esc(PRO_TRADES[k].emoji+' '+PRO_TRADES[k].label)}</option>`).join('');
  const f=(k,label,html)=>`<div class="pmh-f"><label class="form-lbl" for="pms-${k}">${label}</label>${html}</div>`;
  const ov=document.createElement('div');ov.id='pm-setup';ov.className='modal-ov';
  ov.addEventListener('click',e=>{if(e.target===ov)closeOv('pm-setup');});
  for(const t of ['input','change'])ov.addEventListener(t,()=>pmsErr(''),true);
  ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="Set up your Pro profile"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px"><div style="font-size:22px;font-weight:800">Set up your Pro profile</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('pm-setup')">✕</button></div>
    <div class="pmh-sub">For tradespeople. Takes about 2 minutes. Once we approve it, homeowners near you see your pin on the Yoodle map.</div>
    ${f('trade','Your main trade',`<select class="form-inp" id="pms-trade"><option value="">Choose your trade</option><optgroup label="Licensed trades">${by(true)}</optgroup><optgroup label="Other trades">${by(false)}</optgroup></select>
      <div class="pmh-sub" id="pms-lic" style="display:none;margin:6px 0 0">You can start without adding your licence. We may ask for it later.</div>`)}
    ${f('name','Your name',`<input class="form-inp" id="pms-name" maxlength="60" autocomplete="name" placeholder="First and last name" value="${esc(PMS.name.includes('@')?'':PMS.name)}">`)}
    ${f('biz','Business name','<input class="form-inp" id="pms-biz" maxlength="80" autocomplete="organization" placeholder="e.g. Smith Plumbing">')}
    ${f('loc','Business address',`<div style="position:relative"><input class="form-inp" id="pms-loc" autocomplete="off" placeholder="e.g. 25 King St W, Toronto" oninput="pmsLocInput(this.value)" onblur="setTimeout(()=>closeOv('pms-sugg'),200)">
      <div class="loc-suggestions" id="pms-sugg"></div></div><div class="loc-status" id="pms-locst" role="status"></div>
      <div class="pmh-sub" style="margin:6px 0 0"><b>Everyone can see this address</b>, on your Pro profile and on the map. Use the one on your invoices.</div>`)}
    ${f('unit','Unit or suite (optional)','<input class="form-inp" id="pms-unit" maxlength="20" autocomplete="address-line2" placeholder="e.g. 42" oninput="pmsLocShow()">')}
    ${f('km','How far will you travel?',`<select class="form-inp" id="pms-km">${PM_KM.map(k=>`<option value="${k}"${k===25?' selected':''}>Up to ${k} km</option>`).join('')}</select>`)}
    ${f('bio','About your work (optional)','<textarea class="form-ta" id="pms-bio" maxlength="500" rows="4" placeholder="Years in the trade, what you do, areas you cover"></textarea>')}
    <label class="pmh-chk" style="align-items:flex-start"><input type="checkbox" id="pms-ok"><span>I agree to the Yoodle Pro Terms, including that my <b>business address is shown publicly</b>.</span></label>
    <button type="button" class="pf-btn sec" style="margin:8px 0 14px" onclick="pmsTerms()">Read the Pro Terms</button>
    <button class="pf-btn" id="pms-go" onclick="pmsSave()">Create my Pro profile</button><div class="pmh-err" id="pms-err" role="alert"></div></div>`;
  document.body.appendChild(ov);
  document.getElementById('pms-trade').addEventListener('change',e=>{document.getElementById('pms-lic').style.display=PRO_TRADES[e.target.value]?.lic?'':'none';});
  openOv('pm-setup');
}
function pmsDrop(){document.getElementById('pm-setup')?.remove();document.getElementById('pm-terms')?.remove();PMS={uid:null,loc:null,name:''};} // saved, or signed out

function pmsLocInput(v){
  PMS.loc=null;
  const p=pmsPullUnit(v.trim()),u=document.getElementById('pms-unit');
  if(p.unit&&!u.value.trim())u.value=pmsUnit(p.unit)||p.unit;
  pmsLocNote(p.q.length>=3?'Searching…':'','loading');pmsAddr.input(p.q);
}
function pmsLocShow(){if(PMS.loc)pmsLocNote('✓ '+pmsWithUnit(PMS.loc.address,pmsUnit(pmsVal('unit'))||''),'verified');}
function pmsPick(i){
  const it=pmsAddr.item(i);if(!it)return;
  const l=pmsAddress(it);closeOv('pms-sugg');
  if(l.error){PMS.loc=null;return pmsLocNote(l.error,'manual');}
  PMS.loc=l;document.getElementById('pms-loc').value=l.address;pmsErr('');pmsLocShow();
}

// The Pro Terms from pro.yoodle.ca as plain text: always the current version, and no links out of the app
async function pmsTerms(){
  let ov=document.getElementById('pm-terms');
  if(!ov){
    ov=document.createElement('div');ov.id='pm-terms';ov.className='modal-ov';ov.style.zIndex='100000'; // above the form
    ov.addEventListener('click',e=>{if(e.target===ov)closeOv('pm-terms');});
    document.body.appendChild(ov);
  }
  const draw=html=>{ov.innerHTML=`<div class="modal-sheet" role="dialog" aria-label="Yoodle Pro Terms"><div class="modal-handle"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px"><div style="font-size:22px;font-weight:800">Yoodle Pro Terms</div>
      <button type="button" class="x-btn" aria-label="Close" onclick="closeOv('pm-terms')">✕</button></div>${html}</div>`;};
  draw(spin());openOv('pm-terms');
  try{
    const r=await fetch(PMS_TERMS_URL);if(!r.ok)throw new Error('HTTP '+r.status);
    const main=new DOMParser().parseFromString(await r.text(),'text/html').querySelector('main');
    const rows=main?[...main.querySelectorAll('h2,p,li')]:[];if(rows.length<10)throw new Error('terms not found on the page');
    draw(rows.map(e=>{const t=esc(e.textContent.replace(/\s+/g,' ').trim());
      return e.tagName==='H2'?`<div style="font-size:17px;font-weight:800;margin:18px 0 6px">${t}</div>`:`<div class="pf-d" style="font-size:15px;line-height:1.55;margin:0 0 8px${e.tagName==='LI'?';padding-left:14px':''}">${e.tagName==='LI'?'• ':''}${t}</div>`;}).join('')
      +'<button class="pf-btn" style="margin-top:12px" onclick="closeOv(\'pm-terms\')">Done</button>');
  }catch(e){console.warn('[pro setup] terms',e);draw('<div class="pf-d" style="font-size:15px;margin-bottom:14px">Couldn\u2019t load the terms. Check your connection and try again.</div><button class="pf-btn" onclick="pmsTerms()">Try again</button>');}
}

async function pmsSave(){
  const btn=document.getElementById('pms-go');if(!sb||!me||btn.disabled)return;
  const uid=me.id,d={trade:pmsVal('trade'),name:pmsVal('name'),biz:pmsVal('biz'),loc:PMS.loc,unit:pmsUnit(pmsVal('unit')),agreed:document.getElementById('pms-ok').checked};
  const bad=pmsError(d);
  if(bad){pmsErr(bad[0]);document.getElementById('pms-'+bad[1]).scrollIntoView({block:'center',behavior:'smooth'});return toast(bad[0]);} // the message is under the button: say it here too
  pmsErr('');btn.disabled=true;btn.textContent='Saving…';
  const fail=t=>{btn.disabled=false;btn.textContent='Create my Pro profile';pmsErr(t);};
  const none='Couldn\u2019t save. Check your connection and try again.';
  let made=false,r;
  try{
    r=await pmFetch(uid); // made on pro.yoodle.ca meanwhile, or by an earlier try whose answer got lost? Never write over it
    if(me?.id!==uid)return;
    if(!r.pro){
      if(d.name!==PMS.name){
        const{error}=await sb.from('profiles').update({name:d.name}).eq('id',myProfileId||uid);
        if(error)return fail(/words/i.test(error.message)?'Your name contains words that aren\u2019t allowed on Yoodle.':none);
        PMS.name=d.name;_myNameCache=null;
      }
      const{error}=await sb.rpc('upsert_my_pro_profile',pmSaveArgs({trades:[d.trade],address:pmsWithUnit(d.loc.address,d.unit),lat:d.loc.lat,lng:d.loc.lng,pro_terms_version:PM_TERMS},r.cred,
        {name:d.biz,km:+pmsVal('km'),bio:pmsVal('bio')}));
      if(error)return fail(/suspended/i.test(error.message)?'Your account is suspended.':/words/i.test(error.message)?'Your profile contains words that aren\u2019t allowed on Yoodle.'
        :/terms/i.test(error.message)?'The Yoodle Pro Terms have changed. Please update Yoodle and try again.':none);
      made=true;
      r=await pmFetch(uid);
    }
  }catch(e){
    console.warn('[pro setup]',e);if(!made)return fail(none);r=null;
  }
  if(me?.id!==uid)return;
  closeOv('pm-setup');pmsDrop();
  if(!r?.pro){toast('✅ Your Pro profile is saved. Turn on Pro mode to use it.');return;}
  PM_SEQ++;PM={owner:uid,pro:r.pro,cred:r.cred,failed:false};
  pmSave(true);pmApply(true);
  if(document.getElementById('app-profile').classList.contains('active'))loadProfile();else pmRender();
  toast(!made?'You already have a Pro profile. Pro mode is on':r.pro.status==='approved'?'🎉 Your Pro profile is live':'🎉 Your Pro profile is ready. Homeowners see your pin once we approve it.');
}
