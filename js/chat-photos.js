// Photos in chats (Roman, 25 Dec 2026): job chats, private chats, groups, Contact support and Yoodle team chats.
// Plan and rules: private yoodle-docs repo / project library, yoodle_chat_photos_plan_2026-12. Database: migration chat_photos.
//
// How it fits in:
//  * A photo is an ordinary message ("📷 Photo", or "📷 " + the words sent with it) plus a row in chat_photos. Unread dots,
//    pushes, emails and app versions without this file just show the text. Here the words are drawn under the photo.
//  * Switch: feature_flags 'chat_photos' (admin.html → KILL SWITCHES). While it's off only admins have photos.
//    Asked once per sign-in (my_switches(), js/session.js); when off, nothing else here runs.
//  * Sending: picked → made smaller on the phone (also drops the hidden location) → uploaded to the private bucket
//    chat-photos → chat_photo_send() writes the message. The database checks who may send; Photo in the + menu
//    (index.html, shown with class cp-ok on the chat) only follows it.
//  * Job chats: the button comes once both have written, and photos from the other person stay hidden (not even
//    downloaded) until "Show photos in this chat". Private chats, and messages from the Yoodle team: right away. Yoodi: no photos.
//  * Groups and teams: right away from my contacts, from anyone else after "Show photos from …" (Rhea, 26 Dec 2026).
//  * "Report photo" is there for every photo someone else sent: in its menu (press and hold, js/message-menu.js), on the photo full
//    screen, and on the card of a photo that isn't shown yet. Not under the photo any more (Roman, 31 Dec 2026). It reports exactly that one (chat_photo_report()) and hides it for me.
//    Admins see it in admin.html → REPORTS → Photos. Migration 20261226_001_photo_reports.
//  * No public links: files are downloaded with the member's own sign-in and shown from memory.
//  * iPhone app before 1.2.1: photos are shown, but there's no button to send them. Apple hasn't seen sending photos in those
//    versions (Rhea, 27 Dec 2026). Before 1.2, "Take Photo" in Apple's photo menu would also close the app: no camera text.
//  * Files are deleted after 3 to 4 weeks, a reported one once its report is closed; chat_photos.deleted_at is set and the chat says "Photo deleted".
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.cpX)…). Prefix cp.

var CP={on:false,owner:null,canSend:true,rows:{},shown:{},from:{},hid:null,urls:{},draft:null,seq:0,busy:false,team:null}; // from: per group, whose photos I see. hid: photos I reported (null: not asked yet)
var CP_BUCKET='chat-photos';
var CP_SIDE=1200;          // longest side in pixels
var CP_GOAL=300*1024;      // aim for this
var CP_BYTES=900*1024;     // the bucket takes at most 1 MB
var CP_MARK='📷 ';
var CP_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.500" cy="9.500" r="1.600"/><path d="M4 18l5.500-5.500 3.500 3.500 3-3 4.500 4.500"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
#cp-draft{display:flex;gap:12px;align-items:center;flex-shrink:0;padding:12px 16px 0;background:var(--surface);border-top:1px solid var(--border)}
#cp-draft+#chat-input-bar{border-top:none!important}
#cp-draft+#chat-input-bar #chat-input{max-height:clamp(45px,calc(80vh - 284px),221px)}
#cp-draft .cp-th{position:relative;flex-shrink:0}
#cp-draft img{width:84px;height:84px;object-fit:cover;border-radius:12px;display:block}
#cp-draft .cp-x{position:absolute;top:-12px;right:-12px;width:36px;height:36px;border-radius:50%;border:4px solid var(--surface);background:var(--text);color:var(--surface);font-size:13px;font-weight:800;padding:0;cursor:pointer}
#cp-draft p{margin:0;font:700 13.5px/1.4 'Nunito',sans-serif;color:var(--muted)}
.cp-b{padding:5px 5px 8px!important}
.cp-b .gr-from{padding:4px 9px 2px}
.cp-bare{padding:0!important}
.cp-bare .gr-from,.cp-bare .cp-cap{padding-left:2px;padding-right:2px}
.cp-ph{display:block;max-width:100%;padding:0;border:none;border-radius:14px;overflow:hidden;background:var(--border);color:var(--text2);font:700 13px 'Nunito',sans-serif;cursor:pointer}
.cp-ph img{display:block;width:100%;height:100%;object-fit:contain}
.cp-cap{padding:7px 9px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.cp-gone{display:flex;align-items:center;gap:8px;font-size:13.5px;opacity:.75}
.cp-gone svg{width:18px;height:18px;flex:none}
.cp-hide{width:236px;max-width:100%;box-sizing:border-box;padding:9px 9px 2px}
.cp-hide b{display:block;font-size:15px;font-weight:800;margin-bottom:4px}
.cp-hide p{margin:0 0 12px;font-size:13.5px;color:var(--text2)}
.cp-hide button{display:block;width:100%;min-height:44px;border:none;border-radius:12px;font:800 14px 'Nunito',sans-serif;cursor:pointer}
.cp-hide .cp-show{background:var(--btn-a);color:#fff}
.cp-hide .cp-rep{margin-top:4px;background:transparent;color:#DC5046}
#cp-full{position:fixed;inset:0;z-index:20000;background:#000;color:#fff;display:flex;flex-direction:column;font-family:'Nunito',sans-serif;padding-top:var(--sat,0px);padding-bottom:var(--sab,0px)}
#cp-full .cp-top{display:flex;align-items:center;gap:12px;padding:14px 16px}
#cp-full .cp-top>div{min-width:0;flex:1}
#cp-full b{display:block;font-size:16px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cp-full small{font-size:13px;font-weight:600;color:#C9CFC9}
#cp-full button{width:44px;height:44px;flex-shrink:0;border-radius:50%;border:none;background:#262B28;color:#fff;font-size:20px;font-weight:800;cursor:pointer}
#cp-full .cp-top .cp-frep{width:auto;padding:0 16px;border-radius:22px;font:800 14px 'Nunito',sans-serif}
#cp-full .cp-img{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;touch-action:pinch-zoom}
#cp-full img{max-width:100%;max-height:100%;object-fit:contain}`;
  document.head.appendChild(s);
})();

// ---------- on / off ----------
// js/session.js showApp(), once per sign-in
async function cpInit(){
  if(!sb||!me)return;
  cpReset();
  const who=CP.owner=myProfileId||me.id;
  const[r,can]=await Promise.all([mySwitches().then(x=>x,()=>({})),_cpCanSend()]);
  if(CP.owner!==who)return; // signed out or switched account meanwhile
  CP.canSend=can;CP.on=!r.error&&r.data?.chat_photos===true;
  if(CP.on&&document.getElementById('chat-modal')?.classList.contains('open'))loadChatMessages(true); // a chat opened from a push before the answer came
}
// Signed out (js/session.js closeAllMemberOverlays): nothing of this account stays in memory
function cpReset(){
  cpLeave();
  Object.values(CP.urls).forEach(u=>URL.revokeObjectURL(u));
  CP.on=false;CP.owner=null;CP.rows={};CP.shown={};CP.from={};CP.hid=null;CP.urls={};CP.team=null;
}
// Sending on iPhone: from app 1.2.1 on, the first version Apple reviews with it. Website and Android app: always.
async function _cpCanSend(){
  if(!IS_NATIVE||window.Capacitor.getPlatform()!=='ios')return true;
  try{const v=(await window.Capacitor.Plugins.App.getInfo()).version;return auCmp(v,'1.2.1')>=0;}catch(e){return false;}
}
// Another chat opens, or this one closes: js/chat.js, js/messages.js, js/new-chats.js, js/support-chat.js
function cpLeave(){
  CP.seq++;CP.busy=false;CP.from={}; // asked again next time: someone may be my contact by then
  cpClear();cpFullClose();
  Object.keys(CP.urls).slice(0,-30).forEach(k=>{URL.revokeObjectURL(CP.urls[k]);delete CP.urls[k];}); // memory: keep the newest 30
  document.getElementById('chat-modal')?.classList.remove('cp-ok');
}
// The chat on screen: {kind,id}, as the database names them. null: none, or one without photos.
function _cpThread(){
  if(window.YOODI&&YOODI.active)return null;
  const c=window.ncChatId?ncChatId():null;
  return c?{kind:'chat',id:c}:activeChatConvId?{kind:'job',id:activeChatConvId}:null;
}

function _cpGroup(){return !!(window.grActive&&grActive());}
function _cpYoodle(){return !!((window.SUPPORT&&SUPPORT.active)||document.getElementById('chat-modal')?.classList.contains('team-chat'));} // a chat with Yoodle itself: nobody to report
function _cpName(id){return _cpGroup()?GR.names[id]||'Someone':activeChatOtherName;}
// Not shown yet: a job chat where I didn't choose to see photos, or someone in a group who isn't my contact
function _cpAsks(t,sender){return t.kind==='job'?!CP.shown[t.id]:_cpGroup()&&!CP.from[t.id]?.has(sender);}

// ---------- in the chat ----------
// Before the messages are drawn: which of them have a photo, and in a job chat whether I chose to see photos.
// Asks nothing when there's no photo message. Never fails: without an answer the text is shown.
async function cpLoad(msgs){
  const t=_cpThread();if(!CP.on||!t||!msgs.some(m=>(m.body||'').startsWith(CP_MARK)))return;
  // Known photos are asked again each time: an admin may have removed one since (deleted_at)
  const ids=msgs.filter(m=>(m.body||'').startsWith(CP_MARK)&&(!(m.id in CP.rows)||(CP.rows[m.id]&&!CP.rows[m.id].deleted_at))).map(m=>m.id),col=t.kind==='job'?'message_id':'chat_message_id',who=CP.owner,asks=[];
  for(let i=0;i<ids.length;i+=100)asks.push(sb.from('chat_photos').select('id,sender_id,path,width,height,deleted_at,'+col).in(col,ids.slice(i,i+100)));
  const view=t.kind==='job'&&!CP.shown[t.id]?sb.from('chat_photo_views').select('conversation_id').eq('conversation_id',t.id).maybeSingle():null;
  const from=_cpGroup()&&!CP.from[t.id]?sb.rpc('chat_photo_from',{p_chat:t.id}):null;
  const hid=CP.hid?null:sb.from('reports').select('photo_id').eq('reporter_id',who).not('photo_id','is',null);
  if(!asks.length&&!view&&!from&&!hid)return;
  try{
    const[v,f,h,...rs]=await Promise.all([view,from,hid,...asks]);
    if(CP.owner!==who)return;
    if(v?.data)CP.shown[t.id]=true;
    if(f&&!f.error)CP.from[t.id]=new Set(f.data||[]); // no answer: they stay hidden behind the button
    if(h&&!h.error)CP.hid=new Set((h.data||[]).map(r=>r.photo_id));
    if(rs.some(r=>r.error))return;
    rs.forEach(r=>r.data.forEach(p=>{CP.rows[p[col]]=p;if(p.deleted_at)_cpForget(p.path);}));
    ids.forEach(id=>{if(!(id in CP.rows))CP.rows[id]=null;}); // someone typed "📷" themselves
  }catch(e){console.warn('photos',e);}
}
// One message with a photo, or '' for the ordinary bubble. from: who wrote it, in a group. mid: with 👍 👎 and the message menu (js/reactions.js)
function cpMsgHtml(m,isMe,from,mid){
  const p=CP.on&&CP.rows[m.id];if(!p)return'';
  const t=_cpThread();if(!t)return'';
  const said=(m.body||'').slice(CP_MARK.length),cap=said&&said!=='Photo'?`<div class="cp-cap">${linkifyYoodle(esc(said))}</div>`:'';
  let h,bare=false; // bare: a photo on screen has no bubble around it (Roman, 25 Dec 2026)
  if(p.deleted_at)h=`<div style="padding:5px 9px 0"><div class="cp-gone">${CP_ICON}Photo deleted</div></div>`;
  else if(!isMe&&CP.hid?.has(p.id))h=`<div style="padding:5px 9px 0"><div class="cp-gone">${CP_ICON}You reported this photo</div></div>`;
  else if(!isMe&&_cpAsks(t,p.sender_id)){
    const who=esc(_cpName(p.sender_id)),grp=t.kind==='chat';
    h=`<div class="cp-hide"><b>${who} sent a photo</b><p>${grp?`${who} isn’t in your contacts. `:''}Yoodle doesn’t check photos. Some may be offensive or upsetting. You can report any photo.</p><button type="button" class="cp-show" data-by="${esc(p.sender_id)}" onclick="cpShow(this)">${grp?`Show photos from ${who}`:'Show photos in this chat'}</button>${_cpYoodle()?'':`<button type="button" class="cp-rep" data-cp="${esc(m.id)}" onclick="cpReport(this)">Report photo</button>`}</div>`;
  }
  else{
    bare=true;
    const u=CP.urls[p.path],r=p.width/p.height,w=Math.round(Math.min(270,320*r)); // the whole photo, never cropped: at most 270 wide and 320 high (Roman, 25 Dec 2026)
    h=`<button type="button" class="cp-ph" style="width:${w}px;aspect-ratio:${p.width}/${p.height}" aria-label="Open photo" data-cp="${esc(m.id)}" data-me="${isMe?1:0}" data-by="${esc(m.sender_id||'')}" data-at="${esc(m.created_at)}" onclick="cpOpen(this)">${u?`<img src="${u}" alt="">`:''}</button>`;
  }
  return `<div${mid?` data-mid="${esc(m.id)}" data-me="${isMe?1:0}"`:''} style="display:flex;justify-content:${isMe?'flex-end':'flex-start'};margin-bottom:10px"><div class="cp-b${bare?' cp-bare':''}" style="max-width:75%;${bare?'color:var(--text)':`border-radius:${isMe?'18px 18px 4px 18px':'18px 18px 18px 4px'};background:${isMe?'var(--btn-a)':'var(--surface2)'};color:${isMe?'#fff':'var(--text)'}`};font-size:14px;font-weight:600;line-height:1.4">${from||''}${h}${cap}<div style="font-size:11.5px;opacity:.6;margin-top:4px;padding-right:${bare?2:9}px;text-align:right">${timeAgo(m.created_at)}</div></div></div>`;
}
// js/chat.js: the chat on screen is one we started as the Yoodle team. Photos right away, as the database allows (Roman, 27 Dec 2026)
function cpTeam(){
  CP.team=activeChatConvId;
  if(CP.on&&CP.canSend&&CP.team)document.getElementById('chat-modal').classList.add('cp-ok');
}
// After the messages are drawn: the button, and the photos that are in view
function cpAfter(msgs){
  const modal=document.getElementById('chat-modal'),t=_cpThread();if(!modal)return;
  const mine=m=>m.sender_id===CP.owner,yoodle=_cpYoodle();
  modal.classList.toggle('cp-ok',!!(CP.on&&CP.canSend&&t&&(t.kind==='chat'||yoodle||CP.team===t.id||(msgs.some(mine)&&msgs.some(m=>!mine(m))))));
  if(!CP.on)return;
  const el=document.getElementById('chat-messages'),todo=[...el.querySelectorAll('.cp-ph[data-cp]')].filter(b=>!b.querySelector('img'));
  if(!todo.length)return;
  if(CP.io)CP.io.disconnect();
  const io=CP.io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){io.unobserve(e.target);_cpFill(e.target);}}),{root:el,rootMargin:'400px'});
  todo.forEach(b=>io.observe(b));
}
function _cpForget(path){if(window.ksPhotoDrop)ksPhotoDrop(path);if(CP.urls[path]){URL.revokeObjectURL(CP.urls[path]);delete CP.urls[path];}} // the downloaded picture
async function _cpFill(b){
  const p=CP.rows[b.dataset.cp],who=CP.owner;if(!p)return;
  b.textContent='';
  if(!CP.urls[p.path]){
    const t=_cpThread(),chat=window.ksPhoto&&t?.kind==='chat'?t.id:null; // private chats, groups and teams: kept on this device (js/chat-store.js)
    let r=null;
    if(chat){const kept=await ksPhoto(p.path);if(kept)r={data:kept,kept:true};}
    if(!r)try{r=await sb.storage.from(CP_BUCKET).download(p.path);}catch(e){r={error:e};}
    if(CP.owner!==who)return;
    if(r.error||!r.data){if(b.isConnected)b.textContent='Tap to load the photo';return;}
    if(chat&&!r.kept&&_cpThread()?.id===chat)ksPhotoPut(p.path,chat,r.data,b.dataset.at);
    if(!CP.urls[p.path])CP.urls[p.path]=URL.createObjectURL(new Blob([r.data],{type:'image/jpeg'})); // always as a picture, whatever the file says it is
  }
  if(b.isConnected&&!b.querySelector('img')){const i=new Image();i.alt='';i.src=CP.urls[p.path];b.replaceChildren(i);}
}
async function cpShow(btn){
  const t=_cpThread(),by=btn.dataset.by,grp=_cpGroup();if(!t||(t.kind!=='job'&&!grp))return;
  btn.disabled=true;
  let r;try{r=await(grp?sb.rpc('chat_photo_show_from',{p_chat:t.id,p_sender:by}):sb.rpc('chat_photo_show',{p_conversation:t.id}));}catch(e){r={error:e};}
  btn.disabled=false;
  if(r.error)return toast('❌ '+(r.error.message||'Check your connection and try again'));
  if(_cpThread()?.id!==t.id){if(!grp)CP.shown[t.id]=true;return;} // another chat was opened meanwhile
  if(!grp)CP.shown[t.id]=true;
  else CP.from[t.id]?.add(by); // no list yet (it couldn't be loaded): cpLoad() asks for all of it, or my contacts' photos would stay hidden
  loadChatMessages(true);
}

// ---------- report one photo ----------
function cpReport(b){
  const p=CP.rows[b.dataset.cp];if(!p||!_cpThread())return;
  const name=_cpName(p.sender_id);
  cpFullClose();
  openReport(p.sender_id,name,null,null);
  if(!_report)return;
  _report.photoId=p.id; // js/report-block.js submitReport() sends it with chat_photo_report()
  document.getElementById('report-sub').textContent=`Report this photo from ${name}. It will be hidden for you.`;
}
// js/report-block.js, once the report is sent: gone from my chat and from memory
function cpReported(id){
  if(CP.hid)CP.hid.add(id);
  const p=Object.values(CP.rows).find(x=>x&&x.id===id);
  if(p)_cpForget(p.path);
  if(_cpThread()&&document.getElementById('chat-modal')?.classList.contains('open'))loadChatMessages(true);
}

// ---------- full screen ----------
async function cpOpen(b){
  const p=CP.rows[b.dataset.cp];if(!p)return;
  if(!CP.urls[p.path]){await _cpFill(b);return;}
  cpFullClose();
  CP.back=b;
  const mine=b.dataset.me==='1',who=mine?'You':_cpName(b.dataset.by),d=new Date(b.dataset.at);
  const w=document.createElement('div');w.id='cp-full';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','Photo');
  w.innerHTML=`<div class="cp-top"><div><b>${esc(who)}</b><small>${esc(d.toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</small></div>${mine||_cpYoodle()?'':`<button type="button" class="cp-frep" data-cp="${esc(b.dataset.cp)}" onclick="cpReport(this)">Report photo</button>`}<button type="button" class="cp-close" aria-label="Close photo" onclick="cpFullClose()">✕</button></div><div class="cp-img"><img src="${CP.urls[p.path]}" alt="Photo from ${esc(who)}"></div>`;
  document.body.appendChild(w);
  document.addEventListener('keydown',_cpKey);
  w.querySelector('.cp-close').focus({preventScroll:true});
}
function _cpKey(e){
  if(e.key==='Escape')cpFullClose();
  else if(e.key==='Tab'){ // stays in here: Report photo and ✕
    const all=[...document.querySelectorAll('#cp-full button')],i=all.indexOf(document.activeElement);
    e.preventDefault();all[(i+(e.shiftKey?-1:1)+all.length)%all.length]?.focus();
  }
}
function cpFullClose(){
  const w=document.getElementById('cp-full');document.removeEventListener('keydown',_cpKey);if(!w)return;
  w.remove();if(CP.back?.isConnected)CP.back.focus({preventScroll:true});CP.back=null;
}

// ---------- pick, make smaller, send ----------
function cpPick(){
  if(CP.busy||!_cpThread())return;
  let i=document.getElementById('cp-file');
  if(!i){i=document.createElement('input');i.type='file';i.id='cp-file';i.accept='image/jpeg,image/png,image/webp';i.style.display='none';i.onchange=()=>{const f=i.files&&i.files[0];i.value='';if(f)cpPicked(f);};document.body.appendChild(i);} // these types: iPhone turns its HEIC photos into JPEG for us
  i.click();
}
async function cpPicked(file){
  const t=_cpThread(),seq=CP.seq;if(!t)return;
  let d;
  try{d=await _cpShrink(file);}catch(e){console.warn('photo',e);return toast('This photo can\'t be opened. Try another one');}
  if(seq!==CP.seq)return; // another chat was opened meanwhile
  cpClear();
  if(window.mmReplyClear)mmReplyClear(); // a photo is sent on its own, not as a reply
  CP.draft={...d,t,url:URL.createObjectURL(d.blob),path:`${CP.owner}/${t.kind}/${t.id}/${crypto.randomUUID()}.jpg`,up:false};
  const el=document.createElement('div');el.id='cp-draft';
  el.innerHTML=`<div class="cp-th"><img src="${CP.draft.url}" alt="Your photo"><button type="button" class="cp-x" aria-label="Remove photo" onclick="cpClear()">✕</button></div><p>Photos are deleted after 3 to 4 weeks.</p>`;
  document.getElementById('chat-input-bar').before(el);
}
// Redrawn on a canvas: smaller, the right way up, and without the hidden details (place, phone) of the original
async function _cpShrink(file){
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const w0=img.naturalWidth,h0=img.naturalHeight;if(!w0||!h0)throw new Error('empty picture');
    for(const[side,q]of[[CP_SIDE,.75],[CP_SIDE,.6],[1000,.55],[900,.45]]){
      const k=Math.min(1,side/Math.max(w0,h0)),w=Math.max(1,Math.round(w0*k)),h=Math.max(1,Math.round(h0*k)),c=document.createElement('canvas');
      c.width=w;c.height=h;
      const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
      c.width=c.height=0; // iPhone: give the memory back now
      if(!blob||blob.type!=='image/jpeg')throw new Error('no JPEG');
      if(blob.size<=CP_GOAL||(side===900&&blob.size<=CP_BYTES))return{blob,w,h};
    }
    throw new Error('too big');
  }finally{URL.revokeObjectURL(url);}
}
function cpClear(){
  if(CP.busy)return;
  if(CP.draft)URL.revokeObjectURL(CP.draft.url);
  CP.draft=null;document.getElementById('cp-draft')?.remove();
}
// js/chat.js sendMessage(), first: true when a photo is waiting to be sent
function cpSendHook(){
  const d=CP.draft,t=_cpThread();if(!d)return false;
  if(t?.id!==d.t.id||t.kind!==d.t.kind){CP.seq++;CP.busy=false;cpClear();return false;} // picked for another chat: never send it here
  cpSend();return true;
}
async function cpSend(){
  const d=CP.draft,seq=CP.seq,inp=document.getElementById('chat-input');if(!d||CP.busy)return;
  const cap=inp.value.trim();if(cap.length>1000)return toast('Please keep it under 1000 characters with a photo');
  const note=document.querySelector('#cp-draft p');
  CP.busy=true;note.textContent='Sending…';inp.value='';
  let r={};
  try{
    if(!d.up){
      const u=await sb.storage.from(CP_BUCKET).upload(d.path,d.blob,{contentType:'image/jpeg',cacheControl:'86400',upsert:false});
      if(u.error&&!/already exists|duplicate/i.test(u.error.message||''))r={error:/row-level|policy|unauthori/i.test(u.error.message||'')?{message:'This photo can\'t be sent here right now'}:u.error}; // already there: the answer to an earlier try was lost
      else d.up=true;
    }
    if(!r.error)r=await sb.rpc('chat_photo_send',{p_path:d.path,p_width:d.w,p_height:d.h,p_caption:cap||null});
  }catch(e){r={error:e};}
  if(seq!==CP.seq){tabDirty('messages');if(r.error)toast('❌ Your photo wasn\'t sent');return;} // they left the chat
  CP.busy=false;
  if(r.error){note.textContent='Not sent. Tap ↑ to try again.';if(!inp.value)inp.value=cap;toast('❌ '+(r.error.message||'Check your connection and try again'));return;}
  if(d.t.kind==='chat'&&window.ksPhotoPut)ksPhotoPut(d.path,d.t.id,d.blob);
  if(!CP.urls[d.path]){CP.urls[d.path]=d.url;d.url='';} // shown at once, without downloading it again
  cpClear();
  tabDirty('messages');
  loadChatMessages(true);
  refreshUnreadCount();
  maybeAskPushAfterSend();
}
