// Loading jobs, helpers, pros and listings for the map and list (loadJobs).
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

let listRadiusKm=25;

function setListRadius(el,km){
  document.querySelectorAll('.list-radius-btn').forEach(b=>b.classList.remove('active'));
  el.classList.add('active');
  listRadiusKm=km;
  loadJobs();
}

// Pro listings (pro.yoodle.ca): the map reads pros ONLY via get_pros_near(): nearby only, closest first, same
// inputs as get_helpers_near (Oct 26). Single-pro lookups use get_public_pros(p_profile). Both security definer:
// approved, visible, unexpired, located; tester pros only for testers: no admin/owner exception, so nobody sees pending pros here.
// The pro still sees their own pending pin on pro.yoodle.ca (table RLS: approved OR own OR admin).
// Fetched in parallel with helpers/jobs inside loadJobs(), in ONE request: the owner's name comes
// embedded via the pro_profiles.profile_id → profiles FK. Trades list is cached after the first successful load.
function fetchPros(lat,lng,km){
  return Promise.all([
    PRO_TRADES?null:sb.from('pro_trades').select('key,label,emoji,licence_required'),
    sb.rpc('get_pros_near',{user_lat:lat,user_lng:lng,radius_km:km,lim:300})   // nearby approved pros only, filtered in the database
  ]).catch(e=>{console.warn('pros',e);return[null,null];});
}
function applyPros(res,pid){
  try{
    const[tr,pr]=res||[];
    if(tr&&tr.data){PRO_TRADES={};tr.data.forEach(t=>PRO_TRADES[t.key]={emoji:t.emoji||'🔧',label:t.label,lic:!!t.licence_required});}
    allPros=((pr&&pr.data)||[])
      .filter(p=>p.status==='approved'&&!hiddenUserIds.has(p.profile_id)&&(!p.is_tester||myIsTester))
      .map(({is_tester,...p})=>({...p,mine:p.profile_id===pid}));
  }catch(e){console.warn('pros',e);allPros=[];}
}

// ── Fewer downloads (30 Dec 2026) ──
// What the last finished load covers: moving inside it needs no request, only new counts. A load that hit its limit covers no
// further than its last row (closest first). Cleared by mapStale() when something of mine changed.
const MAP_FRESH_MS=2*60*1000, OWN_FRESH_MS=5*60*1000, MAP_HELPERS_LIM=300, MAP_JOBS_LIM=120;
let _mapCover=null; // {lat,lng,km,at,pid}
let _ownCache=null; // {pid,at,me,jobs}: my own pins, kept while the map moves
let _bizLoaded=[];  // business listings of the loaded area; only the ones inside the ring are drawn
let _mapGen=0;      // a load that started before mapStale() may lack the change: it isn't kept as fresh
let _mapSeq=0;      // number of the newest load: an older one that answers later is dropped
function mapStale(){_mapGen++;_mapCover=null;_ownCache=null;}
function mapCovered(maxAge){
  const c=_mapCover;
  if(!c||!map||(window.pmOn&&pmOn())||c.pid!==(myProfileId||me?.id)||Date.now()-c.at>maxAge)return false;
  let b;try{b=map.getBounds();}catch(e){return false;} // the map is hidden
  const far=[[b.getNorth(),b.getEast()],[b.getNorth(),b.getWest()],[b.getSouth(),b.getEast()],[b.getSouth(),b.getWest()]];
  return haversineKm(c.lat,c.lng,userLat,userLng)+RADIUS_KM<=c.km&&far.every(p=>haversineKm(c.lat,c.lng,p[0],p[1])<=c.km);
}
function _bizInRing(){return _bizLoaded.filter(b=>b.scope==='city'||haversineKm(userLat,userLng,b.lat,b.lng)<=RADIUS_KM);}
// The map moved inside the loaded area: counts, lists and business pins follow, nothing is downloaded
function mapMoved(){
  _lastJobsLoad={lat:userLat,lng:userLng,r:RADIUS_KM};
  updateRadiusCounts();
  const biz=_bizInRing(),ids=l=>l.map(b=>b.id).join();
  if(ids(biz)!==ids(allBizListings)){allBizListings=biz;renderMapPins();}
}

// moved: the map moved out of the loaded area, nothing of mine changed: my own pins and applications may be a few minutes old
async function loadJobs(moved) {
  if (!sb) {
    const ltc=document.getElementById('list-tab-content');
    if(ltc)ltc.innerHTML=emptyState('🔌', 'No database connection', 'Check Supabase config');
    return;
  }

  if(window.pmOn&&pmOn())return pmmLoad(); // Pro mode has its own map (js/pro-map.js)

  const pid=myProfileId||me?.id;
  const ltc=document.getElementById('list-tab-content');
  if(_needHome||userLat==null||userLng==null){
    if(ltc)ltc.innerHTML=emptyState('📍','Set your home base','Pick your area to see nearby jobs and helpers');
    return;
  }
  if(ltc)ltc.innerHTML=spin();
  if(!moved)mapStale(); // something of mine may have changed
  const own=_ownCache&&_ownCache.pid===pid&&Date.now()-_ownCache.at<OWN_FRESH_MS?_ownCache:null;
  const _at={lat:userLat,lng:userLng},_gen=_mapGen,_seq=++_mapSeq;_mapCover=null;
  const _old=()=>_seq!==_mapSeq&&_gen!==_mapGen; // a newer load asked for my own things again

  // Show loading state in corner card
  const _countsEl=document.getElementById('map-counts');
  const _loadingEl=document.getElementById('map-counts-loading');
  const _dataEl=document.getElementById('map-counts-data');
  if(_loadingEl)_loadingEl.style.display='flex';
  if(_dataEl)_dataEl.style.display='none';

  // Helpers, business listings and jobs are independent: fetch in parallel (one round trip instead of three)
  const _hasLoc=!!(userLat&&userLng);
  if(_hasLoc)_lastJobsLoad={lat:userLat,lng:userLng,r:RADIUS_KM}; // for the small-pan skip in moveend
  // What the map loads: jobs AND helpers within 3× the ring radius (min 30 km) so pins fill the
  // whole screen. Counts and lists still use only the ring (updateRadiusCounts → sheetJobs / sheetHelpers).
  const mapLoadKm=Math.max(30,RADIUS_KM*3);
  const[{data:helpers,error:helpersErr},{data:bizData,error:bizErr},_jobsRes,_meRes,_prosRes,_myJobsRes]=await Promise.all([
    // helpers for map: nearby only, closest first (get_helpers_near), so the API's 1,000-row cap can't drop
    // nearby helpers. Self excluded server-side (own pin comes from _meRes below).
    sb.rpc('get_helpers_near',{
      user_lat:userLat,
      user_lng:userLng,
      radius_km:mapLoadKm,
      lim:MAP_HELPERS_LIM,
      exclude_user_id:pid||null
    }).select('id,name,rating,last_lat,last_lng,avatar_color,helper_categories,helper_rate,helper_rate_type,show_on_map,is_tester,distance_km'), // not helper_bio: only the profile shows it
    // business listings for map
    sb.rpc('get_business_listings',{
      user_lat:userLat,
      user_lng:userLng,
      radius_km:mapLoadKm // drawn inside the ring only: _bizInRing()
    }),
    // jobs: only when we have a location (same as before)
    _hasLoc?sb.rpc('get_open_jobs_near',{
      user_lat:userLat,
      user_lng:userLng,
      radius_km:mapLoadKm, // was RADIUS_KM (ring only): pins now fill the screen like helpers
      lim:MAP_JOBS_LIM,
      exclude_user_id:pid||null
    }).select('id,poster_id,title,price,category,lat,lng,address,status,doer_id,claimer_id,expires_at,location_verified,completed_at,created_at,show_on_map,url,distance_km,profiles'):Promise.resolve(null),
    // own helper row: the helpers query above excludes me (own pin)
    own?own.me:pid?myProfile('id,name,last_lat,last_lng,show_on_map,visible_on_map,helper_address,is_tester',pid):Promise.resolve({data:null}), // js/core-state.js
    // Pro listings + trades (same round trip)
    fetchPros(userLat,userLng,mapLoadKm),
    // own open jobs (29 Oct 2026): get_open_jobs_near excludes me; drawn on the map only (not in list/counts)
    own?own.jobs:pid?sb.from('tasks').select('id,poster_id,title,description,price,category,status,doer_id,claimer_id,expires_at,location_verified,completed_at,created_at,show_on_map,url,type').eq('poster_id',pid).in('status',window.ctFetch?['open','offered']:['open']).eq('show_on_map',true).limit(50).then(addTaskLocation):Promise.resolve({data:null})
  ]);
  if(window.pmOn&&pmOn())return; // Pro mode was turned on while this was loading
  if(_seq!==_mapSeq)return; // a newer load is on its way (or done): its answer counts
  const _mp=_meRes?.data;
  const _ownOk=!_meRes?.error&&!_myJobsRes?.error&&!_myJobsRes?.locError,_prosOk=!!_prosRes[1]&&!_prosRes.some(r=>r?.error);
  const _again=()=>{if(_gen===_mapGen){_mapCover=null;_ownCache=null;}}; // a part failed: the next move asks again
  if(!own&&pid&&_gen===_mapGen&&_ownOk)_ownCache={pid,at:Date.now(),me:_meRes,jobs:_myJobsRes};
  myIsTester=!!_mp?.is_tester; // test accounts (profiles.is_tester) are only shown to other test accounts
  allHelpers=(helpers||[]).filter(h=>!hiddenUserIds.has(h.id)&&(!h.is_tester||myIsTester));
  // own pin: same rule as other helpers' pins: active listing (not paused) with a location
  myHelperPin=(_mp&&_mp.visible_on_map&&_mp.show_on_map&&_mp.last_lat&&_mp.last_lng)?_mp:null;
  // private offers made TO me (js/contacts.js): only private_for can read them (RLS). Drawn like my own pins.
  if(pid&&!own&&window.ctFetch)sb.from('tasks').select(TASK_COLS).eq('private_for',pid).eq('status','offered').limit(20).then(addTaskLocation).then(({data,error,locError})=>{
    if(_old())return;
    if(error||locError)_again();
    offerPins=(data||[]).filter(j=>j.lat&&j.lng).map(j=>({...j,category:(j.category||'other').toLowerCase()}));
    if(offerPins.length)renderMapPins();
  },()=>{});
  myJobPins=(_myJobsRes?.data||[]).filter(j=>j.lat&&j.lng&&(!j.expires_at||Date.parse(j.expires_at)>Date.now())).map(j=>({...j,category:(j.category||'other').toLowerCase()}));
  _bizLoaded=bizData||[];allBizListings=_bizInRing();
  applyPros(_prosRes,pid); // after myIsTester is known

  // if no user location, show prompt
  if(!_hasLoc){
    if(ltc)ltc.innerHTML=emptyState('📍','Share your location','Tap the locate button on the map to see nearby jobs');
    const lbl=document.getElementById('list-sub');
    if(lbl)lbl.textContent='Enable location to browse jobs';
    return;
  }

  const{data,error}=_jobsRes;

  if(error){
    if(ltc)ltc.innerHTML=emptyState('😕','Error loading jobs',error.message);
    return;
  }

  allJobs=(data||[]).map(j=>({...j,category:(j.category||'other').toLowerCase()}));
  _jobText.forEach((v,k)=>{if(Date.now()-v.at>5*60*1000)_jobText.delete(k);}); // may have been edited since (js/list-view.js)
  const _end=(rows,lim)=>rows&&rows.length>=lim?+rows[rows.length-1].distance_km||0:mapLoadKm;
  // only when every request worked: otherwise the next small move loads again and brings the missing pins
  if(!helpersErr&&!bizErr&&_ownOk&&_prosOk&&_gen===_mapGen)_mapCover={..._at,pid,at:Date.now(),km:Math.min(_end(helpers,MAP_HELPERS_LIM),_end(data,MAP_JOBS_LIM))};
  updateRadiusCounts();
  if(sb&&me&&!own){
    // Only this user's pending applications (a short list) - no task_id=in.(...) list in the URL (log ingestion fix, 14 Nov 2026)
    const{data:apps,error:appsErr}=await sb.from('applications').select('task_id').eq('applicant_id',myProfileId||me.id).eq('status','pending');
    if(_old())return;
    if(appsErr)_again();
    else myAppliedTaskIds=new Set((apps||[]).map(a=>a.task_id));
  }
  renderListTabContent();
  renderMapPins();
}
