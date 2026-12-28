// Save for later, and the Share card (26 Dec 2026, Roman).
//
// How it fits in:
//  * A job (js/job-detail.js) and a helper or Pro (js/other-profile.js) have two buttons beside the X. Save: one tap, saved.
//    Share: a card with the people, groups and teams to send it to (js/share-card.js) and "Share outside Yoodle", the phone's own share
//    sheet. With nobody to send it to, that sheet opens right away.
//  * Saved is private: only the person who saved something sees it, and nobody is told. Table saved_items, own rows only.
//  * The ids come with the switches when the app opens (my_switches(), js/session.js), so the map can mark them without another call.
//  * Shown in three places: a small bookmark at the top left of the pin (js/map-pins.js; the only corner no other mark uses), the same
//    bookmark in lists (js/list-view.js, js/job-detail.js), and the Saved list at the top of Activity (js/my-jobs.js).
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.svX)…). Prefix sv.

var SV={on:false,ids:new Set(),rows:null,all:false,seq:0,item:null,busy:false};
var SV_MARK='<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.500h12v17l-6-4.500-6 4.500z"/></svg>';
var SV_LINE=SV_MARK.replace('fill="currentColor"','fill="none"').replace('stroke-width="2"','stroke-width="2.2"');
var SV_OUT='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
.sv-pin{position:absolute;top:-7px;left:-7px;width:18px;height:18px;border-radius:50%;background:#fff;color:#1F3D2B;box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center}
.sv-pin svg{width:10px;height:10px;display:block}
.sv-in{display:inline-flex;margin-left:6px;color:var(--lime);vertical-align:-1px}
.sv-in svg{width:13px;height:13px}
#sv-list:not(:empty){margin:12px 0 22px}
#sv-list:not(:empty)~#my-grid .mj-none{display:none}
.sv-row{display:flex;align-items:center;margin-bottom:10px;border:1.5px solid var(--border);border-radius:14px;background:var(--surface)}
.sv-open{flex:1;min-width:0;display:flex;align-items:center;gap:12px;min-height:64px;padding:10px 0 10px 14px;border:none;background:none;color:var(--text);font-family:'Nunito',sans-serif;text-align:left;cursor:pointer}
.sv-open>span:last-child{flex:1;min-width:0}
.sv-open b{display:block;font-size:16px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.sv-open small{display:block;font-size:14px;font-weight:700;color:var(--muted);line-height:1.35;overflow-wrap:anywhere}
.sv-open small.soon{color:var(--orange);font-weight:800}
.sv-e{width:44px;height:44px;flex:none;border-radius:50%;background:rgba(249,115,22,.15);display:flex;align-items:center;justify-content:center;font-size:22px}
.sv-off{flex:none;width:52px;height:52px;padding:0;border:none;background:none;color:var(--lime);cursor:pointer}
.sv-off svg{width:22px;height:22px;display:block;margin:auto}
.sv-what{display:flex;align-items:center;gap:12px;margin:14px 0 16px;padding:12px 14px;border:1.5px solid var(--border);border-radius:14px;background:var(--surface2)}
.sv-what b{display:block;font-size:16px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.sv-what small{display:block;font-size:14px;font-weight:700;color:var(--muted);overflow-wrap:anywhere}
.sv-what>span:last-child{min-width:0}`;
  document.head.appendChild(s);
})();

// ---------- what is saved ----------
// js/session.js mySwitches(): ids is missing when the database part isn't there or didn't answer. Then nothing here shows.
function svInit(ids){
  SV.on=Array.isArray(ids);SV.ids=new Set(SV.on?ids:[]);
  if(SV.ids.size)_svDraw();
  if(_svView())svLoad(); // Activity was opened before the answer came
}
function _svView(){return !!document.getElementById('app-myjobs')?.classList.contains('active');}
function svReset(){SV.on=false;SV.ids=new Set();SV.rows=null;SV.all=false;SV.seq++;SV.item=null;_svPut('');} // signed out (js/session.js)
function svHas(id){return SV.ids.has(id);}
function svPin(ids){return (Array.isArray(ids)?ids:[ids]).some(svHas)?`<span class="sv-pin" title="Saved">${SV_MARK}</span>`:'';} // one pin, or a bubble with several
function svIn(id){return svHas(id)?`<span class="sv-in" title="Saved">${SV_MARK}</span>`:'';}
function _svDraw(){
  ['m-save','op-save-btn'].forEach(i=>{const b=document.getElementById(i);if(b&&b.dataset.id)_svFace(b);});
  if(map&&typeof renderMapPins==='function')renderMapPins();if(document.getElementById('app-list')?.classList.contains('active')&&typeof renderListTabContent==='function')renderListTabContent();}

async function _svSet(kind,id,on){
  if(SV.busy||!SV.on)return false;
  SV.busy=true;
  const col=kind==='job'?'task_id':'helper_id';
  let r;
  try{r=on?await sb.from('saved_items').insert({[col]:id}):await sb.from('saved_items').delete().eq(col,id);}catch(e){r={error:e};}
  SV.busy=false;
  if(r.error&&!(on&&r.error.code==='23505')){toast('❌ Could not save. Check your connection and try again');return false;} // 23505: saved already, on another phone
  if(on)SV.ids.add(id);else SV.ids.delete(id);
  _svDraw();
  if(_svView())svLoad();else tabDirty('myjobs'); // Activity loads again the next time it's opened
  return true;
}

// ---------- the Share card ----------
function _svJobPic(j){return `<span class="sv-e">${isAgencyJob(j)?'💼':CAT_EMOJI[j.category]||ysEmoji(j.category)||'📋'}</span>`;}
function _svJobSub(j){return [jobPay(j),helperShareArea(j.address||'').replace(/^my area$/,'')].filter(Boolean).join(', ');}
// Its own sheet, over a job (1000) and a profile (1100). Not the one of js/contacts.js: that may hold the card a profile was opened from.
function _svSheet(h){
  let el=document.getElementById('sv-sheet');
  if(!el){
    el=document.createElement('div');el.className='modal-ov';el.id='sv-sheet';el.style.zIndex=1150;
    el.onclick=e=>{if(e.target===el||e.target.closest('.ct-x button'))closeOv('sv-sheet');};
    el.innerHTML='<div class="modal-sheet" role="dialog" aria-modal="true" aria-label="Share"><div class="modal-handle"></div><div class="ct-x"><button type="button" class="x-btn" aria-label="Close">✕</button></div><div id="sv-body"></div></div>';
    document.getElementById('op-modal').after(el);
  }
  document.getElementById('sv-body').innerHTML=h;
  openOv('sv-sheet');
}
// true: the card is open. false: share outside right away.
function svShare(kind,x,out){
  const pid=me&&(myProfileId||me.id),who=kind==='job'?x.poster_id:x.id;
  if(!pid||(kind==='job'&&x.status==='offered'))return false;
  if(!window.shOn||!shOn(who))return false; // nobody to send it to (js/share-card.js)
  const name=kind==='job'?x.title:x.name,item=SV.item={kind,id:x.id,out,name,not:who,
    url:'https://yoodle.ca/'+(kind==='job'?'job.html?job='+x.id:x.pro?`?helper=${x.id}&s=pro`:'helpers/'+x.id)};
  _svSheet(`<div class="modal-title">Share</div><div class="sv-what">${kind==='job'?_svJobPic(x)+`<span><b>${esc(name)}</b><small>${esc(_svJobSub(x))}</small></span>`
    :avatarCircle(name,null,'44px','18px')+`<span><b>${esc(name)}</b><small>${esc(x.sub)}</small></span>`}</div>`
    +shOpenRow(item)+`<div id="sv-opts"><button type="button" class="pn-opt" onclick="svOut()">${SV_OUT}<span>Share outside Yoodle<small>${navigator.share?'Text, WhatsApp, email and more':'Copy the link'}</small></span></button></div>`);
  return true;
}
function svOut(){const i=SV.item;closeOv('sv-sheet');if(i)i.out();}

// ---------- the Save button beside Share, on a job and a profile ----------
// One tap saves, another removes (Roman, 26 Dec 2026). who: the poster, or the helper. Not on my own, and not when saving isn't available.
function svBtn(btn,kind,id,who){
  const b=document.getElementById(btn);if(!b)return;
  b.style.display=SV.on&&me&&who&&who!==(myProfileId||me.id)?'':'none';
  b.dataset.kind=kind;b.dataset.id=id;_svFace(b);
}
function _svFace(b){const on=svHas(b.dataset.id);b.innerHTML=on?SV_MARK:SV_LINE;b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',on?'Saved. Tap to remove':'Save for later');b.title=on?'Saved':'Save';}
async function svTap(b){
  const{kind,id}=b.dataset,on=!svHas(id);
  if(await _svSet(kind,id,on))toast(on?'Saved. Find it in Activity':'Removed from Saved');
}

// ---------- the Saved list in Activity ----------
function _svPut(h){const e=document.getElementById('sv-list');if(e&&e._h!==h){e._h=h;e.innerHTML=h;}}
// js/my-jobs.js loadMyJobs()
// Only what's available now (Roman, 28 Dec 2026): the database sends no details of a job that isn't open or a helper who's off, only the
// id, and that row isn't shown. It stays saved, so it's back in the list if the job is renewed or the helper turns on again.
async function svLoad(){
  const seq=++SV.seq;
  if(!SV.on||!SV.ids.size){SV.rows=null;return _svPut('');}
  let r;try{r=await sb.from('saved_items').select(`task_id,helper_id,job:tasks(${TASK_COLS},profiles!tasks_poster_id_fkey(id,name,rating,avatar_color)),helper:profiles!saved_items_helper_id_fkey(id,name,rating,avatar_color,helper_categories,visible_on_map)`).eq('job.status','open').or('expires_at.is.null,expires_at.gt.'+new Date().toISOString(),{referencedTable:'job'}).eq('helper.visible_on_map',true)
    .order('created_at',{ascending:false}).limit(200);}catch(e){r={error:e};}
  if(seq!==SV.seq)return;
  if(r.error){console.warn('saved',r.error.message);return;} // the last list stays
  await Promise.all([addTaskLocation({data:r.data.map(x=>x.job).filter(Boolean)}),
    ...r.data.filter(x=>x.helper_id&&!x.helper).map(async x=>{try{const p=(await sb.rpc('get_public_pros',{p_profile:x.helper_id}).maybeSingle()).data;x.pro=p&&p.visible!==false?p:null;}catch(e){}})]); // not a helper right now: maybe a Pro, wherever the map is
  if(seq!==SV.seq)return;
  SV.rows=r.data.filter(x=>x.job?!hiddenUserIds.has(x.job.poster_id):(x.helper||x.pro)&&!hiddenUserIds.has(x.helper_id));
  svRender();
}
function _svSoon(j){ // closes today or tomorrow, in this phone's time
  if(!j.expires_at)return'';
  const d=new Date(j.expires_at),day=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()),n=Math.round((day(d)-day(new Date()))/864e5);
  return n===0?'Closes today':n===1?'Closes tomorrow':'';
}
function _svRow(x,n){
  let pic,name,sub,soon='';
  if(x.job){
    const j=x.job;
    pic=_svJobPic(j);name=j.title;sub=_svJobSub(j);soon=_svSoon(j);
  }else{
    const h=x.helper||x.pro;
    pic=avatarCircle(h.name,h.avatar_color,'44px','18px');name=h.name||'Helper';
    sub=x.helper?(h.helper_categories||[]).slice(0,3).join(', ')||'Helper':['Yoodle Pro',x.pro.business_name].filter(Boolean).join(', ');
  }
  return `<div class="sv-row"><button type="button" class="sv-open" onclick="svOpen(${n})">${pic}<span><b>${esc(name)}</b><small>${esc(sub)}</small>${soon?`<small class="soon">${soon}</small>`:''}</span></button><button type="button" class="sv-off" aria-label="Remove ${esc(name)} from Saved" onclick="svRemove(${n})">${SV_MARK}</button></div>`;
}
function svRender(){
  const r=SV.rows||[],n=SV.all?r.length:3;
  _svPut(r.length?`<h2 class="ct-h">Saved, only you see this</h2>${r.slice(0,n).map(_svRow).join('')}${r.length>n?`<button type="button" class="ct-quiet" onclick="SV.all=true;svRender()">Show all ${r.length}</button>`:''}`:'');
}
function svOpen(n){
  const x=SV.rows&&SV.rows[n];if(!x)return;
  if(x.job)return openJob(x.job);
  openOtherProfile(x.helper_id,x.helper?undefined:'pro');
}
async function svRemove(n){
  const x=SV.rows&&SV.rows[n];if(!x)return;
  if(await _svSet(x.job?'job':'helper',x.task_id||x.helper_id,false))toast('Removed from Saved');
}
