// Ways to connect (Yoodle Connect, step 7 of 9; 23 Dec 2026). The Contacts screen itself is js/contacts.js.
// Plan: private yoodle-docs repo, ideas/2026-12-23-yoodle-connect-dev-plan.md, Milestone 2.
//
//  1. Job chat: once both people have written, a card at the end of the chat asks "Keep Priya as a contact?".
//  2. After a job: a 4 or 5 star rating is followed by "Connect with Mike for next time?".
//  3. "Invite to connect" in Contacts: a link that works once, for 7 days.
//  4. "My QR code" in Contacts: a new code every 60 seconds; both people confirm.
//  5. Opening a link or a scanned code (?connect=...): an invitation page when signed out, a confirm sheet when signed in.
//     The invitation is kept in localStorage so it survives sign-in (Google sign-in reloads the page).
//     On an iPhone the page also has "Open in the Yoodle app" (step 8): ca.yoodle.app://connect?c=<code>, the link type the app
//     already uses for sign-in. App updates before 1.1.2 open without showing the invitation.
//
//  * 1 to 4 show only where the new chats are on (NC.on). 5 works for anyone holding a link; the database decides.
//  * The database makes every decision (contact_request, connect_link_create, connect_qr, connect_link_open,
//    connect_link_accept). No emails and nothing in the bell: requests show as the count on the address-book icon.
//  * QR drawing: qrcode-generator, locked to 2.0.4 with a file check (integrity), loaded only when the QR screen opens.
// Classic script, same global scope as the other js/ files (js/README.md). Prefix cn; ctChatReset, ctChatTask, ctChatMsgs
// and ctAfterRating are hooks called from js/chat.js, js/messages.js, js/session.js and js/ratings.js.

var CN={task:null,other:null,both:false,shown:false,link:null,qr:null,busy:false,inv:null,guest:null};
var CN_KEY='yoodle_connect_land',CN_HIDE='yoodle_connect_hide';
var CN_QR_LIB={src:'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js',integrity:'sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA'};
var CN_BOOK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="3" width="15" height="18" rx="2.5"/><path d="M3 8h4M3 12h4M3 16h4"/><circle cx="13" cy="9.5" r="2.3"/><path d="M9.2 16.5c.4-2.1 1.900-3.200 3.800-3.200s3.400 1.100 3.800 3.200"/></svg>';
var CN_SHARE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/></svg>';

(function(){
  const s=document.createElement('style');
  s.textContent=`
.cn-card{display:flex;align-items:center;gap:12px;margin:14px 0 6px;padding:12px 14px;background:var(--surface);border:1.5px solid var(--purple);border-radius:16px;color:var(--text)}
.cn-card>span{flex:1;min-width:0}
.cn-card b{display:block;font-size:15.5px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.cn-card small,.cn-quiet{font-size:13.5px;font-weight:700;color:var(--muted);line-height:1.4}
.cn-quiet{text-align:center;margin:0 0 10px}
.cn-hide{border:none;background:none;padding:12px;margin:-12px 0;color:var(--muted);font:800 13.5px 'Nunito',sans-serif;text-decoration:underline;cursor:pointer}
.cn-ic{width:40px;height:40px;flex:none;border-radius:50%;background:var(--surface2);color:var(--lime);display:flex;align-items:center;justify-content:center}
.cn-ic svg{width:22px;height:22px}
.cn-btn{display:flex;align-items:center;justify-content:center;gap:8px}
.cn-btn svg{width:18px;height:18px;flex:none}
.cn-mid{text-align:center}
.cn-mid h2{font-size:21px;font-weight:800;line-height:1.3;margin:12px 0 6px;overflow-wrap:anywhere}
.cn-stars{font-size:30px;letter-spacing:4px;color:#E0A526;line-height:1.2}
.cn-line{width:100%;min-height:48px;margin-top:10px;border-radius:var(--radius-sm);border:1.5px solid var(--border);background:var(--surface);color:var(--text);font:800 15px 'Nunito',sans-serif;cursor:pointer}
.cn-qr{width:240px;height:240px;max-width:100%;margin:14px auto;border-radius:16px;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;color:#4A5A4E;font-size:14px;font-weight:700}
.cn-qr svg{width:100%;height:100%;display:block}
.cn-url{width:100%;box-sizing:border-box;min-height:48px;padding:0 14px;margin:4px 0 0;border-radius:12px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:700 16px 'Nunito',sans-serif;text-overflow:ellipsis}
#cn-invite{position:fixed;inset:0;z-index:2000;overflow-y:auto;background:var(--bg);color:var(--text);font-family:'Nunito',sans-serif;font-weight:700}
.cn-page{box-sizing:border-box;min-height:100%;max-width:440px;margin:0 auto;padding:calc(var(--sat,0px) + 22px) 18px calc(var(--sab,0px) + 22px);display:flex;flex-direction:column;gap:18px}
.cn-logo{font-family:'Fredoka One',cursive;font-size:30px;text-align:center;line-height:1.2}
.cn-page h1{font-size:24px;font-weight:800;line-height:1.3;margin:14px 0 8px;overflow-wrap:anywhere}
.cn-box{background:var(--surface);border:1.5px solid var(--border);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:14px}
.cn-box div{display:flex;align-items:center;gap:12px;font-size:15px;line-height:1.4}`;
  document.head.appendChild(s);
})();

function _cnOn(){return !!(window.NC&&NC.on&&sb&&me);}
function _cnHidden(id){try{return(JSON.parse(localStorage.getItem(CN_HIDE)||'[]')||[]).includes(id);}catch(e){return false;}}
function _cnHide(id){try{const a=(JSON.parse(localStorage.getItem(CN_HIDE)||'[]')||[]).filter(x=>x!==id).slice(-199);a.push(id);localStorage.setItem(CN_HIDE,JSON.stringify(a));}catch(e){}}
function _cnMine(id){return id===me.id||id===myProfileId;}
function _cnAskPush(t){if(window.maybeAskPushAfterSend)maybeAskPushAfterSend(t);} // js/chat.js: at most once a week

// ---------- 1. the card in a job chat ----------
function ctChatReset(){CN.task=null;CN.other=null;CN.both=false;CN.shown=false;document.getElementById('cn-chat')?.remove();}
function ctChatTask(task,other){ // only real job chats get here (js/chat.js openChat)
  if(!_cnOn()||other!==activeChatDoerId)return;
  CN.task=task.id;CN.other=other;cnCard();
  if(!CT.loaded)ctLoad().then(cnCard);
}
function ctChatMsgs(rows){
  CN.both=rows.some(m=>_cnMine(m.sender_id))&&rows.some(m=>!_cnMine(m.sender_id));cnCard();
}
function cnCard(){
  document.getElementById('cn-chat')?.remove();
  const el=document.getElementById('chat-messages');
  if(!el||!_cnOn()||!CT.loaded||!CN.both||!CN.other||CN.task!==activeChatTaskId||CN.other!==activeChatDoerId||!activeChatConvId)return;
  const r=_ctRow(CN.other),n=esc(activeChatOtherName);
  if(r&&r.state==='contact')return;
  let h;
  if(r&&r.state==='sent')h=`<div class="cn-quiet">You asked ${n} to connect.</div>`;
  else if(r)h=`<div class="cn-card"><div class="cn-ic">${CN_BOOK}</div><span><b>${n} wants to connect</b><small>Message again without a new job</small></span><button type="button" class="ct-pill" onclick="ctCard('${escJs(CN.other)}')">Respond</button></div>`;
  else if(_cnHidden(CN.other))return;
  else h=`<div class="cn-card"><div class="cn-ic">${CN_BOOK}</div><span><b>Keep ${n} as a contact?</b><small>Message again without a new job</small></span><button type="button" class="ct-pill" onclick="cnChatAsk(this)">Connect</button></div><div class="cn-quiet">Only you see this. ${n} accepts before you're connected.<br><button type="button" class="cn-hide" onclick="cnChatHide()">Not now</button></div>`;
  const end=!CN.shown||el.scrollHeight-el.scrollTop-el.clientHeight<80;CN.shown=true; // in view the first time; later only if already at the end
  el.insertAdjacentHTML('beforeend',`<div id="cn-chat">${h}</div>`);
  if(end)el.scrollTop=el.scrollHeight;
}
function cnChatHide(){if(CN.other)_cnHide(CN.other);cnCard();}
async function cnChatAsk(btn){
  btn.disabled=true;
  await cnRequest(activeChatConvId,activeChatOtherName);
  btn.disabled=false;cnCard();
}
// Ask someone from one of our job chats. True when a request is out or we're connected.
async function cnRequest(conv,name){
  if(CN.busy||!conv)return false;
  CN.busy=true;
  const{data,error}=await sb.rpc('contact_request',{p_conversation:conv});
  CN.busy=false;
  if(error){toast('❌ '+error.message);return false;}
  const res=data?.result;
  toast({sent:`Request sent to ${name}`,already_sent:`You asked ${name} recently. You can ask again later`,connected:`You and ${name} are now contacts`,already_contacts:`${name} is already a contact`,too_many:'You\'ve sent 10 requests today. Try again tomorrow.'}[res]||`You can't connect with ${name} right now`);
  await ctLoad();
  if(res==='connected')_cnAskPush('Get notified when they write');
  return res!=='too_many'&&res!=='not_available';
}

// ---------- 2. after a job ----------
// js/ratings.js, once a rating is saved. Only after 4 or 5 stars, and only if both wrote in the job's chat.
async function ctAfterRating(taskId,other,score){
  if(!_cnOn()||score<4||!other||_cnMine(other)||_cnHidden(other))return;
  const who=me.id;
  if(!CT.loaded)await ctLoad();
  if(!CT.loaded||_ctRow(other))return; // already a contact, or a request is open
  const pid=myProfileId||me.id;
  const[{data:convs},{data:p}]=await Promise.all([
    sb.from('conversations').select('id,poster_id,applicant_id').eq('task_id',taskId),
    sb.from('profiles').select('name').eq('id',other).maybeSingle()]);
  const c=(convs||[]).find(x=>(x.poster_id===pid&&x.applicant_id===other)||(x.poster_id===other&&x.applicant_id===pid));
  if(!c)return;
  const wrote=id=>sb.from('messages').select('id').eq('conversation_id',c.id).eq('sender_id',id).limit(1);
  const[a,b]=await Promise.all([wrote(pid),wrote(other)]);
  if(!a.data?.length||!b.data?.length||!me||me.id!==who)return;
  const name=p?.name||'this person',n=esc(name);
  cnSheet(`Connect with ${name}`,`<div class="cn-mid"><div class="ct-sub">Job complete. You rated ${n} ${score} stars</div><div class="cn-stars" aria-hidden="true">${'★'.repeat(score)}</div>`
    +`<h2>Connect with ${n} for next time?</h2><p class="ct-p">${n} gets a request. If they say yes, you can message again without a new job.</p></div>`
    +`<button type="button" class="btn-primary cn-btn" id="cn-ask">${CN_BOOK}Connect</button><button type="button" class="ct-quiet" id="cn-no">Not now</button>`);
  document.getElementById('cn-ask').onclick=async e=>{e.currentTarget.disabled=true;if(await cnRequest(c.id,name))closeOv('ct-sheet');else{const x=document.getElementById('cn-ask');if(x)x.disabled=false;}};
  document.getElementById('cn-no').onclick=()=>{_cnHide(other);closeOv('ct-sheet');};
}
// The Contacts bottom sheet (js/contacts.js) with other content
function cnSheet(label,html){
  CT.sheet=null;CT.pick='active';
  const el=_ctSheetEl(),box=el.querySelector('.modal-sheet');
  document.getElementById('ct-body').innerHTML=html;
  box.setAttribute('aria-label',label);box.scrollTop=0;
  openOv('ct-sheet');
}

// ---------- 3. invitation link ----------
function cnInviteBtn(){return`<button type="button" class="btn-primary cn-btn" onclick="cnInvite(this)">${CN_SHARE}Invite to connect</button><div class="ct-foot" style="margin-top:8px">A link works once and expires after 7 days.</div>`;}
// Staging hands out staging links, so an invitation can be tried before it's live
function _cnUrl(d){return IS_STAGING?AUTH_RETURN+'?connect='+d.token:d.url;}
var CN_TEXT='Let\'s stay in touch on Yoodle, where neighbours help each other with everyday jobs. This invitation is just for you:';
async function cnInvite(btn){
  if(!_cnOn()||CN.busy)return;
  if(!CN.link){ // a link nobody was sent yet is used again
    CN.busy=true;if(btn)btn.disabled=true;
    const{data,error}=await sb.rpc('connect_link_create');
    CN.busy=false;if(btn)btn.disabled=false;
    if(error)return toast('❌ '+error.message);
    if(data?.result!=='ok')return toast('You\'ve made 10 invitations today. Try again tomorrow.');
    CN.link=_cnUrl(data);
  }
  const url=CN.link;
  if(navigator.share){
    try{await navigator.share({text:CN_TEXT,url});CN.link=null;cnQrClose();toast('Invitation shared');return;}
    catch(e){if(e&&e.name==='AbortError')return;} // closed the share menu: keep the link for next time
  }
  cnQrClose();
  cnSheet('Invite to connect',`<div class="modal-title">Invite to connect</div><p class="ct-p">Send this link to one person. It works once and expires after 7 days.</p><input class="cn-url" id="cn-url" readonly aria-label="Invitation link" value="${esc(url)}" onclick="this.select()"><button type="button" class="btn-primary" onclick="cnCopy()">Copy invitation</button><div class="ct-foot" style="margin-top:8px">For another person, tap Invite to connect again.</div>`);
}
async function cnCopy(){
  const i=document.getElementById('cn-url');if(!i)return;
  const full=CN_TEXT+' '+i.value;let ok=true;
  try{await navigator.clipboard.writeText(full);}
  catch(e){const ta=document.createElement('textarea');ta.value=full;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();try{ok=document.execCommand('copy');}catch(x){ok=false;}ta.remove();}
  if(!ok){i.select();return toast('Press and hold the link to copy it');}
  CN.link=null;closeOv('ct-sheet');toast('📋 Copied! Paste it into a message');
}

// ---------- 4. my QR code ----------
function _cnLib(){
  if(window.qrcode)return Promise.resolve();
  return CN.lib||(CN.lib=new Promise((ok,no)=>{
    const s=document.createElement('script');s.src=CN_QR_LIB.src;s.integrity=CN_QR_LIB.integrity;s.crossOrigin='anonymous';
    s.onload=()=>window.qrcode?ok():no(new Error('qr'));s.onerror=()=>{CN.lib=null;s.remove();no(new Error('qr'));};
    document.head.appendChild(s);
  }));
}
async function cnQrOpen(){
  if(!_cnOn())return;
  let el=document.getElementById('cn-qr');
  if(!el){
    el=document.createElement('div');el.className='modal-ov';el.id='cn-qr';
    el.onclick=e=>{if(e.target===el)cnQrClose();};
    el.innerHTML=`<div class="modal-sheet cn-mid" role="dialog" aria-modal="true" aria-label="My QR code"><div class="modal-handle"></div><h2 id="cn-qr-n" style="margin-top:0">My QR code</h2><div class="cn-qr" id="cn-qr-c"></div><div class="ct-sub" id="cn-qr-t" style="min-height:19px"></div><p class="ct-p" style="margin-top:12px">Ask your neighbour to point their phone camera at this code. You both confirm before you connect.</p><button type="button" class="cn-line cn-btn" onclick="cnInvite(this)">${CN_SHARE}Share a link instead</button><button type="button" class="ct-quiet" onclick="cnQrClose()">Close</button></div>`;
    _ctSheetEl().before(el);
  }
  cnQrClose();
  const q=CN.qr={seen:CT.loaded?_cnScans().map(_cnScanKey):null,next:0,n:0,busy:false,timer:0};
  document.getElementById('cn-qr-c').innerHTML=spin();document.getElementById('cn-qr-t').textContent='';
  openOv('cn-qr');
  getMyName().then(n=>{if(CN.qr===q&&n)document.getElementById('cn-qr-n').textContent=n;});
  q.timer=setInterval(()=>cnQrTick(q),1000);cnQrTick(q);
}
async function cnQrTick(q){
  if(CN.qr!==q||q.busy||document.hidden)return;
  if(++q.n%3===0&&!q.look){q.look=true;ctLoad().finally(()=>{q.look=false;});} // has someone scanned it? One look at a time
  const left=Math.ceil((q.next-Date.now())/1000);
  if(left>0){document.getElementById('cn-qr-t').textContent=`New code in ${left} second${left===1?'':'s'}`;return;}
  q.busy=true;
  try{
    await _cnLib();
    const{data,error}=await sb.rpc('connect_qr');
    if(CN.qr!==q)return;
    if(error||data?.result!=='ok')throw error||new Error('qr');
    const c=qrcode(0,'M');c.addData(_cnUrl(data));c.make(); // library docs: type 0 = smallest that fits
    document.getElementById('cn-qr-c').innerHTML=c.createSvgTag({cellSize:4,margin:16,scalable:true}); // 4 modules of white around it
    q.next=Date.now()+(data.refresh_in||60)*1000;
    document.getElementById('cn-qr-t').textContent='';
  }catch(e){
    if(CN.qr!==q)return;
    clearInterval(q.timer);
    document.getElementById('cn-qr-c').textContent='Could not load your code';
    document.getElementById('cn-qr-t').innerHTML='<button type="button" class="cn-hide" onclick="cnQrOpen()">Try again</button>';
  }finally{q.busy=false;}
}
function cnQrClose(){if(CN.qr)clearInterval(CN.qr.timer);CN.qr=null;closeOv('cn-qr');}
// js/contacts.js, after each load: someone just scanned the code on screen, so show their request straight away
// New = not in the list when the code was opened (no clocks: a phone's clock can be wrong).
function _cnScans(){return CT.rows.filter(x=>x.state==='incoming'&&x.via==='qr');}
function _cnScanKey(r){return r.friendship_id+' '+r.since;}
function cnScanned(){
  if(!CN.qr)return;
  if(!CN.qr.seen){CN.qr.seen=_cnScans().map(_cnScanKey);return;}
  const r=_cnScans().find(x=>!CN.qr.seen.includes(_cnScanKey(x)));
  if(r){cnQrClose();ctCard(r.other_id);}
}

// ---------- 5. opening an invitation ----------
// js/main.js, first thing on the page: ?connect=<code>
function cnLand(t){
  if(!t||!/^[0-9a-f]{32}$/i.test(t))return;
  _cnKeep(t.toLowerCase());
  history.replaceState({},'',location.pathname);
}
// ---------- "Open in the Yoodle app" (step 8) ----------
var CN_APP='ca.yoodle.app://connect?c=',CN_APP_DONE='yoodle_connect_app_links',CN_STORE='https://apps.apple.com/app/id6838532207';
// In the app: js/auth.js passes every link the app is opened with. True when it was an invitation (or a damaged one).
// launch: from getLaunchUrl(), which repeats the same link after every page reload, so each is used once per app start.
// A cold start reports the link both ways: the second within 5 seconds is the same tap.
var _cnAppLast={t:null,at:0};
function cnAppLink(url,launch){
  if(!/^ca\.yoodle\.app:\/\/connect\b/i.test(url||''))return false;
  const m=/[?&]c=([0-9a-f]{32})(?:[&#]|$)/i.exec(url);if(!m)return true;
  const t=m[1].toLowerCase();
  let done=[];try{done=JSON.parse(sessionStorage.getItem(CN_APP_DONE)||'[]')||[];}catch(e){}
  if(launch&&done.includes(t.slice(0,8)))return true;
  if(_cnAppLast.t===t&&Date.now()-_cnAppLast.at<5000)return true;
  _cnAppLast={t,at:Date.now()};
  try{done=done.filter(x=>x!==t.slice(0,8)).slice(-9);done.push(t.slice(0,8));sessionStorage.setItem(CN_APP_DONE,JSON.stringify(done));}catch(e){}
  _cnKeep(t);CN.guest=null;
  // Still starting: js/main.js (signed out) or js/session.js (signed in) shows it. Already running: show it now.
  sb.auth.getSession().then(({data})=>{if(me)cnResume(true);else if(!data?.session)cnGuest(true);},()=>{});
  return true;
}
// On the website: only iPhones for now (the Android app isn't in Google Play yet)
function _cnCanOpenApp(){return !IS_NATIVE&&isIos();}
function cnOpenApp(){
  const t=document.getElementById('cn-invite')?.dataset.t;if(!t)return;
  const hint=w=>{const h=document.getElementById('cn-noapp');if(h){h.hidden=false;h.querySelector('span').textContent=w;}};
  let left=false;
  const vis=()=>{
    if(document.visibilityState==='hidden')left=true;
    else if(left){document.removeEventListener('visibilitychange',vis);hint('Didn\'t see the invitation in the app?');} // e.g. an older app version
  };
  document.addEventListener('visibilitychange',vis);
  setTimeout(()=>{if(!left)hint('App didn\'t open?');},2500); // no app on this phone, or this browser doesn't open apps
  location.href=CN_APP+t;
}
function _cnKeep(t){CN.inv=t;try{localStorage.setItem(CN_KEY,JSON.stringify({t,ts:Date.now()}));}catch(e){}}
function _cnStored(){
  if(CN.inv)return CN.inv;
  try{const d=JSON.parse(localStorage.getItem(CN_KEY)||'null');if(d&&d.t&&Date.now()-(d.ts||0)<7*864e5)return d.t;}catch(e){}
  return null;
}
function _cnForget(){CN.inv=null;try{localStorage.removeItem(CN_KEY);}catch(e){}}
// Look the code up. tap: the person just opened it in the app, so try again once and then say so, instead of staying silent.
async function _cnLook(t,tap){
  let r=await sb.rpc('connect_link_open',{p_token:t});
  if(r.error&&tap){await new Promise(ok=>setTimeout(ok,1500));r=await sb.rpc('connect_link_open',{p_token:t});if(r.error)toast('Check your connection and open the invitation again');}
  return r;
}
// js/main.js, signed out: the invitation page. Only right after opening a link, not on later visits.
async function cnGuest(tap){
  const t=CN.inv;if(!t||!sb)return;
  const{data,error}=await _cnLook(t,tap);
  if(me||error||CN.inv!==t||CN.guest===t)return; // offline: the landing page stays; the link can be opened again
  document.getElementById('cn-invite')?.remove();
  const el=document.createElement('div');el.id='cn-invite';
  const logo='<div class="cn-logo" aria-label="yoodle">'+[['y','#9078C0'],['o','#5E9E2E'],['o','#7577D6'],['d','#1F8E9E'],['l','#D9600A'],['e','#A07E14']].map(([c,k])=>`<span style="color:${k}">${c}</span>`).join('')+'</div>';
  if(data?.result!=='ok'){
    _cnForget();
    el.innerHTML=`<div class="cn-page">${logo}<div class="cn-mid"><h1>This invitation has expired</h1><p class="ct-p">It was already used or its time ran out. Ask for a new one.</p></div><button type="button" class="btn-primary" onclick="cnGuestClose()">See what Yoodle is</button></div>`;
  }else{
    const n=esc(data.name),qr=data.kind==='qr';
    const li=(d,t)=>`<div><span class="cn-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg></span>${t}</div>`;
    el.innerHTML=`<div class="cn-page">${logo}<div class="cn-mid">${avatarCircle(data.name,null,'76px','31px').replace('style="','style="margin:0 auto;')}<h1>${qr?`Connect with ${n} on Yoodle`:`${n} invited you to connect on Yoodle`}</h1><p class="ct-p">Yoodle is where neighbours help each other with everyday jobs.</p></div>`
      +`<div class="cn-box">${li('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',`Message ${n} and plan things together`)}${li('<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>','Find help, or offer it, near you')}${li('<path d="M12 3v18M16.500 7.500C15.500 6.300 13.900 6 12 6c-2.500 0-4 1.200-4 3s1.500 2.500 4 3 4.500 1.200 4.500 3.200S14.500 18 12 18c-2.200 0-3.900-.5-5-2"/>','Free to join, and helpers keep 100%')}</div>`
      +`<div style="margin-top:auto"><button type="button" class="btn-primary" onclick="cnGuestGo(true)">Join and connect with ${n}</button><button type="button" class="cn-line" onclick="cnGuestGo(false)">I already use Yoodle</button>${_cnCanOpenApp()?`<button type="button" class="cn-line cn-btn" onclick="cnOpenApp()"><img src="icon-192.png" alt="" width="24" height="24" style="border-radius:6px">Open in the Yoodle app</button><div class="ct-foot" id="cn-noapp" style="margin-top:8px" hidden><span></span> <a href="${CN_STORE}" target="_blank" rel="noopener" style="color:var(--lime);font-weight:800">Get or update Yoodle in the App Store</a>, then open this link again. Or join here.</div>`:''}<div class="ct-foot" style="margin-top:10px">${qr?`${n} confirms too before you're connected.`:'This link works once and expires after 7 days.'} Your phone and email aren't shared with ${n}.</div></div></div>`;
    el.dataset.n=data.name;el.dataset.t=t;
  }
  document.body.appendChild(el);
  CN.guest=t; // shown: a second look that was already on its way doesn't bring it back
}
function cnGuestClose(){document.getElementById('cn-invite')?.remove();}
function cnGuestGo(join){
  const d=document.getElementById('cn-invite')?.dataset,n=d?.n||'your neighbour';
  if(d?.t)_cnKeep(d.t);
  cnGuestClose();openAuthSheet();
  document.getElementById('ga-sheet-h').textContent=join?'Join Yoodle':'Welcome back';
  document.getElementById('ga-sheet-p').textContent=`Sign in to connect with ${n}. No passwords needed.`;
}
// js/session.js, signed in: confirm the invitation
async function cnResume(tap){
  cnGuestClose();
  const t=_cnStored();if(!t||!sb||!me)return;
  const asking=()=>document.getElementById('cn-yes')?.dataset.t===t&&document.getElementById('ct-sheet').classList.contains('open');
  if(asking())return;
  const{data,error}=await _cnLook(t,tap);
  if(error||!me||_cnStored()!==t||asking())return; // an error: kept for the next start
  if(data?.result!=='ok'){_cnForget();return toast(data?.result==='own'?'That\'s your own invitation. Send it to someone else.':'This invitation has expired or was already used');}
  const n=esc(data.name);
  cnSheet(`Connect with ${data.name}`,`<div class="ct-top">${avatarCircle(data.name,null,'52px','21px')}<div style="min-width:0"><b>Connect with ${n}?</b><span class="ct-sub">${data.kind==='qr'?'You scanned their QR code':`${n} invited you`}</span></div></div>`
    +`<p class="ct-p">Stay in touch on Yoodle for next time. Your phone, email and address are never shared.</p>`+ctOptions(data.name)
    +`<button type="button" class="btn-primary" id="cn-yes" data-t="${t}">Connect</button><button type="button" class="ct-quiet" id="cn-later">Not now</button>${data.kind==='qr'?`<div class="ct-foot">${n} confirms too before you're connected.</div>`:''}`);
  document.getElementById('cn-later').onclick=()=>{_cnForget();closeOv('ct-sheet');};
  document.getElementById('cn-yes').onclick=()=>cnAccept(t,data.name);
}
// Tapped outside the confirm sheet (js/contacts.js): same as Not now. The link itself still works if opened again.
function cnDismiss(){if(document.getElementById('cn-yes'))_cnForget();}
async function cnAccept(t,name){
  const b=document.getElementById('cn-yes');if(!b||b.disabled)return;
  b.disabled=true;
  const{data,error}=await sb.rpc('connect_link_accept',{p_token:t,p_consent:CT.pick});
  if(error&&error.hint==='yoodle_new_chats_off'){_cnForget();closeOv('ct-sheet');return toast('Connecting isn\'t open to everyone yet. Keep your link and try again soon.');}
  if(error){b.disabled=false;return toast('❌ '+error.message);}
  _cnForget();closeOv('ct-sheet');
  const res=data?.result;
  toast((res==='connected'?`You and ${name} are now contacts`:res==='sent'?`Almost there. ${name} confirms next`:res==='already_contacts'?`${name} is already a contact`:'This invitation has expired or was already used')+(data?.referral?'. 10 points for each of you!':''));
  if(data?.referral&&window.loadPoints)loadPoints();
  await ctLoad();
  if((res==='connected'||res==='already_contacts')&&_cnOn())ctOpen();
  if(res==='connected')_cnAskPush('Get notified when they write');
}
// Signed out (js/contacts.js ctReset)
function cnReset(){ctChatReset();CN.link=null;CN.busy=false;cnQrClose();}
