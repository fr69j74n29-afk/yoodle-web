// Chats kept on this device (Roman, 31 Dec 2026), so they open at once: the text of every chat between members, and the photos of
// private chats, groups and teams.
//
// How it fits in:
//  * The server is always right. js/chat.js and js/new-chats.js draw the kept messages while they ask the server for the newest 20, then draws the
//    server's answer. Kept messages older than those 20 stay only if the server still lists them for me (ksOlder), so what was deleted,
//    or comes from someone blocked or suspended, goes.
//  * Kept per chat: the newest 200 messages with what's needed to draw them (names, photo sizes, quotes, 👍 👎). Photos: the newest 200,
//    for 28 days, as the server deletes them after 3 to 4 weeks. Plans and shared jobs aren't kept: they show as a line until the answer.
//  * Photos in job chats aren't kept: there they stay hidden until the member chooses to see them. Yoodi and Contact support: nothing.
//  * Gone from the device: everything at sign-out, when the account is deleted, or when another account signs in; a chat when it's deleted
//    or left, its person is blocked, or the contact is removed; a photo when it's deleted or reported.
//  * In IndexedDB. The phone may clear it (little space; Safari after a week without a visit): then it's loaded as before. Nothing here
//    ever fails for the caller: without storage, everything works as without this file.
//  * The chat list is kept here too, under 'inbox': js/inbox.js.
// Classic script, same global scope as the other js/ files. Prefix ks.

var KS={db:null,gen:0,timer:null}; // gen: goes up at sign-out, so nothing that was on its way is written after it
var KS_MSGS=200,KS_PHOTOS=200,KS_DAYS=28,KS_IDLE=90; // days: a photo is kept, and a chat that isn't opened

function _ksMe(){return me?(myProfileId||me.id):null;}
function _ksOpen(){
  if(!KS.db)KS.db=new Promise((ok,no)=>{
    const r=indexedDB.open('yoodle-chats',1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('chats',{keyPath:'id'});r.result.createObjectStore('photos',{keyPath:'path'});};
    r.onsuccess=()=>{r.result.onclose=r.result.onversionchange=()=>{try{r.result.close();}catch(e){}KS.db=null;};ok(r.result);};
    r.onerror=r.onblocked=()=>no(r.error||new Error('blocked'));
  }).catch(e=>{KS.db=null;throw e;});
  return KS.db;
}
// One transaction. run(store) may give a request back: its result is the answer. null if anything goes wrong, or takes longer than ms:
// a chat never waits for the device's storage.
function _ksDo(name,mode,run,ms){
  let t;
  return Promise.race([_ksTry(name,mode,run,true),new Promise(r=>{t=setTimeout(()=>r(null),ms||1000);})]).finally(()=>clearTimeout(t));
}
async function _ksTry(name,mode,run,again){
  try{
    const db=await _ksOpen();
    try{db.transaction(name,'readonly');}catch(e){KS.db=null;return again?_ksTry(name,mode,run,false):null;} // the phone closed it in the background: open it again
    return await new Promise((ok,no)=>{const t=db.transaction(name,mode);let q=null;t.oncomplete=()=>ok(q?q.result:null);t.onerror=t.onabort=()=>no(t.error);q=run(t.objectStore(name))||null;});
  }catch(e){return null;}
}

// ---------- chats ----------
// A chat is named 'job:<conversation id>' or 'chat:<chat id>', as in js/chat-send.js. For the chat on screen only: null for others.
function ksKey(){return window.indexedDB?_csKey():null;}
async function ksGet(id){
  const who=_ksMe();if(!who||_ksWipeDue())return null;
  const s=await _ksDo('chats','readonly',o=>o.get(id));
  return s&&s.owner===who&&who===_ksMe()&&s.msgs.length?s:null;
}
// What's on screen now: at once, and again when the 👍 👎 have had time to arrive
function ksSave(id,msgs){
  clearTimeout(KS.timer);
  if(!msgs.length)return ksDrop(id);
  const box=CE,go=()=>{if(CE===box&&ksKey()===id)_ksPut(id,msgs);}; // box: not after the chat was left, also when it's open again
  go();KS.timer=setTimeout(go,1500);
}
function _ksPut(id,all){
  const who=_ksMe(),priv=id.startsWith('chat:')?id.slice(5):null;if(!who||(priv&&!NC.chat)||CE.short)return; // short: the older kept ones couldn't be checked, so don't write over them
  try{localStorage.setItem('yoodle_ks','1');}catch(e){} // there's something to wipe
  const msgs=all.filter(_ceOk).slice(-KS_MSGS),ids=new Set(msgs.map(m=>m.id)),pick=(from,keys)=>{const o={};keys.forEach(k=>{if(from[k]!==undefined&&from[k]!==null)o[k]=from[k];});return o;};
  const quotes=msgs.map(m=>m.reply_to).filter(q=>q&&!ids.has(q)&&MM.msgs[q]).map(q=>MM.msgs[q]).filter(_ceOk);
  const photos=priv?pick(CP.rows,msgs.map(m=>m.id)):{},g=!!priv&&NC.chat.kind==='group';
  _ksDo('chats','readwrite',o=>{o.put(JSON.parse(JSON.stringify({id,owner:who,at:Date.now(),other:g?null:(priv?NC.chat.other_id:activeChatDoerId)||null,more:CE.more||all.length>msgs.length,msgs,quotes,photos,
    names:g?pick(GR.names,[...msgs,...quotes].map(m=>m.sender_id)):{},rx:pick(rxBy,msgs.map(m=>m.id)),
    from:g&&CP.from[priv]?[...CP.from[priv]]:null,hid:CP.hid?Object.values(photos).filter(p=>CP.hid.has(p.id)).map(p=>p.id):[]})));});
}
// The kept messages on screen, while the server is being asked
function ksDraw(el,s){
  const pid=_ksMe(),priv=s.id.startsWith('chat:')?s.id.slice(5):null,g=!!priv&&NC.chat.kind==='group',id=priv||'-';
  if(g)GR.names={...s.names,...GR.names};
  s={...s,msgs:s.msgs.filter(_ceOk),quotes:s.quotes.filter(_ceOk)};
  MM.kept=MM.kept||[];[...s.msgs,...s.quotes].forEach(m=>{if(!MM.msgs[m.id]){MM.msgs[m.id]=m;MM.kept.push(m.id);}}); // mmLoad() forgets them: the server is asked. Added to: this can be drawn twice before it answers
  Object.keys(s.rx).forEach(k=>{if(!rxBy[k])rxBy[k]=s.rx[k];});
  Object.keys(s.photos).forEach(k=>{if(!CP.rows[k])CP.rows[k]=s.photos[k];});
  const from=CP.from[id],hid=CP.hid; // for this drawing only: the server is asked again
  if(g&&!from&&s.from)CP.from[id]=new Set(s.from);
  if(!hid)CP.hid=new Set(s.hid);
  let h;try{h=s.msgs.map((m,i)=>!priv?chatMsgHtml(m):g?ncMsgHtml(m,m.sender_id===pid,grFrom(m,s.msgs[i-1],m.sender_id===pid)):ncMsgHtml(m,m.sender_id===pid)).join('');}
  finally{CP.hid=hid;if(from)CP.from[id]=from;else delete CP.from[id];}
  el.innerHTML=safetyTipHtml()+'<i class="ks-kept" hidden></i>'+h+csHtml(s.id); // the mark goes when the server's answer is drawn
  el.scrollTop=el.scrollHeight;
  cpAfter(s.msgs);rxShow(el);
}
// No answer from the server while the kept messages are on screen
function ksOffline(el){
  if(el.querySelector('.ks-off'))return;
  const at=_csAtEnd(el);
  el.insertAdjacentHTML('beforeend','<div class="ks-off" role="status" style="margin:10px 0;text-align:center;font-size:13.5px;font-weight:700;color:var(--text2)">No connection. These are the messages saved on this device.<br><button type="button" class="st-link" style="padding:12px;font-size:15px" onclick="loadChatMessages()">Try again</button></div>');
  if(at)el.scrollTop=el.scrollHeight;
}
// Kept messages from before the ones the server just gave, as far as it still lists them, with what came in between. Oldest first; [] if none, null if it didn't answer.
async function ksOlder(s,from){
  const old=s.msgs.filter(m=>m.created_at<=from);if(!old.length)return[]; // same format, so the text order is the time order
  const[t,col,cid]=_ceTable(s.id),base=()=>sb.from(t);
  const{data,error}=await base().select('id').eq(col,cid).gte('created_at',old[0].created_at).lte('created_at',from).order('created_at',{ascending:false}).limit(400);
  if(error||!data)return null;
  if(data.length>=400)return[];
  const have=new Map(old.map(m=>[m.id,m])),miss=data.map(m=>m.id).filter(x=>!have.has(x));
  if(miss.length>100)return[]; // away for long: start with the newest 20 again
  if(miss.length){
    const r=await base().select(CE.cols).in('id',miss);
    if(r.error)return null;
    r.data.forEach(m=>have.set(m.id,m));
  }
  return data.map(m=>have.get(m.id)).filter(Boolean).reverse();
}

// Is there anything from before that time? Asked, as the copy may be from when someone was blocked or suspended. No answer: yes, so the button stays.
async function _ksBefore(id,at){
  const[t,col,cid]=_ceTable(id);
  try{const{data,error}=await sb.from(t).select('id').eq(col,cid).lt('created_at',at).limit(1);return!!error||!data||data.length>0;}catch(e){return true;}
}

// ---------- photos ----------
async function ksPhoto(path){
  const who=_ksMe(),p=await _ksDo('photos','readonly',o=>o.get(path));
  return p&&p.owner===who&&Date.now()-p.at<KS_DAYS*864e5?new Blob([p.data],{type:'image/jpeg'}):null;
}
async function ksPhotoPut(path,chat,blob,sent){
  const who=_ksMe(),gen=KS.gen;if(!who||!chat)return;
  let data;try{data=await blob.arrayBuffer();}catch(e){return;}
  if(gen===KS.gen)await _ksDo('photos','readwrite',o=>{if(gen===KS.gen)o.put({path,chat,owner:who,at:sent?new Date(sent).getTime():Date.now(),data});});
}
function ksPhotoDrop(path){_ksDo('photos','readwrite',o=>{o.delete(path);});}

// ---------- away with it ----------
function _ksEach(name,f){return _ksDo(name,'readwrite',o=>{o.openCursor().onsuccess=e=>{const c=e.target.result;if(!c)return;const v=f(c.value);if(v===null)c.delete();else if(v!==c.value)c.update(v);c.continue();};},10000);}
function ksDrop(id){ // a chat deleted or left
  clearTimeout(KS.timer);if(window.ibForget)ibForget();_ksGone(id);
}
function _ksGone(id){
  _ksDo('chats','readwrite',o=>{o.delete(id);});if(id.startsWith('chat:'))_ksEach('photos',p=>'chat:'+p.chat===id?null:p);
}
async function ksContact(person){ // a contact removed (js/contacts.js): our private chat. Job chats with them stay
  clearTimeout(KS.timer);const gone=[];if(window.ibForget)ibForget();
  await _ksEach('chats',c=>{if(c.other!==person||!c.id.startsWith('chat:'))return c;gone.push(c.id);return null;});
  gone.forEach(_ksGone);
}
function ksBlocked(person){ // their chat with me, and their messages in groups
  if(window.ibForget)ibForget();
  const mine=p=>p.path.startsWith(person+'/');
  _ksEach('chats',c=>c.other===person?null:c.msgs.some(m=>m.sender_id===person)?{...c,msgs:c.msgs.filter(m=>m.sender_id!==person),quotes:c.quotes.filter(m=>m.sender_id!==person)}:c);
  _ksEach('photos',p=>mine(p)?null:p);
}
// The messages the server gave, with the kept ones from before them. js/chat.js and js/new-chats.js. Looked up once each time a chat
// opens; a second load meanwhile waits for the same answer.
async function ksJoin(kept,data){
  const box=CE;if(!kept)return data;
  box.short=false;
  if(!box.join)box.join=(async()=>{
    const s=box.more?await kept:null,old=s?await ksOlder(s,box.from).catch(()=>null):[];
    if(!old){box.join=null;box.short=true;return[];} // asked again at the next load
    if(old.length){const more=s.more||await _ksBefore(s.id,old[0].created_at);if(CE===box)ceAdd(old,more);}
    return old;
  })();
  const old=await box.join,got=new Set(data.map(m=>m.id));
  return[...old.filter(m=>!got.has(m.id)&&_ceOk(m)),...data];
}
function ksStop(){KS.gen++;clearTimeout(KS.timer);} // js/session.js: signed out, or no session yet at the start
// js/main.js (SIGNED_OUT), js/settings.js. The app may reload right away: the mark makes sure it's finished at the next start.
async function ksWipe(){
  ksStop();if(!window.indexedDB)return;
  try{localStorage.setItem('yoodle_ks_wipe','1');}catch(e){}
  const ok=await Promise.all(['chats','photos'].map(n=>_ksDo(n,'readwrite',o=>{o.clear();return o.count();},10000)));
  if(ok.every(n=>n===0))try{localStorage.removeItem('yoodle_ks_wipe');localStorage.removeItem('yoodle_ks');}catch(e){}
}
// js/main.js: there's no session. Signed out (here, or on another yoodle.ca page such as admin.html): wipe. A start without signal looks
// the same, but then the session is still stored on the device: keep.
async function ksNoSession(event){
  if(event==='SIGNED_OUT'||_ksWipeDue())return ksWipe();
  try{
    if(localStorage.getItem('yoodle_ks')!=='1')return;
    const a=sb.auth;if(a.storage&&a.storageKey&&!await a.storage.getItem(a.storageKey)&&!me)await ksWipe();
  }catch(e){}
}
function _ksWipeDue(){try{return localStorage.getItem('yoodle_ks_wipe')==='1';}catch(e){return false;}}
// Once per sign-in (js/new-chats.js ncInit): another account's things, old photos, and photos over the limit
async function ksTidy(){
  const who=_ksMe();if(!who||!window.indexedDB)return;
  if(_ksWipeDue())await ksWipe();
  await _ksEach('chats',c=>c.owner===who&&Date.now()-c.at<KS_IDLE*864e5?c:null);
  // Chats that ended elsewhere (left on another phone, removed from a group, a job closed from Activity): only after a clear answer
  const ids=(await _ksDo('chats','readonly',o=>o.getAllKeys(),10000))||[],chats=ids.filter(x=>x.startsWith('chat:')),jobs=ids.filter(x=>x.startsWith('job:')).map(x=>x.slice(4));
  try{
    for(let i=0;i<chats.length;i+=100){const part=chats.slice(i,i+100),{data,error}=await sb.from('chats').select('id').in('id',part.map(x=>x.slice(5)));if(error||!data||who!==_ksMe())break;const on=new Set(data.map(x=>'chat:'+x.id));part.filter(x=>!on.has(x)).forEach(_ksGone);} // the database lists only chats I'm in
    for(let i=0;i<jobs.length;i+=100){const part=jobs.slice(i,i+100),{data,error}=await sb.from('conversations').select('id').in('id',part).eq('status','active');if(error||!data||who!==_ksMe())break;const on=new Set(data.map(x=>x.id));part.filter(x=>!on.has(x)).forEach(x=>_ksGone('job:'+x));}
  }catch(e){}
  const seen=[];
  await _ksEach('photos',p=>{if(p.owner!==who||Date.now()-p.at>KS_DAYS*864e5)return null;seen.push([p.at,p.path]);return p;});
  if(seen.length>KS_PHOTOS){const out=seen.sort((a,b)=>b[0]-a[0]).slice(KS_PHOTOS).map(x=>x[1]);_ksDo('photos','readwrite',o=>{out.forEach(x=>o.delete(x));});}
}
