// Community feed (Rhea, 2 Jan 2027): what's new in my own town. Posts (photo and words) with comments, open jobs, and helpers' skills.
// Database: migration 20270102_001_community_feed (functions community_…, private photo bucket community-photos).
//
// How it fits in:
//  * Third way to browse, next to Map and List: the View button (js/navigation.js) offers the other two.
//  * Switch: feature_flags 'community_feed' (admin.html → KILL SWITCHES). While it's off only admins and test accounts have it;
//    everyone else keeps the old Map / List button. Asked once per sign-in.
//  * My town comes from my helper address. Without one I choose it here. The database only ever gives me my own town.
//  * Photos are made smaller on the phone (js/chat-photos.js _cpShrink, which also drops the hidden location) and opened with
//    the member's own sign-in, no public links.
//  * Report and block: js/report-block.js. "Community jobs" elsewhere in the code are imported jobs, something else.
// Classic script, same global scope as the other js/ files. Prefix cf.

var CF={on:false,owner:null,canPhoto:true,seq:0,items:[],town:null,fromAddress:false,more:false,at:0,loading:false,draft:null,busy:false,open:null,comments:[],urls:{},eye:null};
var CF_BUCKET='community-photos';
var CF_FRESH=60*1000; // coming back within a minute: no new download

(function(){
  const s=document.createElement('style');
  s.textContent=`
#app-community{overflow:hidden;position:relative}
body.theme-sage-dark #app-community{background:var(--surface)}
#cf-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 16px 90px}
.cf-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:2px 0 12px}
.cf-head h2{margin:0;font-size:20px;font-weight:800;overflow-wrap:anywhere}
.cf-link{border:none;background:none;padding:8px 0;color:var(--purple);font:800 14px 'Nunito',sans-serif;cursor:pointer;flex-shrink:0}
.cf-new{display:block;width:100%;min-height:48px;padding:12px 16px;margin-bottom:12px;text-align:left;border:1.5px solid var(--border);border-radius:100px;background:var(--surface2);color:var(--muted);font:700 15px 'Nunito',sans-serif;cursor:pointer}
.cf-card{background:var(--surface);border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:14px 16px;margin-bottom:10px}
body.theme-sage-dark #cf-body .cf-card{background:#000}
.cf-by{display:flex;align-items:center;gap:10px}
.cf-by>button:first-child{display:flex;align-items:center;gap:10px;min-width:0;flex:1;border:none;background:none;padding:0;color:var(--text);font-family:'Nunito',sans-serif;text-align:left;cursor:pointer}
.cf-by b{display:block;font-size:15px;font-weight:800;overflow-wrap:anywhere}
.cf-by small{font-size:13px;font-weight:600;color:var(--muted)}
.cf-t{margin:10px 0 0;font-size:15px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-ph{display:block;width:100%;margin-top:10px;padding:0;border:none;border-radius:12px;overflow:hidden;background:var(--surface2);color:var(--muted);font:700 14px 'Nunito',sans-serif;cursor:pointer;max-height:460px}
.cf-ph img{display:block;width:100%;height:100%;object-fit:cover}
.cf-acts{display:flex;justify-content:space-between;gap:12px;margin-top:6px}
.cf-acts button,.cf-small{min-height:44px;border:none;background:none;padding:0;color:var(--muted);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-acts .cf-c{color:var(--purple)}
.cf-go{width:100%;min-height:44px;margin-top:12px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);color:var(--text);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.cf-tags span{font-size:13px;font-weight:800;color:var(--purple);background:rgba(92,138,106,.1);border-radius:100px;padding:3px 10px}
#cf-sheet textarea,#cf-town{width:100%;box-sizing:border-box;padding:12px 14px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);color:var(--text);font:600 16px/1.4 'Nunito',sans-serif;resize:none}
#cf-sheet .cf-prev{position:relative;margin-top:12px}
#cf-sheet .cf-prev img{display:block;width:100%;max-height:300px;object-fit:contain;border-radius:12px;background:var(--surface2)}
#cf-sheet .cf-prev button{position:absolute;top:8px;right:8px;width:44px;height:44px;border:none;border-radius:50%;background:rgba(0,0,0,.7);color:#fff;font-size:18px;font-weight:800;cursor:pointer}
.cf-com{padding:12px 0;border-top:1px solid var(--border)}
.cf-com .cf-t{margin-top:6px}
.cf-write{display:flex;gap:8px;align-items:flex-end;position:sticky;bottom:0;padding-top:10px;background:var(--surface)}
.cf-write button{min-height:48px;padding:0 18px;border:none;border-radius:12px;background:var(--btn-a);color:#fff;font:800 15px 'Nunito',sans-serif;cursor:pointer;flex-shrink:0}
.cf-write button:disabled{opacity:.5}`;
  document.head.appendChild(s);
})();

// ---------- on / off ----------
function cfOn(){return CF.on&&!window._appGuest&&!(window.pmOn&&pmOn());}
// js/session.js showApp(), once per sign-in
async function cfInit(){
  if(!sb||!me)return;
  const who=myProfileId||me.id;
  if(CF.owner===who&&CF.on)return;
  cfReset();CF.owner=who;
  let on=false,can=true;
  try{const[r,c]=await Promise.all([sb.rpc('community_enabled'),_cpCanSend()]);on=!r.error&&r.data===true;can=c;}catch(e){}
  if(CF.owner!==who)return; // signed out or switched account meanwhile
  CF.on=on;CF.canPhoto=can;
  bmPills();
}
// Signed out (js/session.js closeAllMemberOverlays): nothing of this account stays in memory or on the screen
function cfReset(){
  CF.seq++;cfDraftClear();
  Object.values(CF.urls).forEach(u=>URL.revokeObjectURL(u));
  CF.eye?.disconnect();
  Object.assign(CF,{on:false,owner:null,items:[],town:null,fromAddress:false,more:false,at:0,loading:false,draft:null,busy:false,open:null,comments:[],urls:{},eye:null});
  const b=document.getElementById('cf-body');if(b)b.innerHTML='';
  document.getElementById('cf-sheet')?.remove();
  if(browseMode==='community')browseMode='map';
  bmPills();
}

// ---------- the feed ----------
// js/navigation.js, when the screen opens
function cfShow(){if(!CF.at||Date.now()-CF.at>CF_FRESH)cfLoad();}
async function cfLoad(more){
  if(!sb||!me||!CF.on||(more&&CF.loading))return;
  const seq=++CF.seq,box=document.getElementById('cf-body');
  CF.loading=true;
  if(!more&&!CF.items.length)box.innerHTML=spin();
  let r;
  try{r=await sb.rpc('community_feed',{p_before:more&&CF.items.length?CF.items[CF.items.length-1].at:null});}catch(e){r={error:e};}
  if(seq!==CF.seq)return; // a newer load, or signed out
  CF.loading=false;
  if(r.error){
    if(CF.items.length){toast('Could not load the feed. Check your connection');return cfDraw();}
    box.innerHTML=emptyState('😕','Could not load your community','Check your connection and try again')+'<button type="button" class="cf-go" onclick="cfLoad()">Try again</button>';
    return;
  }
  const d=r.data||{};
  if(d.enabled===false){CF.on=false;nav('map');bmPills();return;} // switched off meanwhile
  CF.town=d.town||null;CF.fromAddress=!!d.from_address;CF.more=!!d.more;CF.at=Date.now();
  const got=d.items||[],have=new Set(more?CF.items.map(_cfKey):[]);
  CF.items=more?[...CF.items,...got.filter(x=>!have.has(_cfKey(x)))]:got;
  cfDraw();
}
function _cfKey(x){return x.kind+x.id;}
function _cfSeen(x){return!hiddenUserIds.has(x.by);} // blocked a moment ago
function cfDraw(){
  const box=document.getElementById('cf-body');if(!box)return;
  if(!CF.town)return cfTownAsk();
  const list=CF.items.filter(_cfSeen);
  box.innerHTML=`<div class="cf-head"><h2>📍 ${esc(CF.town)}</h2>${CF.fromAddress?'':'<button type="button" class="cf-link" onclick="cfTownAsk(true)">Change town</button>'}</div>
    <button type="button" class="cf-new" onclick="cfCompose()">Share something with ${esc(CF.town)}…</button>`
    +(list.length?list.map(cfCard).join(''):emptyState('🏡','Nothing here yet',`Be the first to share something in ${esc(CF.town)}`))
    +(CF.more?'<button type="button" class="cf-go" onclick="this.disabled=true;cfLoad(true)">Show more</button>':'');
  cfWatch(box);
}
function _cfBy(x,note){
  return`<div class="cf-by"><button type="button" onclick="cfPerson('${escJs(x.by)}')">${avatarCircle(x.name||'Neighbour',x.color,'36px','14px')}<span><b>${esc(x.mine?'You':x.name||'Neighbour')}</b><small>${note?esc(note)+' · ':''}${esc(timeAgo(x.at))}</small></span></button></div>`;
}
function cfCard(x){
  const id=escJs(x.id);
  if(x.kind==='job')return`<article class="cf-card">${_cfBy(x,'posted a job')}<p class="cf-t"><b>${esc(x.title||'Job')}</b>${x.price>0?' · $'+esc(x.price):''}</p><button type="button" class="cf-go" onclick="cfJob('${id}')">View job</button></article>`;
  if(x.kind==='helper'){
    const facts=[x.rating>0?'★ '+x.rating:'',x.done>0?`${x.done} ${+x.done===1?'job':'jobs'} done`:''].filter(Boolean).join(' · ');
    return`<article class="cf-card">${_cfBy(x,'offers help')}<div class="cf-tags">${(x.skills||[]).slice(0,6).map(c=>`<span>${esc(c)}</span>`).join('')}</div>${x.bio?`<p class="cf-t">${esc(x.bio)}</p>`:''}${facts?`<p class="cf-t"><b>${esc(facts)}</b></p>`:''}<button type="button" class="cf-go" onclick="cfPerson('${id}')">View profile</button></article>`;
  }
  return`<article class="cf-card">${_cfPost(x)}<div class="cf-acts"><button type="button" class="cf-c" onclick="cfOpen('${id}')">💬 ${x.comments?`${x.comments} ${x.comments===1?'comment':'comments'}`:'Comment'}</button><span>${_cfActs('post',x)}</span></div></article>`;
}
function _cfPost(x){
  return _cfBy(x,'')+(x.body?`<p class="cf-t">${linkify(esc(x.body))}</p>`:'')
    +(x.photo?`<button type="button" class="cf-ph" data-cf="${esc(x.photo)}" style="aspect-ratio:${+x.w||4}/${+x.h||3}" aria-label="Open photo" onclick="cfPhoto(this,'${escJs(x.id)}')">${CF.urls[x.photo]?`<img src="${CF.urls[x.photo]}" alt="Photo from ${esc(x.name||'a neighbour')}">`:'Loading photo…'}</button>`:'');
}
function _cfActs(kind,x){
  const id=escJs(x.id);
  return(x.mine?'':`<button type="button" class="cf-small" onclick="cfReport('${kind}','${id}')">Report</button>`)
    +(x.can_delete?`${x.mine?'':' &nbsp; '}<button type="button" class="cf-small" onclick="cfDelete('${kind}','${id}',this)">Delete</button>`:'');
}
function _cfFind(kind,id){return(kind==='comment'?CF.comments:CF.items.filter(x=>x.kind==='post')).find(x=>x.id===id);}
function cfPerson(id){
  if(id===(myProfileId||me?.id))return nav('profile');
  cfClose();openOtherProfile(id);
}
async function cfJob(id){
  const{data}=await sb.from('tasks').select(TASK_COLS).eq('id',id).maybeSingle().then(addTaskLocation);
  if(data&&data.status==='open')openJob(data);else toast('This job is no longer available');
}

// ---------- photos ----------
// Downloaded when they come near the screen
function cfWatch(root){
  CF.eye?.disconnect();
  const all=root.querySelectorAll('.cf-ph[data-cf]');
  if(!window.IntersectionObserver){all.forEach(cfFill);return;}
  CF.eye=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){CF.eye.unobserve(e.target);cfFill(e.target);}}),{rootMargin:'400px'});
  all.forEach(b=>{if(!CF.urls[b.dataset.cf])CF.eye.observe(b);});
}
async function cfFill(b){
  const p=b.dataset.cf,who=CF.owner;
  if(!CF.urls[p]){
    let r;try{r=await sb.storage.from(CF_BUCKET).download(p);}catch(e){r={error:e};}
    if(CF.owner!==who)return false;
    if(r.error||!r.data){b.textContent='Photo didn\'t load. Tap to try again';return false;}
    if(!CF.urls[p])CF.urls[p]=URL.createObjectURL(r.data);
  }
  b.innerHTML=`<img src="${CF.urls[p]}" alt="Photo">`;
  return true;
}
// Full screen: the chat photo's screen (js/chat-photos.js), so Android Back and Escape close it the same way
async function cfPhoto(b,id){
  const p=b.dataset.cf,x=_cfFind('post',id);
  if(!CF.urls[p]){await cfFill(b);return;}
  cpFullClose();CP.back=b;
  const w=document.createElement('div');w.id='cp-full';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','Photo');
  w.innerHTML=`<div class="cp-top"><div><b>${esc(x?.mine?'You':x?.name||'Photo')}</b></div><button type="button" class="cp-close" aria-label="Close photo" onclick="cpFullClose()">✕</button></div><div class="cp-img"><img src="${CF.urls[p]}" alt="Photo"></div>`;
  document.body.appendChild(w);document.addEventListener('keydown',_cpKey);
  w.querySelector('.cp-close').focus({preventScroll:true});
}

// ---------- sheet: a new post, or a post with its comments ----------
function _cfSheet(html){
  let w=document.getElementById('cf-sheet');
  if(!w){w=document.createElement('div');w.id='cf-sheet';w.className='modal-ov';w.onclick=e=>{if(e.target===w)cfClose();};document.body.appendChild(w);}
  w.innerHTML=`<div class="modal-sheet"><div class="modal-handle"></div>${html}</div>`;
  w.classList.add('open');
  return w;
}
// Also Android Back (js/native-app.js NB_CLOSE)
function cfClose(){
  if(CF.busy)return;
  CF.open=null;CF.comments=[];
  closeOv('cf-sheet'); // what was written for a new post stays until it's posted or I sign out
}
function cfCompose(){
  if(!CF.town||CF.busy)return;
  const keep=CF.draft?.text||'';
  CF.open=null;
  _cfSheet(`<div class="modal-title">Share with ${esc(CF.town)}</div>
    <textarea id="cf-text" rows="4" maxlength="1000" aria-label="Your post" placeholder="A finished job, a skill, some local news…" oninput="cfText(this.value)"></textarea>
    <div id="cf-pic"></div>
    ${CF.canPhoto?'<button type="button" class="cf-go" id="cf-add" onclick="cfPick()">📷 Add a photo</button>':''}
    <p style="margin:12px 0;font-size:13.5px;color:var(--muted)">Members in ${esc(CF.town)} can see this. Don't share addresses or phone numbers.</p>
    <button type="button" class="btn-primary" id="cf-send" onclick="cfSend()">Post</button>`);
  document.getElementById('cf-text').value=keep;
  _cfPic();
}
function _cfNew(){return CF.draft||(CF.draft={id:crypto.randomUUID(),text:'',pic:null,up:false});}
function cfText(v){_cfNew().text=v;}
function cfPick(){
  if(CF.busy)return;
  let i=document.getElementById('cf-file');
  if(!i){i=document.createElement('input');i.type='file';i.id='cf-file';i.accept='image/jpeg,image/png,image/webp';i.style.display='none';i.onchange=()=>{const f=i.files&&i.files[0];i.value='';if(f)cfPicked(f);};document.body.appendChild(i);}
  i.click();
}
async function cfPicked(file){
  const who=CF.owner;let p;
  try{p=await _cpShrink(file);}catch(e){console.warn('community photo',e);return toast('This photo can\'t be opened. Try another one');}
  if(CF.owner!==who||CF.busy)return;
  const old=_cfNew();if(old.pic)URL.revokeObjectURL(old.pic.url);
  CF.draft={id:crypto.randomUUID(),text:old.text,pic:{...p,url:URL.createObjectURL(p.blob)},up:false}; // new id: the earlier photo may be uploaded already
  _cfPic();
}
function cfPicOff(){
  if(CF.busy||!CF.draft?.pic)return;
  URL.revokeObjectURL(CF.draft.pic.url);CF.draft={id:crypto.randomUUID(),text:CF.draft.text,pic:null,up:false};_cfPic();
}
function _cfPic(){
  const el=document.getElementById('cf-pic'),p=CF.draft?.pic;if(!el)return;
  el.innerHTML=p?`<div class="cf-prev"><img src="${p.url}" alt="Your photo"><button type="button" aria-label="Remove photo" onclick="cfPicOff()">✕</button></div>`:'';
  const a=document.getElementById('cf-add');if(a)a.textContent=p?'📷 Choose another photo':'📷 Add a photo';
}
function cfDraftClear(){if(CF.draft?.pic)URL.revokeObjectURL(CF.draft.pic.url);CF.draft=null;}
async function cfSend(){
  const d=CF.draft,who=CF.owner,btn=document.getElementById('cf-send');if(CF.busy)return;
  if(!d||(!d.text.trim()&&!d.pic))return toast('Add a photo or write something');
  CF.busy=true;btn.disabled=true;btn.textContent='Posting…';document.getElementById('cf-text').disabled=true;
  const path=`${who}/${d.id}.jpg`;let r={};
  try{
    if(d.pic&&!d.up){
      const u=await sb.storage.from(CF_BUCKET).upload(path,d.pic.blob,{contentType:'image/jpeg',cacheControl:'86400',upsert:false});
      if(u.error&&!/already exists|duplicate/i.test(u.error.message||''))r={error:/row-level|policy|unauthori/i.test(u.error.message||'')?{message:'This photo can\'t be posted right now'}:u.error};
      else d.up=true;
    }
    if(!r.error)r=await sb.rpc('community_post',{p_id:d.id,p_body:d.text.trim(),p_photo:!!d.pic,p_width:d.pic?.w??null,p_height:d.pic?.h??null});
  }catch(e){r={error:e};}
  if(CF.owner!==who)return; // signed out meanwhile
  CF.busy=false;
  if(r.error){
    if(btn.isConnected){btn.disabled=false;btn.textContent='Try again';document.getElementById('cf-text').disabled=false;}
    return toast('❌ '+(r.error.message||'Check your connection and try again'));
  }
  if(d.pic)CF.urls[path]=d.pic.url; // shown at once, without downloading it again
  CF.draft=null;
  cfClose();toast('✅ Posted');
  document.getElementById('cf-body').scrollTop=0;
  cfLoad();
}

// ---------- comments ----------
async function cfOpen(id){
  const x=_cfFind('post',id);if(!x||CF.busy)return;
  CF.open=id;CF.comments=[];
  const w=_cfSheet(`${_cfPost(x)}<div id="cf-coms">${spin()}</div>
    <div class="cf-write"><textarea id="cf-say" rows="1" maxlength="500" aria-label="Your comment" placeholder="Write a comment…"></textarea><button type="button" id="cf-say-go" onclick="cfSay()">Send</button></div>`);
  w.querySelectorAll('.cf-ph[data-cf]').forEach(cfFill);
  await cfComments(id);
}
async function cfComments(id){
  let r;try{r=await sb.rpc('community_comments_of',{p_post:id});}catch(e){r={error:e};}
  const box=document.getElementById('cf-coms');
  if(CF.open!==id||!box)return;
  if(r.error){box.innerHTML=`<p class="cf-t">${esc(r.error.message||'Could not load the comments')}</p><button type="button" class="cf-go" onclick="cfComments('${escJs(id)}')">Try again</button>`;return;}
  CF.comments=r.data||[];
  const list=CF.comments.filter(_cfSeen),x=_cfFind('post',id);
  box.innerHTML=list.length?list.map(c=>`<div class="cf-com">${_cfBy(c,'')}<p class="cf-t">${linkify(esc(c.body))}</p>${_cfActs('comment',c)}</div>`).join(''):'<p class="cf-t" style="color:var(--muted)">No comments yet. Be the first.</p>';
  if(x&&x.comments!==list.length){x.comments=list.length;_cfRedraw();}
}
// The feed behind the sheet, without jumping to the top
function _cfRedraw(){const b=document.getElementById('cf-body'),y=b.scrollTop;cfDraw();b.scrollTop=y;}
async function cfSay(){
  const id=CF.open,who=CF.owner,t=document.getElementById('cf-say'),b=document.getElementById('cf-say-go'),body=t.value.trim();
  if(!id||CF.busy)return;if(!body)return toast('Write a comment first');
  if(t._body!==body){t._body=body;t._id=crypto.randomUUID();} // the same words again after an error: the same comment
  CF.busy=true;b.disabled=true;t.disabled=true;
  let r;try{r=await sb.rpc('community_comment',{p_id:t._id,p_post:id,p_body:body});}catch(e){r={error:e};}
  if(CF.owner!==who)return;
  CF.busy=false;b.disabled=false;t.disabled=false;
  if(r.error)return toast('❌ '+(r.error.message||'Check your connection and try again'));
  t.value='';t._body=null;
  await cfComments(id);
  document.getElementById('cf-coms')?.lastElementChild?.scrollIntoView({block:'nearest'});
}

// ---------- delete, report ----------
async function cfDelete(kind,id,btn){
  if(!confirm(kind==='post'?'Delete this post and its comments?':'Delete this comment?'))return;
  btn.disabled=true;
  let r;try{r=await sb.rpc('community_delete',{p_kind:kind,p_id:id});}catch(e){r={error:e};}
  if(r.error){btn.disabled=false;return toast('❌ '+(r.error.message||'Check your connection and try again'));}
  if(r.data)sb.storage.from(CF_BUCKET).remove([r.data]).then(x=>{if(x.error)console.warn('community photo',x.error);},()=>{});
  _cfGone(kind,id);toast('Deleted');
}
function cfReport(kind,id){
  const x=_cfFind(kind,id);if(!x)return;
  openReport(x.by,x.name||'this member',null,null);
  if(!_report)return;
  _report.cf={kind,id}; // js/report-block.js submitReport() sends it with community_report()
  document.getElementById('report-sub').textContent=`Report this ${kind} from ${x.name||'this member'}. It will be hidden for you.`;
}
function cfReported(c){_cfGone(c.kind,c.id);}
function _cfGone(kind,id){
  if(kind==='comment'){if(CF.open)cfComments(CF.open);return;}
  CF.items=CF.items.filter(x=>!(x.kind==='post'&&x.id===id));
  if(CF.open===id)cfClose();
  _cfRedraw();
}
// js/report-block.js doBlock(), unblockUser()
function cfPeopleChanged(){CF.at=0;if(CF.on&&CF.items.length)_cfRedraw();}

// ---------- my town ----------
const cfAddr=makeAddrSearch({sugId:'cf-sugg',statusId:'cf-townst',pickFn:'cfTownPick',noResults:'No places found. Try the name of your town or city',
  format:item=>{const a=item.address||{};return{main:_cfCity(a)||item.display_name.split(',')[0],sub:[a.state,a.country].filter(Boolean).join(', ')};}});
function _cfCity(a){return a.city||a.town||a.village||a.municipality||a.hamlet||'';}
function cfTownAsk(back){
  document.getElementById('cf-body').innerHTML=`<div class="cf-head"><h2>Which town do you live in?</h2></div>
    <p class="cf-t" style="margin:0 0 14px;color:var(--muted)">You'll see what neighbours share there.</p>
    <div style="position:relative"><input id="cf-town" type="text" autocomplete="off" aria-label="Town or city" placeholder="Town or city" oninput="cfAddr.input(this.value)"><div class="loc-suggestions" id="cf-sugg"></div></div>
    <div class="loc-status" id="cf-townst"></div>${back===true?'<button type="button" class="cf-go" onclick="cfDraw()">Cancel</button>':''}`;
}
async function cfTownPick(i){
  const a=cfAddr.item(i)?.address||{},city=_cfCity(a),st=document.getElementById('cf-townst');
  document.getElementById('cf-sugg').classList.remove('open');
  if(!city||!a.state){st.textContent='Choose a town or city';st.className='loc-status manual';return;}
  const{error}=await sb.rpc('community_set_town',{p_place:`${city}, ${a.state}`});
  if(error){st.textContent=error.message;st.className='loc-status manual';return;}
  CF.items=[];cfLoad();
}
