// Job alerts (30 Dec 2026, Rhea): a free push the moment a job is posted in up to 2 categories the member picks, within 10, 25 or 50 km.
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md. Prefix ja.
//
//  * Card on Profile (#ja-card, filled by loadProfile() in js/profile.js) and a sheet to choose. For every member, helper or not.
//  * Saved in job_alerts through set_my_job_alerts(), read with my_job_alerts(). Sending: notify_job_alerts() in the database
//    (supabase/migrations/20261230_001_job_alerts.sql). Distance is from the member's saved area, as for "New job nearby".
//  * Until that migration has run, the card stays hidden.

const JA_MAX=2, JA_KM=[10,25,50];
let JA={uid:null,cats:[],km:25,place:true,all:null,pick:[]};

(function(){
  const s=document.createElement('style');
  s.textContent=`
#ja-card:empty{display:none}
#ja-card{margin-bottom:12px}
.ja-cats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px}
.ja-cat{padding:10px 14px;border-radius:99px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:800 14.5px 'Nunito',sans-serif;cursor:pointer}
.ja-cat[aria-pressed="true"]{border-color:var(--btn-a);background:var(--btn-a);color:#fff}
.ja-cat:disabled{opacity:.4;cursor:default}
#ja-err{min-height:20px;margin-top:10px;font-size:14px;font-weight:700;color:#DC5046}`;
  document.head.appendChild(s);
})();

async function jaLoad(){
  const el=document.getElementById('ja-card');if(!el)return;
  if(!sb||!me){el.innerHTML='';return;}
  const uid=me.id;if(JA.uid!==uid){el.innerHTML='';JA={uid,cats:[],km:25,place:true,all:JA.all,pick:[]};}
  const{data,error}=await sb.rpc('my_job_alerts').then(r=>r,e=>({error:e}));
  if(me?.id!==uid||error||!data)return; // not there yet, or no connection: leave what's on screen
  JA.cats=data.categories||[];JA.km=data.radius_km||25;JA.place=data.has_place!==false;
  jaCard();
}
function jaCard(){
  const el=document.getElementById('ja-card');if(!el)return;
  const on=JA.cats.length>0;
  el.innerHTML=`<div class="pf-card"><div class="pf-row"><div class="pf-ic" aria-hidden="true">📣</div><div style="flex:1;min-width:0">
    <div class="pf-t">Job alerts</div>
    <div class="pf-d">${on?`<b style="color:var(--text)">${esc(JA.cats.join(' and '))}</b>, within ${+JA.km} km.`:'Get a notification the moment a job you want is posted. Free, for up to 2 categories.'}</div>
    ${on&&!JA.place?'<div class="pf-d" style="margin-top:6px">We don\u2019t know your area yet. Open the map and allow your location, or your alerts can\u2019t reach you.</div>':''}
    <button class="pf-edit" style="margin-top:8px" onclick="jaOpen()">${on?'Change job alerts':'Choose categories'} ›</button></div></div></div>`;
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
    <div class="pf-d" style="margin-bottom:14px">Pick up to 2 categories. We notify you the moment a matching job is posted near you.</div>
    <div class="ja-cats" id="ja-cats"></div>
    <div class="pf-d" id="ja-n" role="status" style="margin-bottom:14px"></div>
    <label class="form-lbl" for="ja-km">How far away?</label>
    <select class="form-inp" id="ja-km" style="margin-bottom:16px">${JA_KM.map(k=>`<option value="${k}"${k===JA.km?' selected':''}>Within ${k} km</option>`).join('')}</select>
    <button class="pf-btn" id="ja-go" onclick="jaSave()">Save job alerts</button>
    ${JA.cats.length?'<button class="pf-btn sec" id="ja-off" onclick="jaSave(true)">Turn off job alerts</button>':''}
    <div id="ja-err" role="alert"></div></div>`;
  jaDraw();openOv('ja-sheet');
}
function jaDraw(){
  document.getElementById('ja-cats').innerHTML=JA.all.map((c,i)=>{const on=JA.pick.includes(c.name);
    return `<button type="button" class="ja-cat" aria-pressed="${on}"${!on&&JA.pick.length>=JA_MAX?' disabled':''} onclick="jaPick(${i})">${esc((c.emoji?c.emoji+' ':'')+c.name)}</button>`;}).join('');
  document.getElementById('ja-n').textContent=JA.pick.length>=JA_MAX?'2 of 2 picked. Tap one to swap it.':`${JA.pick.length} of 2 picked`;
}
function jaPick(i){
  const n=JA.all[i]?.name;if(!n)return;
  if(JA.pick.includes(n))JA.pick=JA.pick.filter(x=>x!==n);else if(JA.pick.length<JA_MAX)JA.pick.push(n);
  document.getElementById('ja-err').textContent='';jaDraw();
}
async function jaSave(off){
  const err=document.getElementById('ja-err'),btns=[...document.querySelectorAll('#ja-go,#ja-off')],uid=me?.id;if(!sb||!uid||btns[0].disabled)return;
  const cats=off?[]:JA.pick.slice(),km=+document.getElementById('ja-km').value;
  if(!off&&!cats.length){err.textContent='Pick at least one category.';return;}
  // Never asked for notifications on this device: ask now, before any waiting (Safari only allows it straight from a tap).
  // Said no before: the Push notifications card under this one says how to turn them on.
  if(!off&&(IS_NATIVE?npPermission():window.Notification?.permission)==='default')requestNotifPermission();
  err.textContent='';btns.forEach(b=>{b.disabled=true;});
  const{error}=await sb.rpc('set_my_job_alerts',{p_categories:cats,p_radius_km:km}).then(r=>r,e=>({error:e}));
  if(me?.id!==uid)return;
  btns.forEach(b=>{b.disabled=false;});
  if(error){console.warn('[job alerts]',error);err.textContent='Couldn\u2019t save. Check your connection and try again.';return;}
  JA.cats=cats;JA.km=km;closeOv('ja-sheet');jaCard();
  toast(off?'Job alerts are off':'📣 Job alerts are on');
}
