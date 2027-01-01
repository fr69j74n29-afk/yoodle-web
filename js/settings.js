// Settings sheet and account deletion.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

function openDeleteAccount(){
  const i=document.getElementById('del-inp');i.value='';
  document.getElementById('del-go').disabled=true;
  openOv('del-ov');
  setTimeout(()=>i.focus(),60);
}
function openSettings(){openOv('settings-sheet');loadEmailPref();loadBlockedList();}
// Profile hero "Edit profile ›": Settings opens with the name/bio card at the top
function openEditProfile(){openSettings();setTimeout(()=>{const el=document.getElementById('p-name');if(el){el.scrollIntoView({block:'nearest'});try{el.focus({preventScroll:true});}catch(e){}}},350);}
function closeSettings(){closeOv('settings-sheet');}
function closeDeleteAccount(){closeOv('del-ov');}
async function confirmDeleteAccount(){
  if(document.getElementById('del-inp').value.trim().toUpperCase()!=='DELETE')return;
  if(!sb||!me)return toast('Sign in first');
  const btn=document.getElementById('del-go');btn.disabled=true;btn.textContent='Deleting…';
  // Job alerts subscription: stop it renewing first (js/job-alerts.js)
  if(!await jaStopRenewal()){btn.disabled=false;btn.textContent='Delete forever';return toast('❌ Couldn\u2019t cancel your Job alerts subscription, so your account wasn\u2019t deleted. Please try again.');}
  const{error}=await sb.rpc('delete_my_account');
  if(error){btn.disabled=false;btn.textContent='Delete forever';return toast('❌ '+error.message);}
  // Account is gone: clear this device's Yoodle data (keep theme choice) and return to the landing
  try{Object.keys(localStorage).filter(k=>k.startsWith('yoodle')&&k!=='yoodle-theme').forEach(k=>localStorage.removeItem(k));}catch(e){}
  closeDeleteAccount();btn.textContent='Delete forever';
  if(window.ksWipe)ksWipe(); // chats kept on this device (js/chat-store.js)
  closeAllMemberOverlays(); // Settings and anything else open: the account is gone (js/session.js)
  oneSignalLogout();
  // App (and staging ?app=1): signing out reloads into guest mode (js/guest-map.js), possibly while signOut() is still
  // running, so leave the message for after the reload first.
  const appGuest=typeof _appGuestCtx==='function'&&_appGuestCtx();
  if(appGuest){try{sessionStorage.setItem('yoodle_reload_toast',JSON.stringify({msg:'Your account has been deleted',ts:Date.now()}));}catch(e){}}
  // signOut() returns {error} (doesn't throw) and keeps the session if the logout call fails (network, 5xx), and
  // signOut({scope:'local'}) still calls the server. If it fails, remove the stored session ourselves, so a deleted
  // member is never left signed in on this device (the app's storage is native Preferences, js/auth.js).
  let so;try{so=await sb.auth.signOut();}catch(e){so={error:e};}
  if(so&&so.error){
    try{const a=sb.auth,k=a.storageKey;if(a.storage&&k)for(const x of[k,k+'-code-verifier',k+'-user'])await a.storage.removeItem(x);}catch(e){}
    try{await sb.auth.signOut({scope:'local'});}catch(e){} // fires the sign-out event where it can
  }
  me=null;myProfileId=null;_myNameCache=null;
  if(appGuest){location.reload();return;} // start clean in guest mode (if the sign-out event hasn't reloaded already)
  showAuthScreen();
  toast('Your account has been deleted');
}
