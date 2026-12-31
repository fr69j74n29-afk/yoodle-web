// List view, filters, radius sheet, helper cards, list tabs.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

function mapFilterCat(el,cat){document.querySelectorAll('.map-cat').forEach(c=>c.classList.remove('active'));el.classList.add('active');mapCatFilter=cat;}
function listFilterCat(el,cat){document.querySelectorAll('.cat-chip').forEach(c=>c.classList.remove('active'));el.classList.add('active');listCatFilter=cat;renderListGrid(allJobs);}

function openRadiusSheet(){
  openOv('radius-sheet');
  renderSheetContent();
}

function switchSheetTab(tab){
  sheetTab=tab;listReset();
  const jobBtn=document.getElementById('sheet-tab-jobs');
  const helperBtn=document.getElementById('sheet-tab-helpers');
  if(tab==='jobs'){
    jobBtn.style.background='#000';jobBtn.style.color='#fff';jobBtn.style.border='1.5px solid var(--lime)';
    helperBtn.style.background='transparent';helperBtn.style.color='var(--muted)';helperBtn.style.border='1.5px solid transparent';
  } else {
    helperBtn.style.background='#000';helperBtn.style.color='#fff';helperBtn.style.border='1.5px solid var(--lime)';
    jobBtn.style.background='transparent';jobBtn.style.color='var(--muted)';jobBtn.style.border='1.5px solid transparent';
  }
  renderSheetContent();
}

function renderSheetContent(){
  const el=document.getElementById('sheet-content');
  if(sheetTab==='jobs'){
    if(!sheetJobs.length){el.innerHTML=emptyState('🌱','No jobs in this area','Try expanding the radius');return;}
    el.innerHTML=`<div class="jobs-grid" style="padding-top:4px">${listPage('sheetJobs',sheetJobs).map(j=>listCard(j,j.profiles)).join('')}${listMoreBtn('sheetJobs',sheetJobs,'renderSheetContent')}</div>`;
    jobTextFill(el);
  } else {
    if(!sheetHelpers.length){el.innerHTML=emptyState('💪','No helpers visible nearby','Helpers can enable visibility in their profile');return;}
    el.innerHTML=`<div style="display:flex;flex-direction:column;gap:10px;padding-top:4px">${listPage('sheetHelpers',sheetHelpers).map(helperCard).join('')}${listMoreBtn('sheetHelpers',sheetHelpers,'renderSheetContent')}</div>`;
  }
}
// Helper list card (map sheet + helper stack sheet).
function helperCard(h){
      const name=h.name||'Helper';
      const rating=h.rating?`★ ${h.rating}`:'New';
      const cats=(h.helper_categories||[]).slice(0,4).map(c=>`<span style="font-size:11.5px;font-weight:800;color:var(--purple);background:rgba(92,138,106,.08);border:1px solid rgba(92,138,106,.18);border-radius:100px;padding:2px 8px;white-space:nowrap">${esc(c)}</span>`).join('');
      const rateLabel=rateText(h.helper_rate_type,h.helper_rate,true);
      return `<div class="list-tile" onclick="logTap('helper','${h.id}','card');openOtherProfile('${h.id}')" style="background:var(--surface);border-radius:var(--radius-sm);padding:14px 16px;border:1.5px solid var(--border);display:flex;flex-direction:column;gap:8px;cursor:pointer">
        <div style="display:flex;align-items:center;gap:12px">
          ${avatarCircle(name,h.avatar_color,'28px','12px')}
          <div style="min-width:0;flex:1">
            <div style="font-size:15px;font-weight:800">${esc(name)}${idvChip(h.id,true)}${rtwChip(h.id)}${window.svIn?svIn(h.id):''}</div>
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:13.5px;color:var(--yellow);font-weight:800">${rating}</span>
              <span style="font-size:13.5px;color:var(--lime);font-weight:800">${rateLabel}</span>
            </div>
          </div>
          <div style="font-size:13.5px;color:var(--muted);font-weight:800;flex-shrink:0">View ›</div>
        </div>
        ${cats?`<div style="display:flex;flex-wrap:wrap;gap:4px">${cats}</div>`:''}
        ${window.hsvcCardLine?hsvcCardLine(h.id):''}
      </div>`;
}

// ── Long lists: 20 at a time, then "Load more" (30 Dec 2026) ──
const LIST_STEP=20;
const listShown={}; // how many each list shows; back to 20 when the map moves or the tab or filter changes
function listReset(){Object.keys(listShown).forEach(k=>delete listShown[k]);}
function listPage(k,rows){return rows.slice(0,listShown[k]||LIST_STEP);}
function listMoreBtn(k,rows,redraw){
  const left=rows.length-(listShown[k]||LIST_STEP);
  return left>0?`<button type="button" class="list-more" onclick="listMore('${k}',${redraw})">Load more (${left} left)</button>`:'';
}
function listMore(k,redraw){listShown[k]=(listShown[k]||LIST_STEP)+LIST_STEP;redraw();}

// Job texts: the map's jobs come without them (js/map-data.js). Fetched for the cards on screen, and by openJob().
const _jobText=new Map(); // job id → {text,at}
function jobText(j){return j.description!==undefined?j.description||'':_jobText.get(j.id)?.text;}
async function jobTextLoad(ids){
  ids=ids.filter(id=>!(Date.now()-_jobText.get(id)?.at<5*60*1000));
  for(let i=0;i<ids.length;i+=40){ // short request addresses
    const{data,error}=await sb.from('tasks').select('id,description').in('id',ids.slice(i,i+40));
    if(error){console.warn('job texts',error.message);return;}
    data.forEach(r=>_jobText.set(r.id,{text:r.description||'',at:Date.now()}));
  }
}
async function jobTextFill(el){
  if(!sb||!el||!el.getClientRects().length)return; // not on screen: nothing to download
  const ids=[...el.querySelectorAll('.lc-desc[data-jd]')].map(d=>d.dataset.jd);if(!ids.length)return;
  await jobTextLoad(ids);
  document.querySelectorAll('.lc-desc[data-jd]').forEach(d=>{const t=_jobText.get(d.dataset.jd);if(t){d.textContent=t.text;d.removeAttribute('data-jd');}});
}

let listTab='jobs';

function switchListTab(tab){
  listTab=tab;listReset();
  const jobBtn=document.getElementById('list-tab-jobs');
  const helpBtn=document.getElementById('list-tab-helpers');
  if(!jobBtn)return;
  if(tab==='jobs'){
    jobBtn.style.background='#000';jobBtn.style.color='#fff';jobBtn.style.border='1.5px solid var(--lime)';
    helpBtn.style.background='transparent';helpBtn.style.color='var(--muted)';helpBtn.style.border='1.5px solid transparent';
  } else {
    helpBtn.style.background='#000';helpBtn.style.color='#fff';helpBtn.style.border='1.5px solid var(--lime)';
    jobBtn.style.background='transparent';jobBtn.style.color='var(--muted)';jobBtn.style.border='1.5px solid transparent';
  }
  renderListTabContent();
}

function renderListTabContent(){
  const el=document.getElementById('list-tab-content');
  if(!el)return;
  // update header label
  const lbl=document.getElementById('list-sub');
  if(lbl)lbl.textContent=`Within ${RADIUS_KM} km · map area`;
  // update counts
  const jc=document.getElementById('list-jobs-count');
  const hc=document.getElementById('list-helpers-count');
  // Find-a-helper filter applies to the Helpers tab too
  const listHelpers=hsCat?sheetHelpers.filter(hsMatch):sheetHelpers.slice();
  // ⚡ Available now first (ready today, then tomorrow), rest keep their order (stable sort) (5 Nov 2026)
  const _rk=h=>{const r=readyOf(h.id);return r==='today'?0:r==='tomorrow'?1:2;};
  listHelpers.sort((a,b)=>_rk(a)-_rk(b));
  if(jc)jc.textContent=sheetJobs.length;
  // Find-a-PRO filter: the Help tab lists only pros of that trade (whole map, closest first)
  const listPros=psTrade?psList():null;
  if(listPros){const oLat=gpsLat||userLat,oLng=gpsLng||userLng;listPros.sort((a,b)=>(!!b.listed_first-!!a.listed_first)||(oLat&&oLng?haversineKm(oLat,oLng,a.lat,a.lng)-haversineKm(oLat,oLng,b.lat,b.lng):0));}  // paid (listed_first) first, then closest (30 Oct 2026)
  if(hc)hc.textContent=listPros?listPros.length:listHelpers.length;

  if(listTab==='jobs'){
    if(!sheetJobs.length){el.innerHTML=emptyState('🌱','No jobs in this area','Move the map or try a larger radius');return;}
    el.innerHTML=`<div class="jobs-grid" style="padding-top:0;gap:10px">${listPage('jobs',sheetJobs).map(j=>listCard(j,j.profiles)).join('')}${listMoreBtn('jobs',sheetJobs,'renderListTabContent')}</div>`; // same spacing as the Helpers tab (.jobs-grid's 16px top is for Activity)
    jobTextFill(el);
  } else if(listPros){
    el.innerHTML=listPros.length
      ?`<div style="display:flex;flex-direction:column;gap:10px">${listPros.map(proListCard).join('')}</div>`
      :emptyState('🔧',psTrade===PS_ALL?'No pros yet':`No ${esc(proTrade(psTrade).label)} pros yet`,'Tap ✕ on the filter to see helpers again');
  } else {
    if(!listHelpers.length){
      el.innerHTML=hsCat
        ?emptyState('🔍',FS_READY[hsCat]?`No standby helpers for ${hsCat==='ready:today'?'today':'tomorrow'} nearby`:`No ${esc(hsName(hsCat))} helpers nearby`,'Tap ✕ to see all helpers, or try a larger radius')
        :emptyState('💪','No helpers nearby','Helpers can enable visibility in their profile');
      return;
    }
    el.innerHTML=`<div style="display:flex;flex-direction:column;gap:10px">${listPage('helpers',listHelpers).map(h=>{
      const name=h.name||'Helper';
      const rating=h.rating?`★ ${h.rating}`:'New';
      // Find-a-helper on: matching category first + amber, so it's never cut off by the 4-tag limit
      const _hc=(h.helper_categories||[]).slice();
      if(hsCat){const mi=_hc.findIndex(c=>ysKey(c)===hsCat);if(mi>0)_hc.unshift(_hc.splice(mi,1)[0]);}
      const cats=_hc.slice(0,4).map(c=>hsCat&&ysKey(c)===hsCat
        ?`<span style="font-size:11.5px;font-weight:800;color:var(--purple);background:rgba(92,138,106,.08);border:1px solid rgba(92,138,106,.18);border-radius:100px;padding:2px 8px;white-space:nowrap;color:#fff;background:#F59E0B;border-color:#F59E0B">${esc(c)}</span>`
        :`<span style="font-size:11.5px;font-weight:800;color:var(--purple);background:rgba(92,138,106,.08);border:1px solid rgba(92,138,106,.18);border-radius:100px;padding:2px 8px;white-space:nowrap">${esc(c)}</span>`).join('');
      const rateLabel=rateText(h.helper_rate_type,h.helper_rate,true);
      let distLabel='';
      if(gpsLat&&gpsLng&&h.last_lat&&h.last_lng){const d=haversineKm(gpsLat,gpsLng,h.last_lat,h.last_lng);distLabel=d<=1?'Less than 1 km away':`${d.toFixed(1)} km away`;}
      return `<div class="list-tile" onclick="logTap('helper','${h.id}','card');openOtherProfile('${h.id}')" style="background:var(--surface);border-radius:var(--radius-sm);padding:14px 16px;border:1.5px solid var(--border);display:flex;flex-direction:column;gap:8px;cursor:pointer">
        <div style="display:flex;align-items:center;gap:12px">
          ${avatarCircle(name,h.avatar_color,'28px','12px')}
          <div style="min-width:0;flex:1">
            <div style="font-size:15px;font-weight:800">${esc(name)}${idvChip(h.id,true)}${rtwChip(h.id)}${window.svIn?svIn(h.id):''}</div>
            <div style="display:flex;align-items:center;gap:8px">
              <span style="font-size:13.5px;color:var(--yellow);font-weight:800">${rating}</span>
              <span style="font-size:13.5px;color:var(--lime);font-weight:800">${rateLabel}</span>
            </div>
          </div>
          <div style="font-size:13.5px;color:var(--muted);font-weight:800;flex-shrink:0">View ›</div>
        </div>
        ${cats?`<div style="display:flex;flex-wrap:wrap;gap:4px">${cats}</div>`:''}
        ${window.hsvcCardLine?hsvcCardLine(h.id):''}
        ${distLabel?`<div style="font-size:12.5px;color:var(--muted);font-weight:700">${esc(distLabel)}</div>`:''}
      </div>`;
    }).join('')}${listMoreBtn('helpers',listHelpers,'renderListTabContent')}</div>`;
  }
}

function renderListGrid(jobs){
  renderListTabContent(); // list = jobs inside the ring only (updateRadiusCounts); an empty ring shows "No jobs in this area"
}

let _opParentModal=null;

function closeOtherProfile(){
  closeOv('op-modal');
  if(_opParentModal){
    _opParentModal.classList.add('open');
    _opParentModal=null;
  }
}
