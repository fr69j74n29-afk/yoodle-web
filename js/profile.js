// My profile screen, email preference, bio, top-bar avatar.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

async function loadProfile(){
  if(!me){document.getElementById('pnm').textContent='Demo User';return;}
  const authName=me.user_metadata?.full_name||me.email?.split('@')[0]||'Yoodler';const pic=avatarImg(me.user_metadata?.avatar_url);
  document.getElementById('pem').textContent=me.email||'';
  const av=document.getElementById('pav');
  if(pic){av.innerHTML=pic;}
if(!sb)return;
const load=++profTab.load,seq=++profTab.seq,at=Date.now(),owner=_tabOwner();profTab.at=0; // for the next tap on the tab: profFresh() (js/core-state.js)
const{data:prof}=await myProfile('rating,task_count,name,visible_on_map,last_lat,last_lng,helper_address,avatar_color,helper_categories,helper_expires_at,helper_bio,helper_rate,helper_rate_type'); // js/core-state.js
if(load<profTab.drawn||owner!==_tabOwner())return; // a newer load has drawn already, or another account is here
if(prof)profTab.drawn=load;
const name=prof?.name||authName;
document.getElementById('pnm').textContent=name;
document.getElementById('p-name').value=name;
// update avatar with DiceBear if not Google
if(!pic){
  document.getElementById('pav').innerHTML=avatarCircle(name,prof?.avatar_color,'64px','26px');
  const _topAv=document.getElementById('top-av');
  if(_topAv)_topAv.innerHTML=avatarCircle(name,prof?.avatar_color,'36px','14px');
}
// populate helper status block
updateProfileHelperBlock(prof);
loadViewStats();
renderRtwBlock(prof); // Ready to work card
renderIdvBlock(); // ID verification card + own badge
loadEmailPref();
loadBlockedList();
document.getElementById('p-rating').textContent=prof?.rating?`★ ${prof.rating}`:'';
updateNotifTip();
if(prof&&seq===profTab.seq){profTab.at=at;profTab.owner=owner;} // a failed load, or a change meanwhile: the next tap asks again
}
async function loadEmailPref(){
  const card=document.getElementById('em-card');
  if(!sb||!me){card.style.display='none';return;}
  const{data,error}=await sb.from('profiles').select('email_opt_out').eq('id',myProfileId||me.id).maybeSingle();
  if(error||!data){card.style.display='none';return;} // column not added yet → hide
  document.getElementById('em-toggle').checked=!data.email_opt_out;
  card.style.display='block';
  if(window._openEmailSettings){window._openEmailSettings=false;setTimeout(()=>{openOv('settings-sheet');card.style.borderColor='var(--purple)';},300);}
}
async function setEmailNotifications(on){
  if(!sb||!me)return;
  const t=document.getElementById('em-toggle');
  const{error}=await sb.from('profiles').update({email_opt_out:!on}).eq('id',myProfileId||me.id);
  if(error){t.checked=!on;return toast('❌ '+error.message);}
  toast(on?'📬 Email notifications on':'🔕 Email notifications off');
}
async function saveName(){ // the text about a member is in the helper profile only (js/helper-profile.js)
  if(!sb||!me)return toast('Not signed in');
  const name=document.getElementById('p-name').value.trim();
  if(!name)return toast('Display name cannot be empty');
  const{error}=await sb.from('profiles').update({name}).eq('id',myProfileId||me.id);
  if(error)return toast('❌ '+error.message);
  profStale(); // the letter in my avatar
  document.getElementById('pnm').textContent=name;
  _myNameCache={pid:myProfileId||me.id,name};
  toast('✅ Name saved!');
}
