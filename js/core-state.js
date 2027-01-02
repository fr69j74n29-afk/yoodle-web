// Shared app state used across features (Supabase client, signed-in user, map, location).
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let sb, me, myProfileId, activeJob, mapCatFilter='all', listCatFilter='all';
let ratingTaskId=null, ratingRatedId=null, selectedRating=0;
let map, userMarker, radiusCircle, jobMarkers=[], allJobs=[], myAppliedTaskIds=new Set();
let userLat=null, userLng=null;
const MAP_BLANK_CENTER={lat:56,lng:-96}; // drawing only, behind the home-base screen (no Toronto default): never used to load data
let _needHome=false,_homeWantGps=false,myHomeHasAddr=false; // home base: see HOME BASE below
let myHomeKnown=false,myHomeLat=null,myHomeLng=null; // saved home base as loaded by startupChecks (GPS updates it: js/location.js _saveLastGps)
let gpsLat=null, gpsLng=null, locVerified=false;

// Tab lists (idea board #9, 27 Nov 2026): Messages and Activity keep what they last showed. Opening the tab shows it
// straight away (no spinner); within a minute of the last load there's no call at all; otherwise it reloads in the
// background and redraws only if something changed. Any direct loadMessages() / loadMyJobs() call (after an action,
// a realtime message, closing a chat) always reloads, so actions don't need to mark anything. Keyed by account:
// another account never sees the last one's list, and signOut() clears them (tabClearAll).
const TAB_FRESH_MS=60000;
const tabCache={messages:{at:0,owner:null,el:'conversations-list'},myjobs:{at:0,owner:null,el:'my-grid'}};
function _tabOwner(){return me?(myProfileId||me.id):null;}
// Opened from the nav: true when the list on screen is this account's and under a minute old (skip the reload)
function tabFresh(k){const c=tabCache[k];return !!c.owner&&c.owner===_tabOwner()&&Date.now()-c.at<TAB_FRESH_MS;}
// Start of a load: spinner only if nothing of this account's is on screen. Returns true if a list is showing.
function tabBegin(k,el){
  const c=tabCache[k];c.seq=(c.seq||0)+1; // this load's id: tabCurrent() drops a result once a newer load has started
  if(c.owner&&c.owner===_tabOwner()&&el._tabHtml!=null)return true;
  el._tabHtml=null;el.innerHTML=spin();return false;
}
// End of a load: draw html unless it's what's already there. Returns true if it redrew.
function tabShow(k,el,html){
  const c=tabCache[k];c.at=Date.now();c.owner=_tabOwner();
  if(el._tabHtml===html)return false;
  el.innerHTML=html;el._tabHtml=html;return true;
}
// A failed load: keep the list on screen if there is one, else show the error. Not counted as fresh.
// After an await in a load: false if another load of the same tab started meanwhile (its result is newer, keep it).
function tabCurrent(k,id){return tabCache[k].seq===id;}
function tabError(k,el,html){if(el._tabHtml==null)el.innerHTML=html;}
// Profile (Roman, 1 Jan 2027): a tap on the Profile tab within 5 min of the last load shows the screen as it is, no calls. Only that
// tap: nav('profile') from anywhere else always loads. profStale(): my profile changed without that (js/helper-profile.js,
// js/profile.js, js/ready-to-work.js), or a card on it couldn't load or shows an unfinished ID check (js/id-verification.js).
const PROF_FRESH_MS=300000;
const profTab={at:0,owner:null,seq:0,load:0,drawn:0}; // load: counts loadProfile() calls; drawn: the newest one that drew my profile
function profStale(){profTab.at=0;profTab.seq++;} // seq: a load already on its way doesn't count as new
function profFresh(){return !!profTab.at&&profTab.owner===_tabOwner()&&Date.now()-profTab.at<PROF_FRESH_MS&&(!_idvRow||_idvRow.status==='verified');}
function tabClearAll(){ // seq: a load still on its way is dropped, or it would be drawn for the next account
  profStale();if(typeof opForget==='function')opForget(); // opened profiles (js/other-profile.js)
  Object.values(tabCache).forEach(c=>{c.at=0;c.owner=null;c.kept=null;c.busy=0;c.seq=(c.seq||0)+1;const el=document.getElementById(c.el);if(el){el._tabHtml=null;el.innerHTML='';}});
}
// Something changed elsewhere (a new message, an action on another screen): the next visit reloads. No args = both.
function tabDirty(...ks){
  if((!ks.length||ks.includes('myjobs'))&&typeof mapStale==='function')mapStale(); // my own job pins too (js/map-data.js)
  (ks.length?ks:Object.keys(tabCache)).forEach(k=>{const c=tabCache[k];if(!c)return;c.at=0;c.dirt=(c.dirt||0)+1;if(c.kept)c.kept.at=0;});}
// The chat list refreshUnreadCount() (js/realtime.js) downloads for the unread dot, at start-up too, is kept (31 Dec 2026):
// opening Messages draws it instead of downloading the same list again (loadMessages(true), js/messages.js). In memory only.
// at: when it was asked for, 0 = something changed since: still shown at once, but reloaded behind it.
function tabKeep(k,owner,at,rows){if(owner===_tabOwner())tabCache[k].kept={owner,at,...rows};}
// The kept rows, if they're this account's and there's no list on screen that is as new
function tabKept(k,el){const c=tabCache[k],r=c.kept;return r&&r.owner===_tabOwner()&&(c.owner!==r.owner||el._tabHtml==null||r.at>c.at)?r:null;}
// Messages: what the list was drawn from (chat, last message time, unread). refreshUnreadCount() compares it with
// the get_conversations result it already fetches, so a change seen by the 60 s poll marks the list for reload.
// The get_conversations rows a member can open, for the list and the unread dot: Yoodi's chat only while she's switched
// on. (Contact chats are always reachable: in the Contacts tab with js/contacts.js, else as normal chats in Messages.)
// Same rule in loadMessages() and refreshUnreadCount(), so the dot never counts a chat that can't be opened.
function convReachable(rows){
  return (rows||[]).filter(c=>!(c.task_type==='yoodi_chat'&&window.YOODI&&YOODI.disabled));
}
function tabConvSig(rows){return (rows||[]).map(c=>c.conversation_id+':'+(c.last_msg_created_at||'')+':'+(c.has_unread?1:0)).join('|');}

// ── Location privacy (1 Dec 2026, supabase/migrations/20261201_002_location_functions.sql) ──
// Exact location fields (tasks.lat/lng/address; profiles helper_lat/lng, helper_address, last_lat/lng, phone) are read
// through the functions below, never selected from the tables, and never with select('*').
// Task columns the site selects (everything except lat, lng, address). A new tasks column: add it here.
const TASK_COLS='id,poster_id,title,description,price,category,status,claimer_id,created_at,doer_id,expires_at,location_verified,'+
  'completed_at,url,type,show_on_map,is_ai_repost,cancelled_at,cancelled_by,expiry_reminder_for,expired_push_at,hire_kind,ext_company,'+
  'ext_job_type,updated_at,end_date_chosen,private_for,offer_declined_at,from_offer,offered_at';
const PROFILE_PRIVATE=['helper_lat','helper_lng','helper_address','last_lat','last_lng','phone'];
// Own profile row, same result shape as sb.from('profiles').select(cols).eq('id',pid).maybeSingle(): readable columns
// from the table, the private ones from profile_location() (self or admin only).
async function myProfile(cols,pid){
  pid=pid||myProfileId||me.id;
  const want=cols.split(',').map(s=>s.trim()).filter(Boolean);
  const pub=want.filter(c=>!PROFILE_PRIVATE.includes(c)), priv=want.filter(c=>PROFILE_PRIVATE.includes(c));
  const[a,b]=await Promise.all([
    sb.from('profiles').select(pub.length?pub.join(','):'id').eq('id',pid).maybeSingle(),
    priv.length?sb.rpc('profile_location',{p_ids:[pid]}):Promise.resolve({data:[]})
  ]);
  if(a.error||!a.data)return a;
  if(b.error)return{data:null,error:b.error};
  const loc=(b.data||[])[0]||{}, out={...a.data};
  priv.forEach(c=>{out[c]=loc[c]??null;});
  return{data:out,error:null};
}
// Adds lat / lng / address to task rows in a query result ({data,error}; data a row or a list). Exact for jobs you
// take part in (task_location: poster, helper, private offer, assigned) or admins; otherwise the map's shifted spot
// and area (task_public_location), or nothing for rows neither returns.
async function addTaskLocation(res){
  if(!res||res.error||!res.data)return res;
  const rows=Array.isArray(res.data)?res.data:[res.data];
  const ids=[...new Set(rows.map(r=>r&&r.id).filter(Boolean))];
  if(!ids.length)return res;
  const loc={};
  try{
    const{data:mine,error:e1}=me?await sb.rpc('task_location',{p_ids:ids}):{data:[]};
    if(e1)res.locError=true; // js/map-data.js: don't keep these rows as fresh
    (mine||[]).forEach(l=>{loc[l.id]=l;});
    const rest=ids.filter(id=>!loc[id]);
    if(rest.length){const{data:pub,error:e2}=await sb.rpc('task_public_location',{p_ids:rest});if(e2)res.locError=true;(pub||[]).forEach(l=>{loc[l.id]=l;});}
  }catch(e){res.locError=true;console.warn('task location',e);}
  rows.forEach(r=>{if(!r)return;const l=loc[r.id];r.lat=l?l.lat:null;r.lng=l?l.lng:null;r.address=l?l.address:null;});
  return res;
}
