// Message menu (Roman, 31 Dec 2026): press and hold a message, as in iMessage. 👍 👎, Reply, Copy, Report. And replies.
//
// How it fits in:
//  * Every row with data-mid in the chat screen has it: job chats, private chats, groups, teams, Contact support. Not Yoodi, plans or
//    shared cards. js/reactions.js rxDecorate() calls mmBind() after a chat is drawn.
//  * Press and hold (or right-click, or Enter on a focused message) opens the menu. Double tap = 👍. The phone's own text selection is
//    off on messages: Copy takes its place.
//  * Report: a photo reports exactly that photo (js/chat-photos.js), a message the person who wrote it. There's none in chats with Yoodle.
//  * Reply: a bar above the message box; the message is sent with reply_to (migration 20261231_003) and shows what it answers.
//    Not in Contact support, which sends its own way, and not with a photo.
//  * App versions without this file, and pro.yoodle.ca, show a reply as an ordinary message.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.mmX)…). Prefix mm.

var MM={msgs:{},gone:new Set(),reply:null}; // msgs: the messages of the chat on screen, by id. gone: quoted ones that can't be read
var MM_HOLD=450,MM_DOUBLE=320;
var MM_ICONS={reply:'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6v1',copy:'M9 9h11v11H9zM5 15H4V4h11v1',report:'M5 21V4h12l-2 4 2 4H5'};

(function(){
  const s=document.createElement('style');
  s.textContent=`
#chat-messages [data-mid]>div:first-child,.cs-b{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#chat-messages [data-mid]>div:first-child{touch-action:manipulation;cursor:pointer}
#chat-messages [data-mid] a,#chat-messages [data-mid] img{-webkit-user-drag:none}
.mm-q{display:block;width:100%;margin:0 0 6px;padding:6px 10px;border:none;border-radius:10px;background:var(--surface);color:var(--text);font:600 13px/18px 'Nunito',sans-serif;text-align:left;cursor:pointer}
.mm-q.me{background:rgba(255,255,255,.18);color:#fff}
.mm-q b{display:block;font-weight:800}
.mm-q span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.mm-flash>div:first-child{animation:mmFlash 1.2s ease}
@keyframes mmFlash{0%,60%{box-shadow:0 0 0 3px var(--orange)}100%{box-shadow:0 0 0 3px transparent}}
#mm-bar{display:flex;align-items:center;gap:10px;flex-shrink:0;padding:8px 8px 8px 16px;border-top:1px solid var(--border);background:var(--surface2);font:600 13.5px/19px 'Nunito',sans-serif;color:var(--text2)}
#mm-bar>div{flex:1;min-width:0}
#mm-bar b{display:block;font-weight:800;color:var(--lime)}
#mm-bar span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#mm-bar button{width:44px;height:44px;flex:none;border:none;background:none;color:var(--text2);font-size:16px;font-weight:800;cursor:pointer}
#mm{position:fixed;inset:0;z-index:1100;background:rgba(20,28,22,.45);animation:mmIn .12s ease;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#mm .mm-box{position:absolute;display:flex;flex-direction:column;align-items:flex-start;gap:8px;max-width:calc(100vw - 16px)}
#mm .mm-box.me{align-items:flex-end}
#mm .mm-copy{box-sizing:border-box;max-width:none!important;overflow:hidden;box-shadow:0 6px 20px rgba(0,0,0,.3);pointer-events:none}
#mm .mm-copy.cp-bare{background:var(--surface);border-radius:14px}
#mm .mm-rx{display:flex;gap:4px;padding:4px 8px;border-radius:28px;background:var(--surface);box-shadow:0 8px 24px rgba(0,0,0,.28)}
#mm .mm-rx button{width:48px;height:44px;padding:0;border:none;border-radius:22px;background:none;font-size:24px;cursor:pointer}
#mm .mm-rx button.on{background:color-mix(in srgb,var(--btn-a) 26%,var(--surface))}
#mm .mm-list{width:230px;border-radius:16px;overflow:hidden;background:var(--surface);box-shadow:0 8px 24px rgba(0,0,0,.28)}
#mm .mm-list button{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:0 16px;border:none;border-top:1px solid var(--border);background:none;color:var(--text);font:800 15px 'Nunito',sans-serif;text-align:left;cursor:pointer}
#mm .mm-list button:first-child{border-top:none}
#mm .mm-list button.bad{color:#DC5046}
#mm .mm-list button:active{background:var(--surface2)}
#mm .mm-list svg{width:20px;height:20px;flex:none}
body.theme-sage-dark #mm .mm-list,body.theme-sage-dark #mm .mm-rx{background:#1F2822}
body.theme-sage-dark #mm .mm-list button{border-color:#36423A}
@keyframes mmIn{from{opacity:0}}
@media (prefers-reduced-motion:reduce){#mm,.mm-flash>div:first-child{animation:none}}`;
  document.head.appendChild(s);
})();

// ---------- what we know about the messages ----------
// js/chat.js and js/new-chats.js, before drawing. Asks for a quoted message only when it isn't among those shown. Never fails.
async function mmLoad(msgs){
  (MM.kept||[]).forEach(id=>{delete MM.msgs[id];});MM.kept=null; // from the copy on this device (js/chat-store.js): the server decides
  msgs.forEach(m=>{MM.msgs[m.id]=m;});
  const miss=[...new Set(msgs.map(m=>m.reply_to).filter(id=>id&&!MM.msgs[id]&&!MM.gone.has(id)))].slice(0,100);
  if(!miss.length)return;
  const box=MM.msgs,gone=MM.gone,chat=window.ncChatId?ncChatId():null;
  try{
    const{data,error}=await sb.from(chat?'chat_messages':'messages').select('id,body,sender_id,created_at').in('id',miss);
    if(error)return;
    (data||[]).forEach(m=>{box[m.id]=m;});
    miss.forEach(id=>{if(!box[id])gone.add(id);});
  }catch(e){console.warn('replies',e);}
}
function _mmWho(m){return m.sender_id===(myProfileId||me?.id)?'You':window.grActive&&grActive()?GR.names[m.sender_id]||'Someone':activeChatOtherName;}
function _mmPhoto(m){return(window.CP&&CP.on&&CP.rows[m.id])||null;}
// The words to copy: without the photo mark, or the link of a shared job or helper. '' when there are none
function _mmText(m){
  const b=m.body||'';
  if(_mmPhoto(m)){const t=b.slice(CP_MARK.length);return t==='Photo'?'':t;}
  const sh=window.shSplit?shSplit(b):null;
  return sh?sh.text:b;
}
function _mmLine(m){return window.shPreview?shPreview(m.body||''):m.body||'';}

// ---------- the quote in a bubble ----------
function mmQuote(m,isMe){ // m: a message
  if(!m.reply_to)return'';
  let q=MM.msgs[m.reply_to];if(q&&window.CE&&!_ceOk(q))q=null; // from someone blocked
  return mmQuoteHtml(q?{id:q.id,who:_mmWho(q),text:_mmLine(q)}:{id:'',who:'',text:'Message not available'},isMe);
}
function mmQuoteHtml(q,isMe){
  return `<button type="button" class="mm-q${isMe?' me':''}" data-q="${esc(q.id)}" onclick="mmGo(this.dataset.q)">${q.who?`<b>${esc(q.who)}</b>`:''}<span>${esc(q.text)}</span></button>`;
}
function _mmRow(id){return id?document.querySelector(`#chat-messages [data-mid="${CSS.escape(id)}"]`):null;}
async function mmGo(id){ // tap on a quote: to the message it answers, also when it's among the earlier ones
  let row=_mmRow(id);const m=MM.msgs[id];
  const far=!row;
  if(far&&m&&await ceMore(m.created_at))row=_mmRow(id);
  if(!row)return;
  if(far)document.getElementById('chat-messages')._end=false; // js/chat-send.js: don't go back to the newest message
  row.scrollIntoView({block:'center',behavior:far||matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  row.classList.remove('mm-flash');void row.offsetWidth;row.classList.add('mm-flash');
  setTimeout(()=>row.classList.remove('mm-flash'),1300);
}

// ---------- replying ----------
function mmReplySet(r){ // {id,who,text}
  MM.reply={...r,key:_csKey()};
  document.getElementById('mm-bar')?.remove();
  const el=document.createElement('div');el.id='mm-bar';
  el.innerHTML=`<div><b>Reply to ${r.who==='You'?'yourself':esc(r.who)}</b><span>${esc(r.text)}</span></div><button type="button" aria-label="Cancel reply" onmousedown="event.preventDefault()" onclick="mmReplyClear()">✕</button>`;
  document.getElementById('chat-input-bar').before(el);
}
function mmReplyClear(){MM.reply=null;document.getElementById('mm-bar')?.remove();}
// Sending: what this message answers, or null. js/chat.js sendMessage(), js/new-chats.js ncSend()
function mmTake(){const r=MM.reply;mmReplyClear();return r&&r.key===_csKey()?{id:r.id,who:r.who,text:r.text}:null;}
// Another chat opens, or this one closes: where cpLeave() is called too
function mmLeave(){if(window.paLeave)paLeave();rxStop();if(window.ceReset)ceReset();mmClose();mmReplyClear();MM.msgs={};MM.gone=new Set();MM.kept=null;}

// ---------- the menu ----------
function mmOpen(row,byKey){
  if(!row.isConnected)row=_mmRow(row.dataset.mid); // the chat was drawn again during the hold
  if(!row)return false;
  const m=MM.msgs[row.dataset.mid],bubble=row.firstElementChild;if(!m||!bubble||!me)return false;
  mmClose();
  const mine=row.dataset.me==='1',id=m.id,p=_mmPhoto(m),text=_mmText(m);
  const support=!!(window.SUPPORT&&SUPPORT.active),yoodle=support||document.getElementById('chat-modal').classList.contains('team-chat');
  const items=[];
  if(!support&&document.getElementById('chat-input-bar').style.display!=='none')items.push(['reply','Reply',()=>{
    if(window.CP&&CP.draft)return toast('Send or remove the photo first');
    mmReplySet({id,who:_mmWho(m),text:_mmLine(m)});document.getElementById('chat-input').focus();
  }]);
  if(text)items.push(['copy','Copy',()=>_mmCopy(text)]);
  if(!mine&&!yoodle&&!(p&&(p.deleted_at||CP.hid?.has(p.id))))items.push(['report',p?'Report photo':'Report',()=>{
    if(p)cpReport({dataset:{cp:id}});
    else if(window.grActive&&grActive())grReportGo(m.sender_id);
    else reportFromChat();
  }]);
  if(mine&&!items.length)return false;
  const r=bubble.getBoundingClientRect(),w=document.createElement('div');w.id='mm';
  w.innerHTML=`<div class="mm-box${mine?' me':''}" role="menu" aria-label="Message">${mine?'':`<div class="mm-rx">${['up','down'].map(v=>`<button type="button" role="menuitem" data-v="${v}" class="${rxMine(id)===v?'on':''}" aria-label="${v==='up'?'Thumbs up':'Thumbs down'}">${RX_EMOJI[v]}</button>`).join('')}</div>`}${items.length?`<div class="mm-list">${items.map(([k,t],i)=>`<button type="button" role="menuitem" data-i="${i}" class="${k==='report'?'bad':''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${MM_ICONS[k]}"/></svg>${t}</button>`).join('')}</div>`:''}</div>`;
  const box=w.firstElementChild,copy=bubble.cloneNode(true);
  copy.classList.add('mm-copy');copy.inert=true;copy.setAttribute('aria-hidden','true');copy.style.width=r.width+'px';
  box.prepend(copy);
  document.body.appendChild(w);
  row.style.visibility='hidden';MM.row=row; // its copy is in the menu
  // The message stays where it is if the menu fits under it, else it moves up. On a very long one only the beginning shows.
  const vv=window.visualViewport,top=(vv?vv.offsetTop:0)+48,bottom=(vv?vv.offsetTop+vv.height:innerHeight)-28,vw=document.documentElement.clientWidth;
  const rest=box.offsetHeight-copy.offsetHeight;
  copy.style.maxHeight=Math.max(44,bottom-top-rest)+'px';
  box.style.top=Math.max(top,Math.min(r.top,bottom-box.offsetHeight))+'px';
  if(mine)box.style.right=Math.max(8,vw-r.right)+'px';else box.style.left=Math.max(8,Math.min(r.left,vw-box.offsetWidth-8))+'px';
  // Only a tap that also began in here counts: letting go after the long press must not pick or close anything
  let began=false;
  w.addEventListener('pointerdown',()=>{began=true;});
  w.addEventListener('mousedown',e=>e.preventDefault()); // the phone's keyboard stays as it is
  w.addEventListener('contextmenu',e=>e.preventDefault());
  w.addEventListener('click',e=>{
    if(!began&&e.detail!==0)return;
    const b=e.target.closest('[role=menuitem]');
    if(!b){if(!e.target.closest('.mm-list,.mm-rx'))mmClose();return;}
    mmClose();
    if(b.dataset.v)rxSet(id,rxMine(id)===b.dataset.v?null:b.dataset.v);
    else items[+b.dataset.i][2]();
  });
  document.addEventListener('keydown',_mmKey,true);
  window.addEventListener('resize',mmClose);
  MM.back=byKey?bubble:null;
  if(byKey)box.querySelector('[role=menuitem]').focus();
  return true;
}
function _mmKey(e){
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();mmClose();return;}
  const all=[...document.querySelectorAll('#mm [role=menuitem]')],i=all.indexOf(document.activeElement),d={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1,Tab:e.shiftKey?-1:1}[e.key];
  if(d&&all.length){e.preventDefault();all[i<0?0:(i+d+all.length)%all.length].focus();}
}
function mmClose(){
  document.removeEventListener('keydown',_mmKey,true);window.removeEventListener('resize',mmClose);
  document.getElementById('mm')?.remove();
  if(MM.row)MM.row.style.visibility='';
  MM.row=null;
  if(MM.back?.isConnected)MM.back.focus({preventScroll:true});
  MM.back=null;
}
async function _mmCopy(t){
  try{await navigator.clipboard.writeText(t);toast('Copied');}
  catch(e){ // older phones
    const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;top:0;opacity:0;font-size:16px';document.body.appendChild(a);a.select();
    let ok=false;try{ok=document.execCommand('copy');}catch(x){}
    a.remove();toast(ok?'Copied':'Could not copy');
  }
}

// ---------- press and hold, double tap ----------
// Bound once to the list of messages
function mmBind(el){
  el.querySelectorAll('[data-mid]>div:first-child').forEach(b=>{b.tabIndex=0;b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-description','Press and hold, or press Enter, for options');});
  if(el._mmBound)return;el._mmBound=true;
  let timer=null,held=false,x=0,y=0,lastAt=0,lastId=null;
  const rowOf=t=>t.closest('.rx')||(t.closest('button,input,textarea')&&!t.closest('.cp-ph,.mm-q'))?null:t.closest('[data-mid]>div:first-child')?.parentElement||null;
  const stop=()=>{clearTimeout(timer);timer=null;};
  el.addEventListener('pointerdown',e=>{
    held=false;stop();
    if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
    const row=rowOf(e.target);if(!row)return;
    x=e.clientX;y=e.clientY;
    timer=setTimeout(()=>{timer=null;lastAt=0;held=mmOpen(row);},MM_HOLD);
  });
  el.addEventListener('pointermove',e=>{if(timer&&Math.hypot(e.clientX-x,e.clientY-y)>10)stop();}); // scrolling, not holding
  el.addEventListener('pointercancel',stop);
  el.addEventListener('pointerup',e=>{
    stop();if(held||(e.pointerType==='mouse'&&e.button!==0))return;
    const row=rowOf(e.target);if(!row||row.dataset.me==='1'||e.target.closest('a,button'))return;
    const id=row.dataset.mid,now=Date.now();
    if(lastId===id&&now-lastAt<MM_DOUBLE){lastAt=0;rxSet(id,rxMine(id)==='up'?null:'up');} // again takes the 👍 back
    else{lastAt=now;lastId=id;}
  });
  el.addEventListener('click',e=>{
    if(held&&e.detail!==0){held=false;e.preventDefault();e.stopPropagation();return;} // letting go of a photo or link must not open it
    const b=e.target.closest('.rx button[data-rxv]');
    if(b){rxSet(b.closest('[data-mid]').dataset.mid,null);return;}
    if(e.detail===0&&!e.target.closest('a,button')){const row=rowOf(e.target);if(row)mmOpen(row,true);} // a click without a finger or mouse: screen readers
  },true);
  el.addEventListener('mousedown',e=>{if(e.button===0&&rowOf(e.target))e.preventDefault();}); // tapping a message while typing: the box keeps the keyboard
  el.addEventListener('contextmenu',e=>{
    const row=rowOf(e.target);if(!row)return;
    e.preventDefault();stop();
    if(!document.getElementById('mm')&&!held)held=mmOpen(row)&&e.button!==2;
  });
  el.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target.matches('[data-mid]>div:first-child')){e.preventDefault();mmOpen(e.target.parentElement,true);}
  });
}
