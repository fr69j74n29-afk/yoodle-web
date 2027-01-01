// Messages show at once (28 Dec 2026): mine before the server has them, received ones without waiting for the chat to reload.
//
// How it fits in:
//  * Job chats (js/chat.js) and private chats, groups and teams (js/new-chats.js). Yoodi, Contact support and photos send their own way.
//  * csSend() puts the message in the chat as "Sending…" and in a queue: one queue per chat, so messages arrive in the order they were
//    written. If one can't be sent it stays in the chat with the reason: Try again, or Edit when Yoodle refused it (e.g. an outside link).
//  * Never twice. Job chats: the message's id is made here, so the database refuses a second copy. New chats: chat_send() makes the id, so
//    before trying again we look whether the first try arrived after all.
//  * Every load of the chat calls csMerge() with what the server has: a message of mine that's in there isn't drawn a second time.
//  * Kept in memory only, and forgotten at sign-out.
// Classic script, same global scope as the other js/ files. Prefix cs. A chat is named 'job:<conversation id>' or 'chat:<chat id>'.

const CS_WAIT=20000; // a request without an answer for this long counts as failed, so it can't hold up the messages after it
var CS={rows:[],seen:{},live:{},last:{},work:{}};

(function(){
  const s=document.createElement('style');
  s.textContent=`
.cs-row{display:flex;flex-direction:column;align-items:flex-end;margin-bottom:10px}
.cs-b{max-width:75%;padding:10px 14px;border-radius:18px 18px 4px 18px;background:var(--btn-a);color:#fff;font-size:14px;font-weight:600;line-height:1.4}
.cs-b>.cs-tx{white-space:pre-wrap;overflow-wrap:anywhere}
.cs-at{font-size:11.5px;opacity:.6;margin-top:4px;text-align:right}
.cs-row.cs-wait .cs-b{opacity:.7}
.cs-row.cs-bad .cs-b{background:var(--surface2);color:var(--text)}
.cs-why{max-width:85%;margin-top:4px;font-size:13px;font-weight:700;color:#DC5046;text-align:right;overflow-wrap:anywhere}
.cs-why button{border:none;background:none;padding:8px 0 8px 14px;color:var(--text);font:800 13px 'Nunito',sans-serif;text-decoration:underline;cursor:pointer}`;
  document.head.appendChild(s);
})();

// Signed out (js/session.js closeAllMemberOverlays)
function csReset(){CS={rows:[],seen:{},live:{},last:{},work:{}};}
// The chat on screen, or null (none, or one that sends its own way)
function _csKey(){
  if((window.YOODI&&YOODI.active)||(window.SUPPORT&&SUPPORT.active)||!document.getElementById('chat-modal')?.classList.contains('open'))return null;
  const c=window.ncChatId?ncChatId():null;
  return c?'chat:'+c:activeChatConvId?'job:'+activeChatConvId:null;
}
function _csId(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;
  return[...b].map((x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('');
}

// ---------- sending ----------
// go(row): the request itself; it gives {data,error} back. reply: the message it answers, {id,who,text} (js/message-menu.js)
function csSend(key,body,go,reply){
  CS.rows.push({id:_csId(),key,body,go,reply:reply||null,name:activeChatOtherName,state:'wait',tried:false,sid:null,why:'',fix:false});
  _csDraw(true);
  return _csRun(key);
}
async function _csRun(key){
  const box=CS;if(box.work[key])return;
  box.work[key]=true;
  let sent=false,r;
  while(box===CS&&(r=box.rows.find(x=>x.key===key&&x.state==='wait'))){
    if(await _csOne(r,box))sent=true;
    if(box!==CS)return; // signed out meanwhile
    _csDraw();
  }
  delete box.work[key];
  if(!sent||box!==CS)return;
  tabDirty('messages');
  if(_csKey()===key)loadChatMessages(true); // the server's own copy, with what belongs to it (reactions, photo button, connect card)
  else if(document.getElementById('app-messages')?.classList.contains('active')&&!_csKey())loadMessages(); // left already: the list behind shows it
  refreshUnreadCount(); // the chat may be new in the list
  if(key.startsWith('job:')&&window.pushAskFirstReply)pushAskFirstReply(key.slice(4));else maybeAskPushAfterSend(); // js/push-ask.js
}
// The answer to a request, or an error after CS_WAIT. The request itself is stopped too, so it can't arrive after a second try.
async function _csAnswer(q){
  const stop=window.AbortController?new AbortController():null;let t;
  if(stop&&q&&q.abortSignal)q=q.abortSignal(stop.signal);
  try{return await Promise.race([q,new Promise(r=>{t=setTimeout(()=>{r({data:null,error:{code:'',message:'timeout'}});if(stop)stop.abort();},CS_WAIT);})]);}
  finally{clearTimeout(t);}
}
// True once the server has it
async function _csOne(r,box){
  let e=null,d=null;
  r.state='sending';
  try{
    if(r.tried&&r.key.startsWith('chat:')){ // was the first try saved after all, and only its answer lost?
      const{data,error}=await _csAnswer(sb.from('chat_messages').select('id,kind,body,sender_id,created_at').eq('chat_id',r.key.slice(5)).order('created_at',{ascending:false}).limit(window.CE_N||20)); // never more than a chat opens with (js/chat-earlier.js): an older one with the same words would look new
      if(box!==CS)return false;
      if(error)e=error;else _csClaim(r.key,data||[]);
    }
    if(!e&&box.rows.includes(r)){if(!r.tried){r.tried=true;r.at=Date.now();}({data:d,error:e}=await _csAnswer(r.go(r)));}
  }catch(x){e=x||{};}
  if(box!==CS)return false;
  if(!box.rows.includes(r))return true; // a load of the chat found it on the server meanwhile
  if(e&&!(e.code==='23505'&&r.key.startsWith('job:'))){ // 23505: this id is already there, so an earlier try did arrive
    r.state='bad';
    r.fix=/^(P0001|42501|23)/.test(e.code||''); // refused, trying again won't help. Everything else: the connection
    r.why=r.fix?e.message:'Check your connection.';
    if(_csKey()!==r.key)toast(`❌ Your message to ${r.name} wasn't sent. Open the chat to see it`);
    return false;
  }
  r.state='sent';r.sid=r.key.startsWith('job:')?r.id:d;
  return true;
}
function csRetry(id){const r=CS.rows.find(x=>x.id===id);if(!r||r.state!=='bad')return;CS.rows=CS.rows.filter(x=>x!==r);CS.rows.push(r);r.state='wait';_csDraw(true);_csRun(r.key);}
function csDrop(id){CS.rows=CS.rows.filter(x=>x.id!==id||x.state!=='bad');_csDraw();}
function csEdit(id){
  const r=CS.rows.find(x=>x.id===id),inp=document.getElementById('chat-input');if(!r||r.key!==_csKey())return;
  if(inp.value.trim())return toast('Send or clear the text in the box first');
  csDrop(id);inp.value=r.body;inp.focus();
  if(r.reply&&window.mmReplySet)mmReplySet(r.reply);else if(window.mmReplyClear)mmReplyClear(); // not as an answer to something else
}

// ---------- on screen ----------
function csHtml(key){
  return CS.rows.filter(r=>r.key===key).map(r=>{
    const bad=r.state==='bad',b=(f,t)=>`<button type="button" onclick="${f}('${r.id}')">${t}</button>`;
    return `<div class="cs-row${bad?' cs-bad':r.state==='sent'?'':' cs-wait'}"><div class="cs-b">${r.reply&&window.mmQuoteHtml?mmQuoteHtml(r.reply,!bad):''}<div class="cs-tx">${linkifyYoodle(esc(r.body))}</div>${bad?'':`<div class="cs-at">${r.state==='sent'?'just now':'Sending…'}</div>`}</div>${bad?`<div class="cs-why" role="alert">Not sent. ${esc(r.why)}<br>${r.fix?b('csEdit','Edit'):b('csRetry','Try again')}${b('csDrop','Delete')}</div>`:''}</div>`;
  }).join('');
}
function _csDraw(end){
  const key=_csKey(),el=document.getElementById('chat-messages');if(!key)return;
  const at=end||_csAtEnd(el);
  el.querySelectorAll('.cs-row').forEach(x=>x.remove());
  const h=csHtml(key);if(h){el.querySelector('.empty')?.remove();el.insertAdjacentHTML('beforeend',h);}
  if(at)el.scrollTop=el.scrollHeight;
}
// Reading older messages: don't jump. "At the end" is remembered (el._end), because the end also moves away by itself: the phone's
// keyboard makes the list shorter, and cards are added to it. Only scrolling up means they left it.
function _csAtEnd(el){return _csNear(el)||(el._end===true&&!!_csKey());}
function _csNear(el){return el.scrollHeight-el.scrollTop-el.clientHeight<120;}
function _csWatch(el){
  let top=el.scrollTop;el._end=true;
  el.addEventListener('scroll',()=>{if(_csNear(el))el._end=true;else if(el.scrollTop<top-1)el._end=false;top=el.scrollTop;},{passive:true});
  const stay=()=>{if(el._end&&_csKey()&&!el.querySelector('.loading'))el.scrollTop=el.scrollHeight;}; // Yoodi and Contact support scroll their own way
  if(window.ResizeObserver)new ResizeObserver(stay).observe(el);
  if(window.MutationObserver)new MutationObserver(stay).observe(el,{childList:true});
}
if(document.getElementById('chat-messages'))_csWatch(document.getElementById('chat-messages'));

// ---------- together with what the server has ----------
// Mine that are in msgs are no longer waiting. By id, or (new chats, where the answer with the id isn't here yet) by text, for a message not seen before.
function _csClaim(key,msgs){
  const ids=new Set(msgs.map(m=>m.id)),known=new Set(),seen=CS.seen[key],pid=myProfileId||me?.id;
  CS.rows=CS.rows.filter(r=>{const id=r.sid||r.id;if(r.key!==key||!ids.has(id))return true;known.add(id);return false;});
  // This chat never loaded before (no seen): a copy counts if it was saved after I first tried to send it (2 s for clocks that differ)
  const mayBe=(m,r)=>seen?!seen.has(m.id):new Date(m.created_at)>=r.at-2000;
  if(key.startsWith('chat:'))[...msgs].filter(m=>!known.has(m.id)&&m.sender_id===pid&&(m.kind||'text')==='text').forEach(m=>{
    const r=CS.rows.find(x=>x.key===key&&x.tried&&!x.sid&&x.body===m.body&&mayBe(m,x));
    if(r)CS.rows=CS.rows.filter(x=>x!==r);
  });
  CS.seen[key]=new Set([...(seen||[]),...ids]);
}
// js/chat.js and js/new-chats.js, with every answer of the server: also adds a message that arrived while that answer was on its way
function csMerge(key,msgs){
  _csClaim(key,msgs);
  const ids=new Set(msgs.map(m=>m.id)),more=(CS.live[key]||[]).filter(l=>Date.now()-l.at<30000&&!ids.has(l.m.id));
  CS.live[key]=more;
  const all=more.length?[...msgs,...more.map(l=>l.m)].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at)):msgs;
  CS.last[key]=all[all.length-1]||null;
  return all;
}
// A message from someone else just arrived for the chat on screen: show it now. html(previous message). The caller loads the chat after this.
function csIn(key,m,html){
  if(_csKey()!==key||!m?.id||(m.body||'').startsWith(CP_MARK))return; // a photo needs its own data: the load brings it
  const live=CS.live[key]=CS.live[key]||[];
  if(CS.seen[key]?.has(m.id)||live.some(l=>l.m.id===m.id))return;
  live.push({m,at:Date.now()});
  const el=document.getElementById('chat-messages');if(el.querySelector('.loading'))return; // still opening: csMerge() adds it
  const at=_csAtEnd(el),w=document.createElement('div');
  w.innerHTML=html(CS.last[key]);CS.last[key]=m;
  el.querySelector('.empty')?.remove();
  const mine=el.querySelector('.cs-row');
  [...w.childNodes].forEach(n=>mine?el.insertBefore(n,mine):el.appendChild(n));
  if(at)el.scrollTop=el.scrollHeight;
}
