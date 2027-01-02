// Community feed, version 2 (Rhea, 2 Jan 2027): posts from members in my own town, in the Activity tab. Only what members choose to post.
// Database: migrations 20270102_001_community_feed and 20270102_002_community_posts_v2 (functions community_…, private photo
// bucket community-photos). Version 1 (third view next to Map and List, with jobs and helpers in it): branch community-feed-version-1.
//
// How it fits in:
//  * Activity gets two tabs: My jobs (js/my-jobs.js, as before) and Community. cfShow() is called by js/navigation.js.
//  * A post: words (always), a photo (if they like), 👍 (the button, or double tap) and comments. It can carry a card of one of my
//    open jobs or of my helper profile; the database reads the card live, so a closed job says so.
//  * My own posts: Profile → My posts, whatever town I posted them in.
//  * Switch: feature_flags 'community_feed' (admin.html → KILL SWITCHES). While it's off only admins and test accounts have it;
//    for everyone else Activity and Profile look as before. Asked once per sign-in.
//  * My town comes from my helper address. Without one I choose it here. The database only ever gives me my own town.
//  * Photos are made smaller on the phone (js/chat-photos.js _cpShrink, which also drops the hidden location) and opened with
//    the member's own sign-in, no public links.
//  * Report and block: js/report-block.js. "Community jobs" elsewhere in the code are imported jobs, something else.
// Classic script, same global scope as the other js/ files. Prefix cf.

var CF={on:false,owner:null,canPhoto:true,tab:'jobs',seq:0,items:[],mine:[],mineMore:false,town:null,fromAddress:false,more:false,at:0,loading:false,draft:null,jobs:null,busy:false,open:null,fromMine:false,comments:[],urls:{},tap:{id:null,at:0}};
var CF_BUCKET='community-photos';
var CF_FRESH=60*1000; // coming back within a minute: no new download
// Kind of post: [icon, name on the button, label on the post, hint in the text box]. The database knows the same seven.
var CF_KINDS={
  update:['💬','Just a post','','What\'s on your mind?'],
  fun:['🎉','Fun','Fun','Share something fun…'],
  news:['📰','News','News','What\'s happening in town?'],
  done:['✅','Finished job','Finished job','Tell neighbours about a job you finished…'],
  skill:['💪','Skill','Skill','What are you good at?'],
  job:['📌','My active job','Looking for help','Tell neighbours about your job…'],
  helper:['🙋','My helper profile','Offering help','Tell neighbours how you can help…']
};
var CF_THUMB='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z"/><path d="M7 11l4-8a3 3 0 0 1 3 3v4h5.500a2 2 0 0 1 2 2.300l-1.300 7A2 2 0 0 1 18.200 21H7"/></svg>';
var CF_BUBBLE='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.500a8.500 8.500 0 0 1-12.400 7.600L3 21l1.900-5.600A8.500 8.500 0 1 1 21 11.500z"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
.cf-tabs{display:flex;gap:6px;background:var(--surface2);border-radius:12px;padding:4px;margin:10px 0 14px}
.cf-tabs button{flex:1;min-height:44px;border:none;border-radius:9px;background:transparent;color:var(--muted);font:800 15px 'Nunito',sans-serif;cursor:pointer}
.cf-tabs button[aria-pressed=true]{background:var(--surface);color:var(--text);box-shadow:0 1px 4px rgba(0,0,0,.12)}
.cf-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px}
.cf-head h2{margin:0;font-size:18px;font-weight:800;overflow-wrap:anywhere}
.cf-link{border:none;background:none;min-height:44px;padding:0;color:var(--purple);font:800 14px 'Nunito',sans-serif;cursor:pointer;flex-shrink:0}
.cf-new{display:block;width:100%;min-height:48px;padding:12px 18px;margin:4px 0 16px;text-align:left;border:1.5px solid var(--border);border-radius:100px;background:var(--surface2);color:var(--muted);font:700 15px 'Nunito',sans-serif;cursor:pointer}
.cf-post{position:relative;margin:0 -20px;padding:12px 0 14px;border-top:1px solid var(--border)}
#cf-sheet .cf-post{margin:0 -24px}
.cf-by{display:flex;align-items:center;gap:10px;padding:0 20px 10px}
.cf-who{display:flex;align-items:center;gap:10px;min-width:0;flex:1;border:none;background:none;padding:0;color:var(--text);font-family:'Nunito',sans-serif;text-align:left;cursor:pointer}
.cf-who b{display:block;font-size:15px;font-weight:800;overflow-wrap:anywhere}
.cf-who small{font-size:13px;font-weight:600;color:var(--muted)}
.cf-dots{width:44px;height:44px;margin-right:-10px;flex-shrink:0;border:none;background:none;color:var(--muted);font-size:22px;font-weight:800;line-height:1;cursor:pointer}
.cf-menu{position:absolute;top:54px;right:16px;z-index:5;min-width:150px;padding:6px;border:1px solid var(--border);border-radius:14px;background:var(--surface);box-shadow:0 8px 28px rgba(0,0,0,.22)}
.cf-menu button{display:block;width:100%;min-height:44px;padding:0 14px;border:none;border-radius:10px;background:none;color:#DC5046;font:800 15px 'Nunito',sans-serif;text-align:left;cursor:pointer}
.cf-hit{position:relative;touch-action:manipulation;-webkit-user-select:none;user-select:none;cursor:pointer}
.cf-ph{display:flex;align-items:center;justify-content:center;width:100%;overflow:hidden;background:var(--surface2);color:var(--muted);font:700 14px 'Nunito',sans-serif}
.cf-ph img{display:block;width:100%;height:100%;object-fit:cover;-webkit-user-drag:none;pointer-events:none}
.cf-words{padding:4px 20px 6px;font-size:19px;font-weight:600;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-cap{margin:2px 0 0;padding:0 20px;font-size:15px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-acts{display:flex;gap:18px;padding:4px 20px 0}
.cf-acts button{display:flex;align-items:center;gap:7px;min-width:44px;min-height:44px;border:none;background:none;padding:0;color:var(--text);font:800 15px 'Nunito',sans-serif;cursor:pointer}
.cf-like[aria-pressed=true]{color:var(--purple)}
.cf-like[aria-pressed=true] svg{fill:currentColor;fill-opacity:.25}
.cf-burst{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:84px;pointer-events:none;animation:cfBurst .8s ease forwards}
@keyframes cfBurst{0%{opacity:0;transform:scale(.5)}25%{opacity:1;transform:scale(1.15)}45%{transform:scale(1)}75%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.cf-burst{animation:none}}
.cf-att{display:flex;align-items:center;gap:12px;margin:10px 20px 0;padding:12px 14px;border:1.5px solid var(--border);border-radius:14px;background:var(--surface2)}
.cf-att>div{flex:1;min-width:0;font-size:14px;color:var(--muted);overflow-wrap:anywhere}
.cf-att b{display:block;font-size:15px;color:var(--text)}
.cf-att button{min-height:44px;padding:0 16px;flex-shrink:0;border:none;border-radius:100px;background:var(--btn-a);color:#fff;font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-more{display:block;min-height:44px;padding:0 20px;border:none;background:none;color:var(--muted);font:700 14px 'Nunito',sans-serif;cursor:pointer}
.cf-go{width:100%;min-height:44px;margin-top:12px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);color:var(--text);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-kinds{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.cf-kinds button,.cf-pickjob button{min-height:44px;padding:0 14px;border:1.5px solid var(--border);border-radius:100px;background:transparent;color:var(--text);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-pickjob button{display:block;width:100%;margin-bottom:8px;border-radius:12px;text-align:left}
.cf-kinds button[aria-pressed=true],.cf-pickjob button[aria-pressed=true]{border-color:var(--purple);background:rgba(92,138,106,.14);color:var(--purple)}
.cf-note{margin:0 0 12px;font-size:13.5px;line-height:1.45;color:var(--muted)}
#cf-sheet textarea,#cf-town{width:100%;box-sizing:border-box;padding:12px 14px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface2);color:var(--text);font:600 16px/1.4 'Nunito',sans-serif;resize:none}
.cf-prev{position:relative;margin-top:12px}
.cf-prev img{display:block;width:100%;max-height:260px;object-fit:contain;border-radius:12px;background:var(--surface2)}
.cf-prev button{position:absolute;top:8px;right:8px;width:44px;height:44px;border:none;border-radius:50%;background:rgba(0,0,0,.7);color:#fff;font-size:18px;font-weight:800;cursor:pointer}
.cf-com{padding:12px 0;border-top:1px solid var(--border)}
.cf-com .cf-by{padding:0}
.cf-com p{margin:6px 0 0;font-size:15px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-small{min-height:44px;margin-right:18px;border:none;background:none;padding:0;color:var(--muted);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cf-write{display:flex;gap:8px;align-items:flex-end;position:sticky;bottom:0;padding-top:10px;background:var(--surface)}
.cf-write button{min-height:48px;padding:0 18px;border:none;border-radius:12px;background:var(--btn-a);color:#fff;font:800 15px 'Nunito',sans-serif;cursor:pointer;flex-shrink:0}
.cf-write button:disabled{opacity:.5}
.cf-minecard{display:flex;align-items:center;gap:12px;width:100%;margin-bottom:12px;color:var(--text);font-family:'Nunito',sans-serif;text-align:left;cursor:pointer}
.cf-minecard span:nth-child(2){flex:1;min-width:0}`;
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
  cfShow();
}
// Signed out (js/session.js closeAllMemberOverlays): nothing of this account stays in memory or on the screen
function cfReset(){
  CF.seq++;cfDraftClear();
  Object.values(CF.urls).forEach(u=>URL.revokeObjectURL(u));
  Object.assign(CF,{on:false,owner:null,tab:'jobs',items:[],mine:[],mineMore:false,town:null,fromAddress:false,more:false,at:0,loading:false,draft:null,jobs:null,busy:false,open:null,fromMine:false,comments:[],urls:{}});
  const b=document.getElementById('cf-body');if(b)b.innerHTML='';
  document.getElementById('cf-sheet')?.remove();
  cfShow();
}

// ---------- the two tabs of Activity ----------
// js/navigation.js when Activity opens, js/pro-mode.js when Pro mode changes. Without the feed: Activity as it always was.
function cfShow(){
  const on=cfOn(),feed=on&&CF.tab==='feed',tabs=document.getElementById('cf-tabs');if(!tabs)return;
  tabs.innerHTML=on?`<div class="cf-tabs">${[['jobs','My jobs'],['feed','Community']].map(([k,t])=>`<button type="button" aria-pressed="${CF.tab===k}" onclick="cfTab('${k}')">${t}</button>`).join('')}</div>`:'';
  document.getElementById('mj-part').hidden=feed;
  document.getElementById('cf-body').hidden=!feed;
  document.getElementById('cf-mine').innerHTML=on?'<button type="button" class="pf-card cf-minecard" onclick="cfMine()"><span class="pf-ic g" aria-hidden="true">🖼️</span><span><span class="pf-t" style="display:block">My posts</span><span class="pf-d" style="display:block">What you shared with your community</span></span><span aria-hidden="true">›</span></button>':'';
  if(feed&&document.getElementById('app-myjobs').classList.contains('active')&&(!CF.at||Date.now()-CF.at>CF_FRESH))cfLoad();
}
function cfTab(k){CF.tab=k;cfShow();_cfScroller().scrollTop=0;}
function _cfScroller(){return document.querySelector('#app-myjobs .myjobs-inner');}

// ---------- the feed ----------
async function cfLoad(more){
  if(!sb||!me||!CF.on||(more&&CF.loading))return;
  const seq=++CF.seq,box=document.getElementById('cf-body');
  CF.loading=true;
  if(!more&&!CF.items.length)box.innerHTML=spin();
  const r=await _cfAsk('community_posts_list',{p_before:more&&CF.items.length?CF.items[CF.items.length-1].at:null});
  if(seq!==CF.seq)return; // a newer load, or signed out
  CF.loading=false;
  if(r.error){
    if(CF.items.length){toast('Could not load the feed. Check your connection');return cfDraw();}
    box.innerHTML=emptyState('😕','Could not load your community','Check your connection and try again')+'<button type="button" class="cf-go" onclick="cfLoad()">Try again</button>';
    return;
  }
  const d=r.data||{};
  if(d.enabled===false){CF.on=false;cfShow();return;} // switched off meanwhile
  CF.town=d.town||null;CF.fromAddress=!!d.from_address;CF.more=!!d.more;CF.at=Date.now();
  CF.items=more?_cfJoin(CF.items,d.items):d.items||[];
  cfDraw();
}
async function _cfAsk(fn,args){try{return await sb.rpc(fn,args);}catch(e){return{error:e};}}
function _cfJoin(a,b){const have=new Set(a.map(x=>x.id));return[...a,...(b||[]).filter(x=>!have.has(x.id))];}
function _cfSeen(x){return!hiddenUserIds.has(x.by);} // blocked a moment ago
function cfDraw(){
  const box=document.getElementById('cf-body');if(!box)return;
  if(!CF.town)return cfTownAsk();
  const list=CF.items.filter(_cfSeen);
  box.innerHTML=`<div class="cf-head"><h2>📍 ${esc(CF.town)}</h2>${CF.fromAddress?'':'<button type="button" class="cf-link" onclick="cfTownAsk(true)">Change town</button>'}</div>
    <button type="button" class="cf-new" onclick="cfCompose()">Share something with ${esc(CF.town)}…</button>`
    +(list.length?list.map(cfCard).join(''):emptyState('🏡','Nothing here yet',`Be the first to share something with ${esc(CF.town)}`))
    +(CF.more?'<button type="button" class="cf-go" onclick="this.disabled=true;cfLoad(true)">Show more</button>':'');
  cfWatch(box);
}
function _cfBy(x,note,extra){
  return`<div class="cf-by"><button type="button" class="cf-who" onclick="cfPerson('${escJs(x.by)}')">${avatarCircle(x.name||'Neighbour',x.color,'38px','15px')}<span><b>${esc(x.mine?'You':x.name||'Neighbour')}</b><small>${note?esc(note)+' · ':''}${esc(timeAgo(x.at))}</small></span></button>${extra||''}</div>`;
}
// Photo first with the words as its caption; without a photo the words take its place
function cfCard(x){
  const id=escJs(x.id),k=CF_KINDS[x.kind]||CF_KINDS.update,words=linkify(esc(x.body||''));
  const shape=Math.min(1.910,Math.max(.8,(+x.w||1)/(+x.h||1))); // like Instagram: from 4:5 to 1.91:1
  return`<article class="cf-post" data-post="${esc(x.id)}">${_cfBy(x,k[2]?`${k[0]} ${k[2]}`:x.town,`<button type="button" class="cf-dots" aria-label="More" aria-expanded="false" onclick="cfMenu(this,'${id}')">⋯</button>`)}
    <div class="cf-hit" onclick="cfTap(event,'${id}',this)">${x.photo
      ?`<div class="cf-ph" data-cf="${esc(x.photo)}" style="aspect-ratio:${shape.toFixed(3)}">${CF.urls[x.photo]?_cfImg(x.photo):'Loading photo…'}</div>`
      :`<div class="cf-words">${words}</div>`}</div>
    ${x.photo?'':_cfAtt(x)}
    <div class="cf-acts"><button type="button" class="cf-like" aria-pressed="${!!x.liked}" aria-label="${_cfLikeText(x)}" onclick="cfLike('${id}')">${CF_THUMB}<span>${+x.likes||''}</span></button><button type="button" aria-label="Comments: ${+x.comments||0}" onclick="cfOpen('${id}')">${CF_BUBBLE}<span>${+x.comments||''}</span></button></div>
    ${x.photo?`<p class="cf-cap"><b>${esc(x.mine?'You':x.name||'Neighbour')}</b> ${words}</p>${_cfAtt(x)}`:''}
    ${x.comments?`<button type="button" class="cf-more" onclick="cfOpen('${id}')">${x.comments===1?'View 1 comment':`View all ${+x.comments} comments`}</button>`:''}</article>`;
}
function _cfLikeText(x){return`Thumbs up: ${+x.likes||0}`;}
function _cfImg(p){return`<img src="${CF.urls[p]}" alt="Photo in this post">`;}
// The job or helper profile that was posted
function _cfAtt(x){
  const c=x.card;if(!c)return'';
  if(!c.open)return`<div class="cf-att"><div>${x.kind==='job'?'This job is closed.':'This helper isn\'t available right now.'}</div></div>`;
  if(x.kind==='job')return`<div class="cf-att"><div><b>${esc(c.title||'Job')}</b>${c.price>0?'$'+esc(c.price):'Open job'}</div><button type="button" onclick="cfJob('${escJs(c.id)}')">View job</button></div>`;
  const facts=[c.rating>0?'★ '+c.rating:'',c.done>0?`${c.done} ${+c.done===1?'job':'jobs'} done`:''].filter(Boolean).join(' · ');
  return`<div class="cf-att"><div><b>${esc((c.skills||[]).slice(0,4).join(', ')||'Helper')}</b>${esc(facts||'New helper')}</div><button type="button" onclick="cfPerson('${escJs(x.by)}')">View profile</button></div>`;
}
function _cfFind(id){return CF.items.find(x=>x.id===id)||CF.mine.find(x=>x.id===id);}
function _cfBoth(id,f){[CF.items,CF.mine].forEach(l=>l.forEach(x=>{if(x.id===id)f(x);}));}
function cfPerson(id){
  if(CF.busy)return;
  _cfHide();
  if(id===(myProfileId||me?.id))return nav('profile');
  openOtherProfile(id);
}
async function cfJob(id){
  const{data}=await sb.from('tasks').select(TASK_COLS).eq('id',id).maybeSingle().then(addTaskLocation);
  if(data&&data.status==='open'){_cfHide();openJob(data);}else toast('This job is no longer available');
}

// ---------- 👍 ----------
// Double tap only ever gives a 👍; the button also takes it back
function cfTap(e,id,el){
  if(e.target.closest('a'))return;
  const now=Date.now(),twice=CF.tap.id===id&&now-CF.tap.at<350;
  CF.tap=twice?{id:null,at:0}:{id,at:now};
  if(!twice)return;
  const b=document.createElement('div');b.className='cf-burst';b.textContent='👍';b.setAttribute('aria-hidden','true');
  el.querySelector('.cf-burst')?.remove();el.appendChild(b);setTimeout(()=>b.remove(),800);
  const x=_cfFind(id);if(x&&!x.liked)cfLike(id);
}
async function cfLike(id){
  const x=_cfFind(id);if(!x||x._busy)return;
  const on=!x.liked,was=+x.likes||0,who=CF.owner;
  const put=(liked,likes,busy)=>{_cfBoth(id,y=>{y.liked=liked;y.likes=likes;y._busy=busy;});_cfLikeDraw(id);};
  put(on,Math.max(0,was+(on?1:-1)),true); // at once; the answer corrects it
  const r=await _cfAsk('community_like',{p_post:id,p_on:on});
  if(CF.owner!==who)return;
  if(r.error){put(!on,was,false);toast('❌ '+(r.error.message||'Check your connection and try again'));}
  else put(on,+r.data||0,false);
}
function _cfLikeDraw(id){
  const x=_cfFind(id);if(!x)return;
  document.querySelectorAll('.cf-post').forEach(p=>{if(p.dataset.post!==id)return;
    const b=p.querySelector('.cf-like');b.setAttribute('aria-pressed',String(!!x.liked));b.setAttribute('aria-label',_cfLikeText(x));b.querySelector('span').textContent=x.likes||'';});
}

// ---------- ⋯ ----------
function cfMenu(btn,id){
  const was=btn.getAttribute('aria-expanded')==='true';cfMenuClose();
  const x=_cfFind(id);if(was||!x)return;
  const m=document.createElement('div');m.className='cf-menu';m.innerHTML=_cfActs('post',x,'');
  btn.setAttribute('aria-expanded','true');btn.closest('.cf-post').appendChild(m);
  document.addEventListener('click',_cfMenuOut,true);
}
function _cfMenuOut(e){if(!e.target.closest?.('.cf-menu,.cf-dots'))cfMenuClose();}
function cfMenuClose(){
  document.querySelectorAll('.cf-menu').forEach(m=>m.remove());
  document.querySelectorAll('.cf-dots[aria-expanded=true]').forEach(b=>b.setAttribute('aria-expanded','false'));
  document.removeEventListener('click',_cfMenuOut,true);
}
function _cfActs(kind,x,cls){
  const id=escJs(x.id);
  return(x.mine?'':`<button type="button" class="${cls}" onclick="cfReport('${kind}','${id}')">Report</button>`)
    +(x.can_delete?`<button type="button" class="${cls}" onclick="cfDelete('${kind}','${id}',this)">Delete</button>`:'');
}

// ---------- photos ----------
// Downloaded when they come near the screen
function cfWatch(root){
  const all=[...root.querySelectorAll('.cf-ph[data-cf]')].filter(b=>!CF.urls[b.dataset.cf]);
  root._cfEye?.disconnect();
  if(!window.IntersectionObserver){all.forEach(cfFill);return;}
  const eye=root._cfEye=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){eye.unobserve(e.target);cfFill(e.target);}}),{rootMargin:'400px'});
  all.forEach(b=>eye.observe(b));
}
async function cfFill(b){
  const p=b.dataset.cf,who=CF.owner;
  if(!CF.urls[p]){
    let r;try{r=await sb.storage.from(CF_BUCKET).download(p);}catch(e){r={error:e};}
    if(CF.owner!==who)return;
    if(r.error||!r.data){b.innerHTML='<button type="button" class="cf-small" onclick="event.stopPropagation();cfFill(this.parentNode)">Photo didn\'t load. Try again</button>';return;}
    if(!CF.urls[p])CF.urls[p]=URL.createObjectURL(r.data);
  }
  b.innerHTML=_cfImg(p);
}

// ---------- sheet: a new post, comments, or my posts ----------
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
  const back=CF.open&&CF.fromMine;
  _cfHide(); // what was written for a new post stays until it's posted or I sign out
  if(back){CF.fromMine=true;_cfMineDraw();} // comments opened from My posts: back to them
}
function _cfHide(){cfMenuClose();CF.open=null;CF.fromMine=false;CF.comments=[];closeOv('cf-sheet');}

// ---------- my posts (Profile) ----------
async function cfMine(more){
  const who=CF.owner;
  if(more!==true){CF.mine=[];CF.open=null;CF.fromMine=true;_cfSheet(`<div class="modal-title">My posts</div>${spin()}`);}
  const r=await _cfAsk('community_posts_list',{p_mine:true,p_before:more===true&&CF.mine.length?CF.mine[CF.mine.length-1].at:null});
  if(CF.owner!==who||!CF.fromMine||CF.open)return; // closed, or comments opened meanwhile
  if(r.error){
    if(more===true){toast('Could not load more. Check your connection');return _cfMineDraw();}
    _cfSheet(`<div class="modal-title">My posts</div><p class="cf-note">Could not load your posts. Check your connection.</p><button type="button" class="cf-go" onclick="cfMine()">Try again</button>`);return;
  }
  CF.mine=more===true?_cfJoin(CF.mine,r.data?.items):r.data?.items||[];CF.mineMore=!!r.data?.more;
  _cfMineDraw(more===true);
}
function _cfMineDraw(keep){
  const old=document.querySelector('#cf-sheet .modal-sheet'),y=keep&&old?old.scrollTop:0;
  const w=_cfSheet(`<div class="modal-title">My posts</div>`+(CF.mine.length?CF.mine.map(cfCard).join(''):emptyState('🖼️','No posts yet','What you share in Activity → Community shows here too'))
    +(CF.mineMore?'<button type="button" class="cf-go" onclick="this.disabled=true;cfMine(true)">Show more</button>':'')+'<button type="button" class="cf-go" onclick="cfClose()">Close</button>');
  w.firstChild.scrollTop=y;cfWatch(w);
}

// ---------- a new post ----------
function _cfFresh(o){return{id:crypto.randomUUID(),text:'',kind:'update',task:null,pic:null,up:false,...o};}
function _cfNew(){return CF.draft||(CF.draft=_cfFresh());}
function cfCompose(){
  if(!CF.town||CF.busy)return;
  CF.open=null;CF.fromMine=false;
  const d=_cfNew();
  _cfSheet(`<div class="modal-title">New post</div>
    <div class="cf-kinds" role="group" aria-label="Kind of post">${Object.entries(CF_KINDS).map(([k,v])=>`<button type="button" data-k="${k}" onclick="cfKind('${k}')">${v[0]} ${v[1]}</button>`).join('')}</div>
    <div id="cf-pickjob" class="cf-pickjob"></div>
    <textarea id="cf-text" rows="4" maxlength="1000" aria-label="Your post" oninput="cfText(this.value)"></textarea>
    <div id="cf-pic"></div>
    ${CF.canPhoto?'<button type="button" class="cf-go" id="cf-add" onclick="cfPick()"></button>':''}
    <p class="cf-note" style="margin-top:12px">Members in ${esc(CF.town)} can see this. Don't share addresses or phone numbers.</p>
    <button type="button" class="btn-primary" id="cf-send" onclick="cfSend()">Post</button>`);
  document.getElementById('cf-text').value=d.text;
  cfKind(d.kind);_cfPic();
}
function cfText(v){_cfNew().text=v;_cfReady();}
function _cfReady(){const d=CF.draft,b=document.getElementById('cf-send');if(b)b.disabled=!d||!d.text.trim()||(d.kind==='job'&&!d.task)||CF.busy;}
function cfKind(k){
  if(CF.busy)return;
  const d=_cfNew();d.kind=k;if(k!=='job')d.task=null;
  document.querySelectorAll('.cf-kinds button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===k)));
  document.getElementById('cf-text').placeholder=CF_KINDS[k][3];
  const el=document.getElementById('cf-pickjob');el.innerHTML=k==='helper'?'<p class="cf-note">Your skills and rating show under the post, with a button to your profile.</p>':'';
  if(k==='job')_cfJobs();
  _cfReady();
}
async function _cfJobs(){
  const el=document.getElementById('cf-pickjob');el.innerHTML='<p class="cf-note">Loading your jobs…</p>';
  let r;try{r=await sb.from('tasks').select('id,title,type,expires_at,private_for,show_on_map').eq('poster_id',myProfileId||me.id).eq('status','open').order('created_at',{ascending:false}).limit(20);}catch(e){r={error:e};}
  if(!el.isConnected||CF.draft?.kind!=='job')return;
  if(r.error){el.innerHTML='<p class="cf-note">Could not load your jobs. Check your connection.</p>';return;}
  CF.jobs=(r.data||[]).filter(j=>(j.type||'job')==='job'&&!j.private_for&&j.show_on_map!==false&&(!j.expires_at||Date.parse(j.expires_at)>Date.now()));
  if(CF.jobs.length===1)CF.draft.task=CF.jobs[0].id;
  _cfJobsDraw();
}
function _cfJobsDraw(){
  const el=document.getElementById('cf-pickjob');
  el.innerHTML=CF.jobs.length?CF.jobs.map(j=>`<button type="button" aria-pressed="${CF.draft.task===j.id}" onclick="cfJobPick('${escJs(j.id)}')">${esc(j.title||'Job')}</button>`).join(''):'<p class="cf-note">You have no open jobs. Post one first with the + button.</p>';
  _cfReady();
}
function cfJobPick(id){if(CF.busy)return;_cfNew().task=id;_cfJobsDraw();}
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
  const d=_cfNew();if(d.pic)URL.revokeObjectURL(d.pic.url);
  CF.draft=_cfFresh({text:d.text,kind:d.kind,task:d.task,pic:{...p,url:URL.createObjectURL(p.blob)}}); // new id: the earlier photo may be uploaded already
  _cfPic();
}
function cfPicOff(){
  const d=CF.draft;if(CF.busy||!d?.pic)return;
  URL.revokeObjectURL(d.pic.url);CF.draft=_cfFresh({text:d.text,kind:d.kind,task:d.task});_cfPic();
}
function _cfPic(){
  const el=document.getElementById('cf-pic'),p=CF.draft?.pic;if(!el)return;
  el.innerHTML=p?`<div class="cf-prev"><img src="${p.url}" alt="Your photo"><button type="button" aria-label="Remove photo" onclick="cfPicOff()">✕</button></div>`:'';
  const a=document.getElementById('cf-add');if(a)a.textContent=p?'📷 Choose another photo':'📷 Add a photo (optional)';
  _cfReady();
}
function cfDraftClear(){if(CF.draft?.pic)URL.revokeObjectURL(CF.draft.pic.url);CF.draft=null;}
async function cfSend(){
  const d=CF.draft,who=CF.owner,btn=document.getElementById('cf-send'),t=document.getElementById('cf-text');if(CF.busy)return;
  if(!d||!d.text.trim())return toast('Write something first');
  CF.busy=true;btn.disabled=true;btn.textContent='Posting…';t.disabled=true;
  const path=`${who}/${d.id}.jpg`;let r={};
  try{
    if(d.pic&&!d.up){
      const u=await sb.storage.from(CF_BUCKET).upload(path,d.pic.blob,{contentType:'image/jpeg',cacheControl:'86400',upsert:false});
      if(u.error&&!/already exists|duplicate/i.test(u.error.message||''))r={error:/row-level|policy|unauthori/i.test(u.error.message||'')?{message:'This photo can\'t be posted right now'}:u.error};
      else d.up=true;
    }
    if(!r.error)r=await sb.rpc('community_publish',{p_id:d.id,p_kind:d.kind,p_body:d.text.trim(),p_task:d.task,p_photo:!!d.pic,p_width:d.pic?.w??null,p_height:d.pic?.h??null});
  }catch(e){r={error:e};}
  if(CF.owner!==who)return; // signed out meanwhile
  CF.busy=false;
  if(r.error){
    if(btn.isConnected){btn.textContent='Try again';t.disabled=false;_cfReady();}
    return toast('❌ '+(r.error.message||'Check your connection and try again'));
  }
  if(d.pic)CF.urls[path]=d.pic.url; // shown at once, without downloading it again
  CF.draft=null;
  _cfHide();toast('✅ Posted');
  _cfScroller().scrollTop=0;
  cfLoad();
}

// ---------- comments ----------
async function cfOpen(id){
  const x=_cfFind(id);if(!x||CF.busy)return;
  CF.open=id;CF.comments=[];
  _cfSheet(`<div class="modal-title">Comments</div><div class="cf-com" style="border:none">${_cfBy(x,'')}<p>${linkify(esc(x.body||''))}</p></div><div id="cf-coms">${spin()}</div>
    <div class="cf-write"><textarea id="cf-say" rows="1" maxlength="500" aria-label="Your comment" placeholder="Write a comment…"></textarea><button type="button" id="cf-say-go" onclick="cfSay()">Send</button></div>`);
  await cfComments(id);
}
async function cfComments(id){
  const r=await _cfAsk('community_comments_of',{p_post:id}),box=document.getElementById('cf-coms');
  if(CF.open!==id||!box)return;
  if(r.error){box.innerHTML=`<p class="cf-note">${esc(r.error.message||'Could not load the comments')}</p><button type="button" class="cf-go" onclick="cfComments('${escJs(id)}')">Try again</button>`;return;}
  CF.comments=r.data||[];
  const list=CF.comments.filter(_cfSeen);
  box.innerHTML=list.length?list.map(c=>`<div class="cf-com">${_cfBy(c,'')}<p>${linkify(esc(c.body))}</p>${_cfActs('comment',c,'cf-small')}</div>`).join(''):'<p class="cf-note">No comments yet. Be the first.</p>';
  if(_cfFind(id)?.comments!==list.length){_cfBoth(id,x=>{x.comments=list.length;});_cfRedraw();}
}
// The feed behind the sheet, without jumping to the top
function _cfRedraw(){if(!CF.at)return;const b=_cfScroller(),y=b.scrollTop;cfDraw();b.scrollTop=y;}
async function cfSay(){
  const id=CF.open,who=CF.owner,t=document.getElementById('cf-say'),b=document.getElementById('cf-say-go'),body=t.value.trim();
  if(!id||CF.busy)return;if(!body)return toast('Write a comment first');
  if(t._body!==body){t._body=body;t._id=crypto.randomUUID();} // the same words again after an error: the same comment
  CF.busy=true;b.disabled=true;t.disabled=true;
  const r=await _cfAsk('community_comment',{p_id:t._id,p_post:id,p_body:body});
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
  const r=await _cfAsk('community_delete',{p_kind:kind,p_id:id});
  if(r.error){btn.disabled=false;return toast('❌ '+(r.error.message||'Check your connection and try again'));}
  if(r.data)sb.storage.from(CF_BUCKET).remove([r.data]).then(x=>{if(x.error)console.warn('community photo',x.error);},()=>{});
  _cfGone(kind,id);toast('Deleted');
}
function cfReport(kind,id){
  cfMenuClose();
  const x=kind==='comment'?CF.comments.find(c=>c.id===id):_cfFind(id);if(!x)return;
  openReport(x.by,x.name||'this member',null,null);
  if(!_report)return;
  _report.cf={kind,id}; // js/report-block.js submitReport() sends it with community_report()
  document.getElementById('report-sub').textContent=`Report this ${kind} from ${x.name||'this member'}. It will be hidden for you.`;
}
function cfReported(c){_cfGone(c.kind,c.id);}
function _cfGone(kind,id){
  if(kind==='comment'){if(CF.open)cfComments(CF.open);return;}
  CF.items=CF.items.filter(x=>x.id!==id);CF.mine=CF.mine.filter(x=>x.id!==id);
  if(CF.fromMine&&!CF.open)_cfMineDraw(true);
  _cfRedraw();
}
// js/report-block.js doBlock(), unblockUser()
function cfPeopleChanged(){if(CF.on)_cfRedraw();CF.at=0;}

// ---------- my town ----------
const cfAddr=makeAddrSearch({sugId:'cf-sugg',statusId:'cf-townst',pickFn:'cfTownPick',noResults:'No places found. Try the name of your town or city',
  format:item=>{const a=item.address||{};return{main:_cfCity(a)||item.display_name.split(',')[0],sub:[a.state,a.country].filter(Boolean).join(', ')};}});
function _cfCity(a){return a.city||a.town||a.village||a.municipality||a.hamlet||'';}
function cfTownAsk(back){
  document.getElementById('cf-body').innerHTML=`<div class="cf-head"><h2>Which town do you live in?</h2></div>
    <p class="cf-note">You'll see what neighbours share there.</p>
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
