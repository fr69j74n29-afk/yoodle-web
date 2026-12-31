// Message reactions: 👍 / 👎 on what someone else wrote, in every chat between people (not Yoodi).
// Part of the app's main code. Classic script, same global scope as the other js/ files: see js/README.md.
//
// How it works (25 Nov 2026; menu, private chats, groups and teams: 31 Dec 2026):
//  - Press and hold a message: 👍 👎 are at the top of its menu (js/message-menu.js). Double tap = 👍.
//  - What people picked shows under the bubble. Tap your own pick to take it back. You can't react to your own messages.
//  - One reaction per person per message. Job, support and Yoodle team chats: public.message_reactions (20261125_001).
//    Private chats, groups and teams: public.chat_message_reactions (20261231_003). The database checks who may react.
//  - Others with the chat open see it at once (migration 20261231_004): the live channel says which message, then it's read again.
//    Private chats, groups and teams use their own channel (js/new-chats.js), job chats one for the chat on screen: rxListen().
// Hooks: js/chat.js and js/new-chats.js put data-mid / data-me on each message row (Yoodi bubbles have none) and call
// rxDecorate(el) after drawing. Uses globals sb, me, esc.

const RX_EMOJI={up:'👍',down:'👎'};
let rxBy={};            // message id → {person id: 'up' | 'down'}. Kept between redraws, so nothing blinks or jumps
let rxBusy=new Set();   // being saved
let rxTurn={};          // message id → goes up with every change of mine and every read: only the newest answer counts

(function rxCss(){
  const s=document.createElement('style');
  s.textContent=`
#chat-messages [data-mid]{flex-direction:column}
#chat-messages [data-mid][data-me="0"]{align-items:flex-start}
#chat-messages [data-mid][data-me="1"]{align-items:flex-end}
.rx{display:flex;gap:4px;margin:-6px 10px 0;position:relative}
.rx:empty{display:none}
.rx button,.rx span{border:1.5px solid var(--border);background:var(--surface);color:var(--text);padding:0 8px;font:800 14px/22px 'Nunito',sans-serif;border-radius:13px}
.rx button{border-color:var(--btn-a);cursor:pointer}
.rx-pop{animation:rxPop .25s ease}
@keyframes rxPop{0%{transform:scale(.6)}60%{transform:scale(1.25)}100%{transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.rx-pop{animation:none}}`;
  document.head.appendChild(s);
})();

function _rxTable(){return window.ncChatId&&ncChatId()?'chat_message_reactions':'message_reactions';}
function rxMine(id){return(me&&rxBy[id]?.[me.id])||null;}
let rxCh=null;          // the live channel of the job chat on screen: {id,ch}
function rxReset(){rxStop();rxBy={};rxBusy=new Set();rxTurn={};} // signed out (js/session.js)

// Called right after a chat is drawn: what we know already, then the saved reactions.
function rxDecorate(el){
  if(!el)return;
  rxListen();
  return rxLoad(rxShow(el),el);
}
// Only what we know already. Gives the messages' ids back.
function rxShow(el){
  if(window.mmBind)mmBind(el); // press and hold, double tap (js/message-menu.js)
  const rows=[...el.querySelectorAll('[data-mid]')];
  rows.forEach(r=>{if(!r.querySelector('.rx'))r.insertAdjacentHTML('beforeend','<div class="rx"></div>');rxPaint(r);});
  return rows.map(r=>r.dataset.mid);
}

// Job chats: a private channel for the chat on screen, for as long as it's open
function rxListen(){
  const id=window.ncChatId&&ncChatId()?null:activeChatConvId;
  if(rxCh&&rxCh.id===id)return;
  rxStop();if(!id||!sb)return;
  const c=rxCh={id,ch:sb.channel('job:'+id,{config:{private:true}})};
  c.ch.on('broadcast',{event:'reaction'},m=>{if(rxCh===c&&activeChatConvId===id)rxIn(m?.payload?.message_id);})
    .subscribe(st=>{
      if(rxCh!==c)return;
      if(st==='SUBSCRIBED')rxAgain(); // (re)joined: what happened in between
      else if(st==='CLOSED'){rxCh=null;setTimeout(()=>{if(!rxCh&&activeChatConvId===id)rxListen();},5000);} // closed by the server
    });
}
function rxStop(){const c=rxCh;rxCh=null;if(c&&sb)sb.removeChannel(c.ch);} // the chat is left: js/message-menu.js mmLeave()
// Read the reactions on screen again
function rxAgain(){
  const el=document.getElementById('chat-messages');if(!el)return;
  rxLoad([...el.querySelectorAll('[data-mid]')].map(r=>r.dataset.mid),el);
}
// Someone reacted to this message, or took it back
function rxIn(id){
  const el=document.getElementById('chat-messages');
  if(id&&el&&[...el.querySelectorAll('[data-mid]')].some(r=>r.dataset.mid===id))rxLoad([id],el);
}

async function rxLoad(ids,el){
  if(!sb||!me||!ids.length)return;
  const who=me.id,table=_rxTable(),found={},turn={};
  ids.forEach(id=>{turn[id]=rxTurn[id]=(rxTurn[id]||0)+1;});
  for(let i=0;i<ids.length;i+=100){   // keep the URL short in long chats
    const{data,error}=await sb.from(table).select('message_id,user_id,reaction').in('message_id',ids.slice(i,i+100));
    if(error){console.warn('reactions',error);return;}
    (data||[]).forEach(r=>{(found[r.message_id]=found[r.message_id]||{})[r.user_id]=r.reaction;});
  }
  if(!me||me.id!==who)return;         // signed out or switched account meanwhile
  ids.forEach(id=>{if(!rxBusy.has(id)&&rxTurn[id]===turn[id])rxBy[id]=found[id]||{};});
  const end=el&&window._csAtEnd&&_csAtEnd(el);
  document.querySelectorAll('#chat-messages [data-mid]').forEach(rxPaint);
  if(end)el.scrollTop=el.scrollHeight; // the newest message stays in view
}

function rxPaint(row){
  const id=row.dataset.mid,box=row.querySelector('.rx');if(!box)return;
  const all=Object.values(rxBy[id]||{}),mine=rxMine(id),group=!!(window.grActive&&grActive());
  box.innerHTML=['up','down'].map(v=>{
    const n=all.filter(x=>x===v).length;if(!n)return'';
    const t=RX_EMOJI[v]+(group||n>1?' '+n:''),name=v==='up'?'Thumbs up':'Thumbs down';
    return mine===v?`<button type="button" data-rxv="${v}" aria-label="${name}, ${n}. Take yours back">${t}</button>`:`<span role="img" aria-label="${name}, ${n}">${t}</span>`;
  }).join('');
}

// Save (or clear, when v is null) my reaction on one message. Shown first, put back on an error.
async function rxSet(id,v){
  if(!sb||!me||!id||rxBusy.has(id))return;
  const who=me.id,before=rxMine(id),table=_rxTable();if(before===v)return;
  const put=x=>{const m={...rxBy[id]};if(x)m[who]=x;else delete m[who];rxBy[id]=m;};
  const paint=pop=>{const row=document.querySelector(`#chat-messages [data-mid="${CSS.escape(id)}"]`);if(!row)return;rxPaint(row);if(pop)row.querySelector('.rx button')?.classList.add('rx-pop');};
  rxBusy.add(id);rxTurn[id]=(rxTurn[id]||0)+1;put(v);paint(!!v);
  let error;
  try{({error}=v
    ?await sb.from(table).upsert({message_id:id,user_id:who,reaction:v,updated_at:new Date().toISOString()},{onConflict:'message_id,user_id'})
    :await sb.from(table).delete().eq('message_id',id).eq('user_id',who));}catch(e){error=e;}
  if(!me||me.id!==who)return;
  rxBusy.delete(id);rxTurn[id]=(rxTurn[id]||0)+1; // a read from before the save is out of date
  if(error){console.warn('reaction',error);put(before);paint();toast('❌ Could not save your reaction');}
}
