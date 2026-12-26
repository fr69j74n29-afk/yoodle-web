// Send in Yoodle (26 Dec 2026, Roman): a job, helper or Pro goes to a contact, group or team, from the Share card (js/saved.js).
//
// How it fits in:
//  * It's an ordinary message through chat_send, so every rule of the chats holds. The last two lines are "👉 <name>" and a yoodle.ca link.
//    This file draws such a message as a card with one button. App versions without it show the words and the link.
//  * Any message that ends with a link to a job, helper or Pro on yoodle.ca becomes a card, also a pasted one.
//  * The card shows what is true now, not when it was sent: read again after a minute, and a closed job or paused helper says so.
//    Never the street address, only the area, as on the map.
//  * Contacts, groups and teams come from the lists that are already loaded (NC.rows, CT.rows). None: the Share card looks as before.
// Classic script, same global scope as the other js/ files. Others call it through guarded hooks (if(window.shX)…). Prefix sh.

var SH={to:null,list:[],data:new Map(),busy:false};
var SH_RE=/(?:^|\s)(?:👉 ([^\n]{0,300})\n)?https:\/\/(?:www\.)?yoodle\.ca\/(job\.html\?job=|helpers\/|\?helper=)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})((?:[?&]s=\w{1,12})?)\s*$/i;

(function(){
  const s=document.createElement('style');
  s.textContent=`
.sh-row{display:flex;gap:4px;margin:2px 0 12px}
.sh-p{flex:0 0 calc((100% - 16px)/5);min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:6px 0 0;border:none;background:none;color:var(--text);font:700 13px/1.25 'Nunito',sans-serif;text-align:center;cursor:pointer}
.sh-p>:first-child{flex:none;margin:0 0 6px}
.sh-p>span:last-child{max-width:100%;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.sh-p[aria-pressed=true]>:first-child{outline:3px solid var(--btn-a);outline-offset:2px}
.sh-more{width:52px;height:52px;box-sizing:border-box;border-radius:50%;border:1.5px solid var(--border);background:var(--surface2);display:flex;align-items:center;justify-content:center}
.sh-more svg{width:22px;height:22px}
#sh-pick{background:var(--bg);align-items:stretch}
#sh-pick .pp-row>.gr-ic{flex:none}
#sh-msg{width:100%;box-sizing:border-box;height:48px;margin-bottom:14px;padding:0 14px;border-radius:12px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);font:700 16px 'Nunito',sans-serif;-webkit-appearance:none;appearance:none}
.sh-line{display:flex;margin-bottom:10px}
.sh-line.me{justify-content:flex-end}
.sh-card{width:min(280px,82%);border:1.5px solid var(--border);border-radius:16px;overflow:hidden;background:var(--surface);color:var(--text);font-family:'Nunito',sans-serif}
.sh-card .gr-from{padding:10px 14px 0}
.sh-top{display:flex;align-items:center;gap:12px;min-height:46px;padding:12px 14px}
.sh-top>span:last-child{flex:1;min-width:0}
.sh-top b{display:block;font-size:15.5px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.sh-top small{display:block;font-size:13.5px;font-weight:700;line-height:1.35;color:var(--muted);overflow-wrap:anywhere}
.sh-at{padding:0 14px 8px;font-size:11.5px;font-weight:600;opacity:.6;text-align:right}
.sh-card>div:has(.sh-go)+.sh-at{border-top:1px solid var(--border);padding-top:6px}
.sh-go{width:100%;min-height:46px;border:none;border-top:1px solid var(--border);background:none;color:var(--lime);font:800 15px 'Nunito',sans-serif;cursor:pointer}`;
  document.head.appendChild(s);
})();

// ---------- to whom ----------
// Everyone I can send to now, newest chats first, then contacts without a chat. not: the person on the card.
// Contacts who aren't taking messages are left out: the database would refuse, after making an empty chat for both of us.
function _shAll(not){
  if(!(window.NC&&NC.on))return[];
  const chats=NC.rows.filter(c=>c.kind==='group'||(c.other_id!==not&&(CT.rows||[]).find(r=>r.other_id===c.other_id)?.can_message!==false)).map(c=>({key:c.chat_id,chat:c.chat_id,name:c.name||'Someone',group:c.kind==='group',sub:c.kind==='group'?(_grIsTeam(c.chat_id)?'Team, ':'Group, ')+_grCount(c.members):'Contact'}));
  const seen=new Set(NC.rows.filter(c=>c.kind==='direct').map(c=>c.other_id));
  return chats.concat((CT.rows||[]).filter(r=>r.state==='contact'&&r.can_message&&r.other_id!==not&&!seen.has(r.other_id)).map(r=>({key:r.other_id,other:r.other_id,name:r.name||'Someone',sub:'Contact'})));
}
function shOn(not){return _shAll(not).length>0;}
function _shPic(t,size){return t.group?grIcon(size,_grIsTeam(t.chat)):avatarCircle(t.name,null,size,'20px');}
// The top of the Share card. item: SV.item (kind, id, name, url, not)
function shOpenRow(item){
  SH.to=null;SH.list=_shAll(item.not);
  if(!NC.rows.length)ncRows().then(()=>{if(SV.item===item&&document.getElementById('sh-row')&&!SH.to){SH.list=_shAll(item.not);_shDraw();}},()=>{}); // Messages wasn't opened yet: groups are missing
  return '<h2 class="ct-h">Send in Yoodle</h2><div class="sh-row" id="sh-row">'+_shRow()+'</div><div id="sh-form"></div>';
}
function _shRow(){
  const all=SH.list,n=all.length>5?4:5;let a=all.slice(0,n);
  if(SH.to&&!a.includes(SH.to))a=[SH.to].concat(a.slice(0,n-1)); // chosen under More
  return a.map(t=>`<button type="button" class="sh-p" aria-pressed="${t===SH.to}" onclick="shPick('${escJs(t.key)}')">${_shPic(t,'52px')}<span>${esc(t.name)}</span></button>`).join('')
    +(all.length>5?`<button type="button" class="sh-p" onclick="shMore()"><span class="sh-more"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></span><span>More</span></button>`:'');
}
function _shDraw(){
  const row=document.getElementById('sh-row'),f=document.getElementById('sh-form'),o=document.getElementById('sv-opts');if(!row)return;
  row.innerHTML=_shRow();
  if(o)o.style.display=SH.to?'none':'';
  if(!SH.to){f.innerHTML='';return;}
  const was=document.getElementById('sh-msg')?.value||'';
  f.innerHTML=`<form onsubmit="event.preventDefault();shSend()"><input id="sh-msg" maxlength="1000" autocomplete="off" enterkeyhint="send" placeholder="Add a message (optional)" aria-label="Message"><button class="btn-primary" id="sh-go" style="margin-top:0">Send to ${esc(SH.to.name)}</button></form>`;
  document.getElementById('sh-msg').value=was;
}
function shPick(key){
  const t=SH.list.find(x=>x.key===key);if(!t||SH.busy)return;
  SH.to=SH.to===t?null:t;
  closeOv('sh-pick');_shDraw();
}
// More: everyone, full screen with search, as when making a group (js/people-picker.js has the styles)
function shMore(){
  let el=document.getElementById('sh-pick');
  if(!el){el=document.createElement('div');el.className='modal-ov';el.id='sh-pick';el.style.zIndex=1160;document.getElementById('sv-sheet').after(el);}
  el.innerHTML=`<div class="pp" role="dialog" aria-modal="true" aria-label="Send to"><div class="pp-top"><button type="button" class="pp-ic" aria-label="Close" onclick="closeOv('sh-pick')">${PP_X}</button><div class="pp-ttl"><b>Send to</b></div><span></span></div>
    <div class="pp-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="sh-q" type="search" placeholder="Search" aria-label="Search contacts, groups and teams" autocomplete="off" autocorrect="off" enterkeyhint="search" oninput="_shList()" onkeydown="if(event.key==='Enter')this.blur()"></div><div class="pp-list" id="sh-list"></div></div>`;
  _shList();openOv('sh-pick');
}
function _shList(){
  const raw=document.getElementById('sh-q').value.trim(),q=_ppKey(raw),rows=SH.list.filter(t=>_ppKey(t.name).includes(q));
  document.getElementById('sh-list').innerHTML=rows.map(t=>`<button type="button" class="pp-row" onclick="if(SH.to?.key!=='${escJs(t.key)}')shPick('${escJs(t.key)}');else closeOv('sh-pick')">${_shPic(t,'44px')}<span><span class="ct-nm">${esc(t.name)}</span><span class="ct-sub">${esc(t.sub)}</span></span></button>`).join('')||`<div class="pp-none">Nobody is called “${esc(raw)}”.</div>`;
}

// ---------- sending ----------
async function shSend(){
  const t=SH.to,i=SV.item;if(!t||!i||SH.busy)return;
  const msg=document.getElementById('sh-msg').value.trim(),go=document.getElementById('sh-go'),name=String(i.name||'').replace(/\s+/g,' ').trim();
  const body=(msg?msg+'\n':'')+'👉 '+(name&&!hasOutsideLink(name)?name:i.kind==='job'?'A job':'A helper')+'\n'+i.url;
  SH.busy=true;go.disabled=true;
  let r,chat=t.chat;
  try{
    if(!chat){r=await sb.rpc('chat_open_direct',{p_other:t.other});if(!r.error)chat=r.data;} // a contact I haven't written to yet
    if(chat)r=await sb.rpc('chat_send',{p_chat:chat,p_body:body});
  }catch(e){r={error:e};}
  SH.busy=false;go.disabled=false;
  if(r.error)return toast('❌ '+(r.error.message||'Could not send. Check your connection'));
  if(SV.item===i)closeOv('sv-sheet');
  toast('Sent to '+t.name);
  tabDirty('messages');ncRows();refreshUnreadCount();
  if(ncChatId()===chat)ncLoad(true);
}

// ---------- the card in the chat ----------
// null: an ordinary message. text: what was written with it
function shSplit(body){
  const b=String(body||''),m=SH_RE.exec(b);if(!m)return null;
  const kind=/^job/i.test(m[2])?'job':/s=pro/i.test(m[4])?'pro':'helper';
  return{key:kind+':'+m[3].toLowerCase(),name:(m[1]||'').trim(),text:b.slice(0,m.index).trim()};
}
function shPreview(body){const s=shSplit(body);return s?s.text||'👉 '+(s.name||(s.key.startsWith('job')?'A job':'A helper')):body;} // js/new-chats.js: the line in Messages
function shHtml(s,isMe,from,at){return `<div class="sh-line${isMe?' me':''}"><div class="sh-card">${from||''}<div data-sh="${s.key}" data-name="${esc(s.name)}">${_shInner(s.key,s.name)}</div>${s.text?'':`<div class="sh-at">${timeAgo(at)}</div>`}</div></div>`;}
function _shInner(key,name){
  const[kind,id]=key.split(':'),d=SH.data.get(key),v=d&&d.v,go=t=>`<button type="button" class="sh-go" onclick="shOpen('${key}')">${t}</button>`;
  const top=(pic,t,sub)=>`<div class="sh-top">${pic}<span><b>${esc(t)}</b><small>${esc(sub)}</small></span></div>`;
  const pic=kind==='job'?'<span class="sv-e">📋</span>':avatarCircle(name||'?',null,'44px','18px');
  if(!d)return top(pic,name||(kind==='job'?'A job':'A helper'),' ')+go(kind==='job'?'See job':'See profile');
  if(!v||hiddenUserIds.has(kind==='job'?v.poster_id:id))return top(kind==='job'?pic:avatarCircle('?',null,'44px','18px'),kind==='job'?'A job':'A helper','No longer available'); // not the sender's words: nothing backs them
  if(kind==='job'){
    if(v.status!=='open'||(v.expires_at&&new Date(v.expires_at)<new Date()))return top(_svJobPic(v),v.title,v.status==='paused'?'Paused':'No longer open');
    return top(_svJobPic(v),v.title,[_svJobSub(v),_svSoon(v)].filter(Boolean).join('. '))+go('See job');
  }
  const p=v.pro,n=(kind==='pro'&&p&&p.business_name)||v.name||'Helper';
  const sub=kind==='pro'&&p?proTradesText(p.trades):v.visible_on_map?(v.helper_categories||[]).slice(0,3).join(', ')||'Helper':p?'Yoodle Pro':'Not taking jobs right now';
  return top(avatarCircle(n,v.avatar_color,'44px','18px'),n,[sub,v.rating?'★ '+v.rating:''].filter(Boolean).join(', '))+go('See profile');
}
// js/new-chats.js ncLoad(), once the messages are on screen
async function shAfter(){
  const data=SH.data,now=Date.now(),need=[...new Set([...document.querySelectorAll('#chat-messages [data-sh]')].map(e=>e.dataset.sh))].filter(k=>!(now-(SH.data.get(k)?.at||0)<60000));
  if(!need.length)return;
  const ids=j=>[...new Set(need.filter(k=>k.startsWith('job:')===j).map(k=>k.split(':')[1]))],J=ids(true),H=ids(false);
  try{
    const[jr,hr]=await Promise.all([
      J.length?sb.from('tasks').select(TASK_COLS+',profiles!tasks_poster_id_fkey(id,name,rating,avatar_color)').in('id',J).then(addTaskLocation):{data:[]},
      H.length?sb.from('profiles').select('id,name,rating,avatar_color,helper_categories,visible_on_map').in('id',H):{data:[]}]);
    const pros={};
    await Promise.all((hr.data||[]).filter(h=>!h.visible_on_map||need.includes('pro:'+h.id)).map(async h=>{const{data:p}=await sb.rpc('get_public_pros',{p_profile:h.id}).maybeSingle();pros[h.id]=p&&p.visible!==false?p:null;}));
    if(data!==SH.data)return; // signed out meanwhile
    need.forEach(k=>{
      const[kind,id]=k.split(':'),res=kind==='job'?jr:hr;if(res.error)return; // shown as sent; asked again next time
      const v=(res.data||[]).find(x=>x.id===id)||null;
      SH.data.set(k,{at:now,v:v&&kind!=='job'?{...v,pro:pros[id]||null}:v});
    });
  }catch(e){console.warn('shared cards',e);}
  const box=document.getElementById('chat-messages'),end=box.scrollHeight-box.scrollTop-box.clientHeight<60;
  box.querySelectorAll('[data-sh]').forEach(e=>{const h=_shInner(e.dataset.sh,e.dataset.name);if(e.innerHTML!==h)e.innerHTML=h;});
  if(end)box.scrollTop=box.scrollHeight;
}
async function shOpen(key){
  const[kind,id]=key.split(':');
  if(kind!=='job')return openOtherProfile(id,kind==='pro'?'pro':undefined);
  if(!SH.data.get(key))await shAfter();
  const v=SH.data.get(key)?.v;
  if(v)openJob(v);else toast('Could not open this job. Check your connection');
}
function shReset(){SH.to=null;SH.list=[];SH.data=new Map();} // signed out (js/session.js)
