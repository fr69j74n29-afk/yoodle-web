// Contact a helper / pro modal.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

function isHelperContact(task){
  return task?.type === 'help_offer';
}

let contactHelperId=null;
let contactHelperName='';
let contactTeam=null; // {id,name}: asking a team (js/teams.js); the request itself is with its leader
let contactIsPro=false; // contacting a Yoodle Pro → anchor the request at the pro listing

// Contact limits (28 Nov 2026): one open help request per helper. If I already have one with this
// helper, "Contact" opens that chat instead of starting a new request. The database enforces the same
// rule plus the daily limit (trigger guard_help_request: 10 helpers / 24 h, 5 in an account's first 24 h).
async function contactFindOpenRequest(helperId){
  if(!sb||!me||!helperId)return null;
  const pid=myProfileId||me.id;
  const{data}=await sb.from('tasks').select('id').eq('type','help_offer').eq('status','claimed')
    .eq('poster_id',pid).eq('doer_id',helperId).order('created_at',{ascending:false}).limit(1);
  return data&&data[0]?data[0].id:null;
}
async function contactOpenExisting(taskId){
  closeOv('op-modal');closeOv('contact-modal');
  await openChatFromNotification(taskId,null,csView()); // finds my chat on that request (Shield check included)
}
// Profile card: relabel "Contact Helper / Pro" to "Contacted · Chat" when a request is already open
async function contactMarkButtons(helperId){
  const btns=[...document.querySelectorAll('.op-contact-btn')];if(!btns.length)return;
  const taskId=await contactFindOpenRequest(helperId);
  if(!taskId)return;
  btns.forEach(b=>{b.textContent='Contacted · 💬 Chat';b.onclick=()=>contactOpenExisting(taskId);});
}
function contactLimitText(err){
  const until=err?.details?new Date(err.details):null;
  const cap=err?.hint==='5'?5:10;
  const when=until&&!isNaN(until)?until.toLocaleString('en-CA',{weekday:'short',hour:'numeric',minute:'2-digit'}):'tomorrow';
  return `Daily limit reached (${cap} helpers). Try again after ${when}`+(when.endsWith('.')?'':'.'); // en-CA times already end in "p.m."
}

async function openContactModal(helperId, helperName, isPro, team){
  if(!sb||!me)return toast('Sign in to contact helpers');
  if(helperId===me.id||helperId===myProfileId)return toast("That's you!");
  const openId=await contactFindOpenRequest(helperId);
  if(openId){toast('You\'re already chatting with '+helperName);return contactOpenExisting(openId);}
  contactIsPro=!!isPro;
  contactHelperId=helperId;
  contactHelperName=helperName;
  contactTeam=team||null;
  document.getElementById('contact-helper-name').textContent=team?team.name:helperName;
  const foot=document.getElementById('contact-team-note');foot.textContent=team?`${helperName} leads this team and replies to you.`:'';foot.style.display=team?'':'none';
  document.getElementById('contact-msg').value='';
  openOv('contact-modal');
  closeOv('op-modal');
}

async function submitContactHelper(){
  if(!sb||!me||!contactHelperId)return;
  const msg=document.getElementById('contact-msg').value.trim();
  if(!msg)return toast('Please write a message');
  const btn=document.querySelector('#contact-modal .btn-primary');
  // Outside links are refused when the message is sent (guard_message, 6 Dec 2026): check first, so no request is created without its message
  if(hasOutsideLink(msg))return toast('❌ Messages can only include links to yoodle.ca.');
  btn.disabled=true;btn.textContent='Sending…';
  const pid=myProfileId||me.id,team=contactTeam;

  // get my name + helper's location for the task anchor
  const [{data:myProf},{data:helperProf0}]=await Promise.all([
    getMyName().then(name=>({data:name?{name}:null})),
    contactIsPro
      ?sb.rpc('get_public_pros',{p_profile:contactHelperId}).maybeSingle()
      :sb.rpc('helper_public_location',{p_id:contactHelperId}).then(r=>({data:r.data&&r.data[0]?{last_lat:r.data[0].lat,last_lng:r.data[0].lng,helper_address:r.data[0].area}:null,error:r.error})) // the map's shifted spot and area, not the exact one (location privacy)
  ]);
  const helperProf=contactIsPro&&helperProf0?{last_lat:helperProf0.lat,last_lng:helperProf0.lng,helper_address:helperProf0.address}:helperProf0;
  const myName=myProf?.name||'Someone';

  // create task anchor: type=help_offer, status=claimed, poster=me, doer=helper
  const{data:task,error:taskErr}=await sb.from('tasks').insert({
    poster_id:pid,
    doer_id:contactHelperId,
    title:team?'Team request to '+team.name:(contactIsPro?'Job request to ':'Help request to ')+contactHelperName,
    description:msg,
    price:0,
    category:'Other',
    type:'help_offer',
    status:'claimed',
    lat:helperProf?.last_lat||userLat||0,
    lng:helperProf?.last_lng||userLng||0,
    address:helperProf?.helper_address||'',
    expires_at:new Date(Date.now()+90*24*60*60*1000).toISOString()
  }).select('id').single();

  if(taskErr){
    btn.disabled=false;btn.textContent='Send Message';
    if(taskErr.message==='YOODLE_ALREADY_CONTACTED'&&taskErr.details){ // opened in another tab / double tap
      toast('You\'re already chatting with '+contactHelperName);return contactOpenExisting(taskErr.details);
    }
    if(taskErr.message==='YOODLE_CONTACT_LIMIT'){closeOv('contact-modal');return toast('⏳ '+contactLimitText(taskErr));}
    return toast('❌ '+taskErr.message);
  }

  // create conversation: poster=me, applicant=helper
  const{data:convId,error:convErr}=await sb.rpc('create_conversation',{
    p_task_id:task.id, p_poster_id:pid, p_applicant_id:contactHelperId
  });
  if(convErr)console.warn('Conv error:',convErr.message);

  // send first message
  const{error:msgErr}=await sb.from('messages').insert({
    conversation_id:convId,
    task_id:task.id,
    sender_id:pid,
    receiver_id:contactHelperId,
    body:msg
  });

  closeOv('contact-modal');
  btn.disabled=false;btn.textContent='Send Message';
  if(msgErr){toast('❌ '+msgErr.message);loadMessages();loadMyJobs();return;} // the chat exists but the message wasn't sent: don't say it was
  if(team&&window.tmAsked)tmAsked(team.id,task.id); // the small line in the team's chat
  const to=team?team.name:contactHelperName;
  if(!pushAsk('contact','Message sent to '+to,convId))toast('✅ Message sent to '+to+'!'); // js/push-ask.js
  loadMessages();loadMyJobs();
}
