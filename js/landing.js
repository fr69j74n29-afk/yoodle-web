// Signed-out landing page, guest job draft, sign-in sheet.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

// ── SIGNED-OUT LANDING + GUEST POST DRAFT ── write first, sign in to publish
const GUEST_DRAFT_KEY='yoodle_post_draft';
const GUEST_DRAFT_TTL=24*60*60*1000;
function _readGuestDraft(){try{return JSON.parse(localStorage.getItem(GUEST_DRAFT_KEY)||'null');}catch(e){return null;}}
function openGuestPost(){
  closeAuthSheet(); // 28 Nov fix: desktop sign-in box shares the left column, so close it or the form opens hidden behind it
  _agShowLanding(true); // app guest mode (Step 6): the job form lives in the landing view
  const d=_readGuestDraft();
  if(d){document.getElementById('g-title').value=d.title||'';document.getElementById('g-desc').value=d.desc||'';document.getElementById('g-budget').value=d.budget||'';}
  document.getElementById('ga-landing').classList.add('ga-posting'); // hides the landing text (phone: and the map); desktop keeps the map
  document.getElementById('ga-post').hidden=false;
  document.getElementById('view-auth').scrollTop=0;
  setTimeout(()=>document.getElementById('g-title').focus(),60);
}
function closeGuestPost(){
  document.getElementById('ga-post').hidden=true;
  document.getElementById('ga-landing').classList.remove('ga-posting');
  document.getElementById('view-auth').scrollTop=0;
  _agShowLanding(false); // app guest mode: back to the map
}
// App guest mode (Step 6): the landing view is used only for the job form; otherwise the member map shows.
function _agShowLanding(on){
  if(!window._appGuest)return;
  document.getElementById('view-auth').style.display=on?'flex':'none';
  document.getElementById('view-main').style.display=on?'none':'flex';
  document.documentElement.classList.toggle('on-landing',on);
}
function saveGuestPost(){
  const title=document.getElementById('g-title').value.trim();
  const desc=document.getElementById('g-desc').value.trim();
  const budget=document.getElementById('g-budget').value;
  if(!title)return toast('Add a job title!');
  if(!desc)return toast('Describe the job!');
  try{localStorage.setItem(GUEST_DRAFT_KEY,JSON.stringify({title,desc,budget,ts:Date.now()}));}
  catch(e){return toast('⚠️ Could not save your draft. Sign in and post from the app');}
  document.getElementById('ga-cta-t').textContent='Continue your job';
  openAuthSheet('post');
}
const AFTER_LOGIN_KEY='yoodle_after_login';
// Onboarding path: which landing choice led to sign-in. Saved here, sent once after sign-in
// by recordOnboardPath() → set_onboard_path() (write-once, only for accounts < 24 h old).
const ONBOARD_KEY='yoodle_onboard';
function openAuthSheet(mode){
  try{if(mode==='helper')localStorage.setItem(AFTER_LOGIN_KEY,'helper');else localStorage.removeItem(AFTER_LOGIN_KEY);}catch(e){}
  try{localStorage.setItem(ONBOARD_KEY,JSON.stringify({p:mode==='post'?'post_job':mode==='helper'?'find_work':'sign_in',ts:Date.now()}));}catch(e){}
  const h=document.getElementById('ga-sheet-h'),p=document.getElementById('ga-sheet-p'),dc=document.getElementById('ga-draft');
  dc.style.display='none';
  const ab=document.getElementById('btn-apple');if(ab)ab.style.display=(_nativeSocial()||!IS_NATIVE)?'flex':'none'; // website: Apple's web sign-in (12 Dec 2026); app: only with the native plugin
  if(mode==='post'){
    const d=_readGuestDraft();
    h.textContent='Almost done!';
    p.textContent="Sign in so neighbours can reply to you. Your job is saved. You'll pin your location and post it right after.";
    if(d){
      document.getElementById('ga-draft-t').textContent=d.title;
      document.getElementById('ga-draft-m').textContent=d.budget?('$'+d.budget+' · ready to post'):'ready to post';
      dc.style.display='flex';
    }
  }else if(mode==='helper'){
    h.textContent='Find work nearby';
    p.textContent="Sign in and we'll take you straight to your helper profile. Neighbours nearby can then find and message you.";
  }else{
    h.textContent='Welcome back';
    p.textContent='Sign in to Yoodle. No passwords needed.';
  }
  // Desktop: sign-in takes the left column in place of the landing text / job form; the map stays (Roman, 27 Nov).
  // Phone: bottom sheet over a dimmed page, as before.
  const sheet=document.getElementById('ga-sheet'),landing=document.getElementById('ga-landing');
  // App guest mode (Step 6), on the map: bottom sheet over the map (the landing view is hidden).
  const vm=document.getElementById('view-main');
  if(window._appGuest&&vm&&vm.style.display!=='none'){
    const dim=document.getElementById('ga-dim');
    if(!_gaDimHome)_gaDimHome={p:dim.parentElement,n:dim.nextSibling};
    vm.appendChild(dim);dim.after(sheet);
    openOv('ga-dim');openOv('ga-sheet');
    return;
  }
  if(landing&&window.matchMedia('(min-width:900px)').matches){
    if(sheet.parentElement!==landing)landing.appendChild(sheet);
    landing.classList.add('ga-signing');
    openOv('ga-sheet');
    document.getElementById('view-auth').scrollTop=0;
    return;
  }
  _gaSheetHome();
  openOv('ga-dim');
  openOv('ga-sheet');
}
// Put the sheet back in its own place (after #ga-dim) for the phone bottom sheet.
let _gaDimHome=null; // where #ga-dim lives in the landing view (app guest mode moves it onto the map)
function _gaSheetHome(){const d=document.getElementById('ga-dim');if(_gaDimHome&&d&&d.parentElement!==_gaDimHome.p)_gaDimHome.p.insertBefore(d,_gaDimHome.n&&_gaDimHome.n.parentNode===_gaDimHome.p?_gaDimHome.n:null);const sheet=document.getElementById('ga-sheet'),dim=document.getElementById('ga-dim');if(sheet&&dim&&sheet.previousElementSibling!==dim)dim.after(sheet);}
function closeAuthSheet(){
  closeOv('ga-dim');
  closeOv('ga-sheet');
  document.getElementById('ga-landing')?.classList.remove('ga-signing'); // desktop: back to the landing text or the job form
  _gaSheetHome();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAuthSheet();});
function restoreGuestDraft(){
  let intent=null;try{intent=localStorage.getItem(AFTER_LOGIN_KEY);localStorage.removeItem(AFTER_LOGIN_KEY);}catch(e){}
  if(intent==='helper'){helperEnteredFromFork=true;nav('helper');toast('👋 Welcome! Set up your helper profile so neighbours can find you');return;}
  const d=_readGuestDraft();
  try{localStorage.removeItem(GUEST_DRAFT_KEY);}catch(e){}
  if(!d||!d.title||Date.now()-(d.ts||0)>GUEST_DRAFT_TTL)return;
  nav('postjob'); // resetPost() runs inside nav: fill fields after it
  document.getElementById('p-title').value=d.title;
  document.getElementById('p-desc').value=d.desc||'';
  document.getElementById('p-budget').value=d.budget||'';
  toast('📍 Almost there. Add your location and tap Post Job');
}
