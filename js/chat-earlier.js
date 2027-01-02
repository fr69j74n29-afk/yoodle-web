// Chats open with the newest 20 messages; "Show earlier messages" on top adds 20 more (Roman, 31 Dec 2026).
//
// How it fits in:
//  * Every chat in the chat screen: job, Contact support, Yoodle team and Yoodi chats (js/chat.js, table messages), and private chats,
//    groups and teams (js/new-chats.js, table chat_messages).
//  * The first load asks for the newest 20; every reload after that for everything since the oldest of those (CE.from), so nothing
//    disappears from the top while a chat is open. Earlier ones are asked for once and kept in CE.old. Opening the chat again starts anew.
//  * One more than 20 is asked for, to know whether there are earlier ones.
//  * The Photo and Connect buttons need to know if both people have written. ceBoth() looks that up when there are earlier ones.
// Classic script, same global scope as the other js/ files. Prefix ce. A chat is named 'job:<conversation id>' or 'chat:<chat id>'.

var CE_N=20;
var CE={key:null,from:null,old:[],more:false,first:null,keep:null,busy:false,cols:'',join:null,at:new Set()}; // join: js/chat-store.js

(function(){
  const s=document.createElement('style');
  s.textContent=`.ce-more{display:block;min-height:44px;margin:0 auto 10px;padding:0 18px;border:1.5px solid var(--border);border-radius:100px;background:var(--surface);color:var(--lime);font:800 14px 'Nunito',sans-serif;cursor:pointer}
.ce-more:disabled{opacity:.6}`;
  document.head.appendChild(s);
})();

// A chat is left or another one opens: js/message-menu.js mmLeave()
function ceReset(){CE={key:null,from:null,old:[],more:false,first:null,keep:null,busy:false,cols:'',join:null,at:new Set()};}
function _ceTable(key){return key.startsWith('chat:')?['chat_messages','chat_id',key.slice(5)]:['messages','conversation_id',key.slice(4)];}

// The messages to show, oldest first: {data,error}
function _ceOk(m){return typeof hiddenUserIds==='undefined'||!hiddenUserIds.has(m.sender_id);} // earlier ones aren't asked for again: not from someone blocked meanwhile
async function ceLoad(key,cols){
  if(CE.key!==key){ceReset();CE.key=key;}
  const box=CE,from=box.from,[t,col,id]=_ceTable(key);box.cols=cols;
  let q=sb.from(t).select(cols).eq(col,id);
  if(from)q=q.gte('created_at',from);
  q=q.order('created_at',{ascending:false});
  const{data,error}=await(from?q:q.limit(CE_N+1));
  if(error)return{data:null,error};
  let rows=data||[];
  if(!from){
    const more=rows.length>CE_N;rows=rows.slice(0,CE_N);
    if(rows.length&&!box.from){box.from=rows[rows.length-1].created_at;box.more=more;}
  }
  const got=box.at=new Set(rows.map(m=>m.id));
  return{data:[...box.old.filter(m=>!got.has(m.id)&&_ceOk(m)),...rows.slice().reverse()],error:null};
}
// Earlier messages, oldest first, go before those shown. more: are there earlier ones still?
function ceAdd(rows,more){
  const have=new Set(CE.old.map(m=>m.id));
  CE.old=[...rows.filter(m=>!have.has(m.id)),...CE.old];CE.more=more;
  // Old ones, not the copy of a message on its way (js/chat-send.js). Not before the chat's first load: a list with only these would make
  // the newest 20 look new, and one of them with the same words would take the place of a message that isn't sent yet.
  if(window.CS&&CS.seen[CE.key])CS.seen[CE.key]=new Set([...CS.seen[CE.key],...rows.map(m=>m.id)]);
}
function ceBtn(){return CE.more?'<button type="button" class="ce-more" onclick="ceMore()">Show earlier messages</button>':'';}

// 20 more; or, with to, everything back to that time (a tap on a quoted message). True when they're on screen.
async function ceMore(to){
  const box=CE,key=box.key;if(!key||!box.more||box.busy)return false;
  const[t,col,id]=_ceTable(key),el=document.getElementById('chat-messages'),b=el.querySelector('.ce-more');
  box.busy=true;if(b){b.disabled=true;b.textContent='Loading…';}
  let r,older=null;const from=box.old[0]?.created_at||box.from;
  try{
    const q=()=>sb.from(t).select(box.cols).eq(col,id);
    if(to)[r,older]=await Promise.all([q().lte('created_at',from).gte('created_at',to).order('created_at',{ascending:false}),q().lt('created_at',to).order('created_at',{ascending:false}).limit(1)]);
    else r=await q().lte('created_at',from).order('created_at',{ascending:false}).limit(CE_N+11); // lte: two can have the same time. 10 to spare for those shown already
  }catch(e){r={error:e};}
  if(CE!==box)return false; // another chat meanwhile
  box.busy=false;
  if(r.error||older?.error){if(b){b.disabled=false;b.textContent='Show earlier messages';}toast('Check your connection and try again');return false;}
  const have=new Set([...box.at,...box.old.map(m=>m.id)]),all=(r.data||[]).filter(m=>!have.has(m.id)),rows=to?all:all.slice(0,CE_N);
  ceAdd(rows.slice().reverse(),to?!!older.data?.length:all.length>CE_N);
  box.keep=el.scrollHeight-el.scrollTop;el._end=false; // what they're looking at stays where it is
  await loadChatMessages(true);
  return CE===box&&box.keep===null; // still set: a newer load is on its way and uses it
}
// js/chat.js chatLoadFailed(): the button can be tapped again
function ceFailed(el){
  CE.keep=null;
  const b=el.querySelector('.ce-more');if(b&&b.disabled){b.disabled=false;b.textContent='Show earlier messages';toast('Check your connection and try again');}
}
// js/chat.js and js/new-chats.js, before drawing: a function to call after it, or null when nothing earlier was asked for
function ceKeep(el){
  if(CE.keep===null)return null;
  const rest=CE.keep;CE.keep=null;
  return()=>{el._end=false;el.scrollTop=el.scrollHeight-rest;};
}
// msgs, plus the first and the newest message each of the two wrote, when there are earlier ones: whether both have written, and on two different
// days or not, is what the Photo and Connect buttons in job chats go by. Asked once each time a chat is opened.
async function ceBoth(msgs,pid){
  const box=CE;if(!box.more&&!box.first)return msgs;
  if(!box.first){
    const[t,col,id]=_ceTable(box.key),q=()=>sb.from(t).select('id,body,sender_id,created_at').eq(col,id);
    const one=(x,up)=>x.order('created_at',{ascending:up}).limit(1);
    try{const r=await Promise.all([true,false].flatMap(up=>[one(q().eq('sender_id',pid),up),one(q().neq('sender_id',pid),up)]));if(!r.some(x=>x.error))box.first=r.flatMap(x=>x.data||[]);}catch(e){}
  }
  const ids=new Set(msgs.map(m=>m.id));
  return[...(box.first||[]).filter(m=>!ids.has(m.id)&&ids.add(m.id)),...msgs];
}
