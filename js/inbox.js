// The chat list, asked for once and only sent when it changed, and kept on this device (Roman, 2 Jan 2027).
//
// How it fits in:
//  * One question, my_inbox() (supabase/migrations/20270102_003_my_inbox.sql), in place of three: job chats (get_conversations), new chats
//    (my_chats) and invitations to groups (my_group_invites). The app sends the mark of the list it has; nothing changed: the answer is
//    {same:true}. The database makes the mark from the whole list, so nothing here has to know what counts as a change.
//  * ibJobs(), ibChats() and ibInvites() give their part as sb.rpc() would: {data,error}. Called in the same moment, they share one request.
//    Never one that was already sent: its answer may be from before the change that made us ask.
//  * The last list is kept with the chats kept on this device (js/chat-store.js: same storage, wiped with it). At the next start Messages
//    draws it at once and then asks as always. Not kept: the chats with Yoodi and Contact support, and invitations.
// Classic script, same global scope as the other js/ files. Prefix ib.

var IB={owner:null,all:null,teams:[],seq:0,got:0,next:null,ready:null}; // all: the last whole list with its mark; teams: which groups are teams (js/teams.js), for a start without signal; seq / got: the newest question sent / answered
var IB_DAYS=21; // an older copy isn't shown: quiet chats leave the list after that time too

function _ibOwn(){ // the copy on this device is read once per account
  const who=_tabOwner();
  if(IB.owner!==who){ibReset();IB.owner=who;IB.ready=who?_ibRestore(who).catch(()=>{}):null;}
  return who;
}
function ibReset(){IB.owner=null;IB.all=null;IB.teams=[];IB.next=null;IB.ready=null;IB.seq++;IB.got=IB.seq;} // signed out (js/session.js). Answers on their way aren't kept
// The copy has been read (or there is none)
function ibReady(){_ibOwn();return IB.ready;}

function _ibAsk(){
  _ibOwn();
  if(IB.next)return IB.next;
  const p=IB.next=(async()=>{await IB.ready;if(IB.next===p)IB.next=null;return _ibSend();})();
  return p;
}
async function _ibSend(){
  const who=_ibOwn();if(!who||!sb)return{data:null,error:{message:'Signed out'}};
  const had=IB.all,seq=++IB.seq; // had: what "same" means for this question, also if another answer comes first
  let r;try{r=await sb.rpc('my_inbox',had?{p_sig:had.sig}:{});}catch(e){r={error:e};}
  const all=r.data&&r.data.same?had:r.data;
  if(r.error||!all)return{data:null,error:r.error||{message:'No answer'}};
  if(IB.owner===who&&who===_tabOwner()&&seq>IB.got){IB.got=seq;if(all!==had||all!==IB.all){IB.all=all;try{_ibSave(who,all);}catch(e){console.warn('inbox',e);}}} // keeping a copy never costs the answer
  return{data:all,error:null};
}
const _ibPart=k=>_ibAsk().then(r=>({data:r.data?r.data[k]:null,error:r.error}));
function ibJobs(){return _ibPart('jobs');}
function ibChats(){return _ibPart('chats');}
function ibInvites(){return _ibPart('invites');}

// ---------- on this device ----------
function _ibCan(){return !!(window.indexedDB&&window._ksDo&&!_ksWipeDue());}
function _ibNotKept(c){return c.task_type==='yoodi_chat'||c.task_type==='support_chat'||!!(window.yoodiOwnsChat&&yoodiOwnsChat(c.poster_id,c.other_id))||!!(window.supportOwnsChat&&supportOwnsChat(c.poster_id,c.other_id,c.title));}
function _ibSave(who,all){
  if(!_ibCan())return;
  const jobs=all.jobs.filter(c=>!_ibNotKept(c)),whole=jobs.length===all.jobs.length&&!(all.invites||[]).length,gen=KS.gen;
  try{localStorage.setItem('yoodle_ks','1');}catch(e){} // there's something to wipe
  // sig only with the whole list: "same" must mean the same as this copy. msgs, quotes: js/chat-store.js looks at them in every chat
  _ksDo('chats','readwrite',o=>{if(gen===KS.gen)o.put({id:'inbox',owner:who,at:Date.now(),sig:whole?all.sig:null,jobs,chats:all.chats,teams:IB.teams,msgs:[],quotes:[]});});
}
async function _ibRestore(who){
  if(!_ibCan())return;
  const s=await _ksDo('chats','readonly',o=>o.get('inbox'),400),c=tabCache.messages;
  if(!s||s.owner!==who||IB.owner!==who||who!==_tabOwner()||Date.now()-s.at>IB_DAYS*864e5)return;
  if(!IB.teams.length)IB.teams=s.teams||[];
  if(s.sig)IB.all={jobs:s.jobs,chats:s.chats,invites:[],sig:s.sig};
  if(c.kept||c.at)return; // something newer is here already
  let nc=[]; // also before js/new-chats.js has started: without signal that takes a while, and Messages may be open already
  if(window.NC&&!NC.off){if(!NC.rows.length)NC.rows=_ncMine(s.chats);nc=NC.rows;}
  tabKeep('messages',who,0,{data:s.jobs,nc}); // 0: shown at once, and reloaded behind it
}
// js/teams.js, with every list of my teams
function ibTeams(ids){if(ids.join()===IB.teams.join())return;IB.teams=ids;if(IB.all&&IB.owner===_tabOwner())_ibSave(IB.owner,IB.all);}
// Someone was blocked, a contact removed, a chat deleted or left (js/chat-store.js): gone from the copy now, also if the next answer never
// comes. An answer already on its way isn't kept, and the next one is the whole list, so the copy is written again.
function ibForget(){IB.all=null;IB.got=IB.seq;if(window._ksDo)_ksDo('chats','readwrite',o=>{o.delete('inbox');});}
