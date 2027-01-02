// Messages list and chat safety tip.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

// opened: the tab was tapped (js/navigation.js). The list kept from the unread check is drawn at once; under a minute old, there's
// no download at all. Every other call always downloads.
async function loadMessages(opened){
  const el=document.getElementById('conversations-list');
  if(!sb||!me){el._tabHtml=null;el.innerHTML=emptyState('🔌','Connect Supabase','Add credentials to see messages');return;}
  const pid=myProfileId||me.id;
  tabBegin('messages',el); // last list stays on screen while this reloads (js/core-state.js)
  const c=tabCache.messages,lid=c.seq;
  // A direct call means something changed: the kept rows no longer count as new. Else a tap before this load answers (or after
  // it failed) would show the list from before the change, and leave it there.
  if(opened!==true&&c.kept)c.kept.at=0;
  let kept=opened===true?tabKept('messages',el):null;
  if(opened===true&&!kept&&el._tabHtml==null){ // just started: the list kept on this device (js/inbox.js), if there is one
    await ibReady();
    if(!tabCurrent('messages',lid))return;
    kept=tabKept('messages',el);
  }
  if(kept){
    await drawMessages(el,pid,lid,kept.data,kept.nc); // no unread dot here: refreshUnreadCount() has set it from these rows
    if(!tabCurrent('messages',lid))return;
    c.at=kept.at; // as old as the download, not as the drawing
    if(tabFresh('messages'))return;
  }

  c.dirt=(c.dirt||0)+1; // an unread check already on its way is older than this download: its rows never count as new
  c.busy=lid; // downloading: refreshUnreadCount() doesn't start another one
  let data,error,nc;
  try{[{data,error},nc]=await Promise.all([ibJobs(),window.ncRows?ncRows():[]]);} // nc: new chats (js/new-chats.js), [] while switched off. One request together: js/inbox.js
  finally{if(c.busy===lid)c.busy=0;}
  if(!tabCurrent('messages',lid))return; // a newer load started meanwhile: its result wins
  if(error){tabError('messages',el,emptyState('😕','Error loading messages',esc(error.message)));return;}
  data=data||[];
  // nav dot from the same data, every listed chat counted (contact chats too), also when there are no chats, or a stale dot stays on.
  _setMessageBadge(convReachable(data).some(c=>c.has_unread)||nc.some(c=>c.has_unread));
  await drawMessages(el,pid,lid,data,nc);
}
// The list from get_conversations rows (data) and new chats (nc)
async function drawMessages(el,pid,lid,data,nc){
  tabCache.messages.sig=tabConvSig(data)+(nc.length?ncSig(nc):''); // all rows, as refreshUnreadCount() compares (js/core-state.js)
  data=convReachable(data); // Yoodi switched off by an admin (js/yoodi.js): her chat isn't listed or counted

  // Contact chats (task_type 'direct') aren't in Chats: they're shown in the Contacts tab (js/contacts.js), which
  // loads its friend list only when tapped (Rhea, 27 Nov; idea board #9). task_type comes from get_conversations
  // (migration 20261127_002); until that's applied, one small tasks lookup tells them apart.
  // Without js/contacts.js (live site: Contacts held back) there's no Contacts tab, so contact chats stay in Chats.
  if(window.ctSetChats){
    let isDirect=t=>t.task_type==='direct';
    if(data.length&&!('task_type' in data[0])){
      const{data:dt}=await sb.from('tasks').select('id').eq('type','direct').in('id',[...new Set(data.map(t=>t.task_id))]);
      if(!tabCurrent('messages',lid))return;
      const ids=new Set((dt||[]).map(r=>r.id));isDirect=t=>ids.has(t.task_id);
    }
    ctSetChats(data.filter(isDirect)); // last message + unread for each contact, and the Contacts tab dot
    data=data.filter(t=>!isDirect(t));
  }
  if(!data.length&&!nc.length){tabShow('messages',el,'');return;} // no chats: nothing below the Contacts and groups row (Roman, 25 Dec 2026)

  const rows=data.map(t=>{
    const isPoster=t.poster_id===pid;
    const otherName=t.other_name||'Someone';
    const title=askTitle(t.title,t.poster_id,otherName);
    const otherRating=t.other_rating;
    const cat=(t.category||'other').toLowerCase();
    const preview=t.last_msg_body?esc(t.last_msg_body).slice(0,60):'Tap to open chat';
    const msgTime=t.last_msg_created_at?timeAgo(t.last_msg_created_at):'';
    const isUnread=t.has_unread===true;
    const rowBg=isUnread?'background:rgba(236,72,153,.08);border-color:rgba(236,72,153,.3)':'';
    const unreadBadge=isUnread?`<span style="display:inline-block;margin-left:6px;padding:2px 7px;border-radius:100px;background:var(--pink);color:#fff;font-size:10.5px;font-weight:800;letter-spacing:.5px;vertical-align:middle;flex-shrink:0">NEW</span>`:'';
    let statusTag='';
    if(!isPoster){
      if(t.app_status==='pending') statusTag=`<span style="font-size:11.5px;color:var(--yellow);font-weight:800;margin-left:6px">Pending</span>`;
      else if(window.yoodiOwnsChat&&yoodiOwnsChat(t.poster_id,t.other_id)) statusTag=''; // Yoodi chat (js/yoodi.js)
      else if(window.supportOwnsChat&&supportOwnsChat(t.poster_id,t.other_id,t.title)) statusTag=''; // Contact support (js/support-chat.js)
      else if(t.app_status==='assigned'||t.task_status==='claimed') statusTag=`<span style="font-size:11.5px;color:var(--teal);font-weight:800;margin-left:6px">Assigned</span>`;
    }
    return{at:t.last_msg_created_at,html:`<div class="conv-row" style="${rowBg}" data-conv="${t.conversation_id}" data-task="${t.task_id}" data-poster="${t.poster_id}" data-other="${t.other_id||''}" onclick="openChat('${t.task_id}','${escJs(title)}','${escJs(otherName)}','${t.poster_id}','${t.other_id||''}','${otherRating||''}','${t.conversation_id}')">
      ${window.yoodiAvatar&&yoodiOwnsChat(t.poster_id,t.other_id)?yoodiAvatar():window.supportAvatar&&supportOwnsChat(t.poster_id,t.other_id,t.title)?supportAvatar():window.teamAvatar&&teamOwnsChat(t.other_id)?teamAvatar():avatarCircle(otherName,null,'28px','12px')}
      <div class="conv-body">
        <div class="conv-top">
          <span class="conv-name">${esc(otherName)}${idvChip(t.other_id,true)}${unreadBadge}</span>
          <span class="conv-time" style="${isUnread?'color:var(--pink);font-weight:800':''}">${msgTime}</span>
        </div>
        <div class="conv-title" style="display:flex;align-items:center;gap:4px">${esc(title)}${statusTag}</div>
        <div class="conv-preview" style="${isUnread?'color:var(--text);font-weight:800':'color:#666'}">${preview}</div>
      </div>
    </div>`};
  });
  const html=window.ncMerge?ncMerge(rows,nc):rows.map(r=>r.html).join(''); // one inbox: new chats among the job chats, newest first
  if(tabShow('messages',el,html)&&window.swInit)swInit(el); // redraw only if changed; swipe-left actions (js/swipe-actions.js)
}

let activeChatTaskId=null, activeChatPosterId=null, activeChatDoerId=null, activeChatConvId=null;
// Standard chat safety card (13 Nov 2026, replaces the 14 Oct direct-contact tip): every chat except Yoodle team threads, both sides.
// 'Got it' is remembered per chat on this device (new key, so chats where the old tip was dismissed show the new card once).
let activeChatSafetyTip=false;
const SAFETY_KEY='yoodle_safety_seen_v2';
function _tipSeen(cid){try{return (JSON.parse(localStorage.getItem(SAFETY_KEY)||'[]')||[]).includes(cid);}catch(e){return false;}}
function _tipChat(){return activeChatConvId||(window.ncChatId?ncChatId():null);} // the chat on screen: a job chat or a new chat (js/new-chats.js)
function dismissSafetyTip(){
  const cid=_tipChat();
  if(!cid)return;
  try{let a=JSON.parse(localStorage.getItem(SAFETY_KEY)||'[]')||[];if(!a.includes(cid))a.push(cid);localStorage.setItem(SAFETY_KEY,JSON.stringify(a.slice(-200)));}catch(e){}
  loadChatMessages(true);
}
// Profile → ID verification (the block shows the right state, incl. verified). Used by the chat card ("get yours") and the map "Stay safe" card.
// App (Rhea, 25 Dec 2026): straight to the in-app purchase (the consent sheet, then Google Play / Apple), or to the ID
// check if they've already paid. Verified, being checked, or the last check failed: Profile shows where they are (why it failed,
// tries left). The website keeps going to Profile.
async function openIdvFromMap(){
  if(IS_NATIVE&&typeof _iap==='function'&&_iap()){
    const row=await loadIdvRow();
    if(row===undefined)return toast(IDV_NO_STATUS); // couldn't be loaded: don't offer a purchase they may already have
    const st=idvState(row);
    if(st==='new'||st==='used_up')return openIdvConsent(null);
    if(st==='paid')return startIdvCheck(null);
  }
  nav('profile');
  setTimeout(()=>{document.getElementById('idv-block')?.scrollIntoView({behavior:'smooth',block:'center'});},400);
}
function openIdvFromChat(){closeChat();openIdvFromMap();}
// "get yours": website, and the app where the ID check can be bought in it (html.iap-idv, js/id-verification.js; 23 Dec 2026).
// The short line goes by who has the ID badge (Roman, 26 Dec 2026): both, only them, only me, or neither.
function _safetyIdText(){
  const mine=isIdVerified(myProfileId||me?.id),theirs=isIdVerified(activeChatDoerId); // activeChatDoerId: the other person in the chat
  if(mine)return theirs?"You're both ID verified":'Ask for ID verification';
  const get=IS_NATIVE&&!document.documentElement.classList.contains('iap-idv')?'':`<button class="st-link" onclick="openIdvFromChat()">${theirs?'Get':'get'} yours</button>`;
  return theirs?`They're ID verified${get?' · '+get:''}`:`Ask for ID verification${get?' or '+get:''}`;
}
function safetyTipHtml(){
  if(!activeChatSafetyTip)return'';
  if(_tipSeen(_tipChat()))return`<div class="safety-mini" style="text-align:center;margin:0 0 14px"><span style="display:inline-block;font-size:12.5px;color:var(--muted);font-weight:700;background:var(--surface2);padding:5px 14px;border-radius:100px">🛡️ ${_safetyIdText()} · <button class="st-link st-rep2" onclick="reportFromChat()">Report</button></span></div>`;
  return`<div class="safety-tip"><b>🛡️ Stay safe on Yoodle</b><p>Before you agree, make sure you both understand the job and how payment will work.</p><p>Keep chatting here until it feels right. Don't share your phone, email or address before then.</p><p>Never send money back, buy gift cards or share verification codes.</p><div class="st-foot"><button class="st-rep" onclick="reportFromChat()">Report</button><button class="st-got" onclick="dismissSafetyTip()">Got it</button></div></div>`;
}
// The chat is off the screen: forget it, or messages that arrive later count as read
function chatLeft(){
  if(window.yoodiOnClose)yoodiOnClose(); // js/yoodi.js
  if(window.ctChatReset)ctChatReset(); // js/contacts.js
  if(window.supportOnClose)supportOnClose(); // js/support-chat.js
  if(window.ncOnClose)ncOnClose(); // js/new-chats.js
  if(window.mmLeave)mmLeave(); // message menu, reply (js/message-menu.js)
  if(window.cpLeave)cpLeave(); // js/chat-photos.js
  if(window.tjReset)tjReset(); // the strip about a team (js/team-jobs.js)
  closeOv('chat-modal');
  document.getElementById('chat-modal')?.classList.remove('chat-opening'); // js/chat.js chatOpening()
  _chatOpenSeq++; // js/chat.js
  activeChatConvId=null;
}
function closeChat(){
  chatLeft();
  const msgView=document.getElementById('app-messages');
  if(msgView?.classList.contains('active')){
    loadMessages();
  } else {
    refreshUnreadCount();
  }
}

// from: js/chat-source.js. Buttons inside Yoodle that use this too pass csView(), the tab they were tapped on.
async function openChatFromNotification(taskId,convId,from='link'){
  if(!me||!sb)return;
  const pid=myProfileId||me.id;
  if(!convId){
    // ?task_id= with no conv_id (job links, nudge emails): my active chat on that job, else the job sheet
    const{data:mine}=await sb.from('conversations').select('id').eq('task_id',taskId).eq('status','active')
      .or(`poster_id.eq.${pid},applicant_id.eq.${pid}`).order('created_at',{ascending:false}).limit(1);
    if(mine&&mine[0]){convId=mine[0].id;}
    else{
      const{data:job}=await sb.from('tasks').select(TASK_COLS).eq('id',taskId).maybeSingle().then(addTaskLocation); // js/core-state.js
      if(job&&(job.status==='open'||job.status==='offered')){closeCards();openJob(job);} // offered: a private offer to/from a contact (only the two can read it)
      else toast('This job is no longer available');
      return;
    }
  }
  nav('messages');
  const cur=chatOpening(); // js/chat.js: the chat screen with a spinner; nothing of the chat is shown before the checks below
  const[{data:conv,error},{data:held,error:heldErr}]=await Promise.all([ // together (28 Dec 2026, yoodle-docs #113): was three requests one after another
    sb.from('conversations')
      .select('id,poster_id,applicant_id,tasks(title,type,status),poster:profiles!conversations_poster_id_fkey(name,rating),applicant:profiles!conversations_applicant_id_fkey(name,rating)')
      .eq('id',convId).maybeSingle(),
    sb.rpc('my_suspended_contacts')]);
  if(!cur())return; // closed, or another chat was opened meanwhile
  const isPoster=conv?.poster_id===pid;
  const otherId=isPoster?conv?.applicant_id:conv?.poster_id;
  if(!otherId){chatLeft();return toast(error?'Check your connection and try again':'This chat isn\'t available');}
  if(heldErr){chatLeft();return toast('Check your connection and try again');} // can't tell if they're suspended: don't open it
  // Yoodle Shield (26 Nov 2026): a push / email link to a chat with a member who is suspended now opens the
  // Shield popup instead of the chat (the inbox already hides it; this closes the deep-link way in).
  if((held||[]).some(r=>(typeof r==='string'?r:r?.my_suspended_contacts)===otherId)){chatLeft();if(window.openShieldPanel)openShieldPanel(true);return;}
  // 28 Nov 2026: a chat whose task was cancelled or expired (after the Shield check, e.g. a help request idle 21 days) is hidden from
  // the inbox; an old push / email link doesn't open it either, so its messages aren't loaded
  if(['cancelled','expired'].includes(conv.tasks?.status)){chatLeft();return toast('This chat has closed');}
  const other=isPoster?conv.applicant:conv.poster;
  const isDirect=conv.tasks?.type==='direct'; // friend chat (js/contacts.js): the friend's name, not the hidden task's title
  return openChat(taskId,isDirect?(other?.name||'Contact'):(conv.tasks?.title||'Job'),other?.name||'User',conv.poster_id,otherId,other?.rating||'',convId,from);
}
