// Small shared UI helpers: overlays, toast, escaping, links, avatars, times, distance.
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

function haversineKm(lat1,lng1,lat2,lng2){
  const R=6371,dLat=(lat2-lat1)*Math.PI/180,dLng=(lng2-lng1)*Math.PI/180;
  const a=Math.sin(dLat/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

function openOv(id){document.getElementById(id)?.classList.add('open');}
function closeOv(id){document.getElementById(id)?.classList.remove('open');}
function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800);}
function spin(){return'<div class="loading"><div class="spinner"></div></div>';}
// A helper's rate, the same everywhere (26 Dec 2026, Roman). Volunteer only when they chose it. 'free' was the old form's starting point, so it
// reads "Ask for price", like a missing price; older apps can still save it.
function rateText(type,rate,short){
  if(type==='volunteer')return'Volunteer';
  if(type==='ask'||type==='free'||!(+rate>0))return'Ask for price';
  return `$${rate}`+(type==='hourly'?(short?'/hr':' / hour'):type==='daily'?(short?'/day':' / day'):short?' flat':' flat rate');
}
// A help request is saved as "Help request to Dana" (js/contact.js). Dana herself reads "Help request from Mike" (Roman, 26 Dec 2026).
// Team requests keep the team's name for everyone. poster: who sent it, other: the name of the person I'm talking to.
function askTitle(title,poster,other){
  const m=/^(Help|Job) request to ./.exec(title||'');
  return m&&other&&me&&poster!==me.id&&poster!==myProfileId?`${m[1]} request from ${other}`:title;
}
// Long text (26 Dec 2026, Roman): n lines, then "More". The button is only there when something is cut off. The text goes in with textContent
// before this is called; in a card that isn't open yet, the observer looks again as soon as it is. Styles: .clip in index.html.
function clipText(el,n){
  let b=el.nextElementSibling;
  if(!b||!b.classList.contains('clip-b')){
    b=document.createElement('button');b.type='button';b.className='clip-b';el.after(b);
    b.onclick=()=>{const o=el.classList.toggle('open');b.textContent=o?'Less':'More';b.setAttribute('aria-expanded',String(o));if(!o)el.scrollIntoView({block:'nearest'});};
    el._fit=()=>{if(!el.classList.contains('open'))b.hidden=el.scrollHeight<=el.clientHeight+1;};
    if(window.ResizeObserver)new ResizeObserver(el._fit).observe(el);
  }
  el.classList.add('clip');el.classList.remove('open');el.style.setProperty('--n',n);
  b.textContent='More';b.setAttribute('aria-expanded','false');el._fit();
}
function emptyState(ico,t,d){return`<div class="empty"><div class="empty-ico">${ico}</div><div class="empty-t">${t}</div><div class="empty-d">${d}</div></div>`;}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
// For a value inside a quoted JS string in an inline handler: onclick="f('${escJs(name)}')". esc() alone isn't enough there (O'Brien ends the string).
function escJs(s){return esc(String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r?\n/g,'\\n'));}
// Member chat (6 Dec 2026): only yoodle.ca links are tappable; other links stay plain text.
// New messages with outside links are refused when sent (guard_message); this covers older ones.
// Same rule as public.has_outside_link() (migration 20261206_001): punctuation right after a link is ignored.
function isYoodleUrl(u){u=u.replace(/[.,;:!?)\]}'"]+$/,'');try{const h=new URL(/^www\./i.test(u)?'https://'+u:u).hostname.toLowerCase();return h==='yoodle.ca'||h.endsWith('.yoodle.ca');}catch(e){return false;}}
function linkifyYoodle(s){return linkify(s).replace(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g,(a,href,txt)=>isYoodleUrl(href.replace(/&amp;/g,'&'))?a:txt);}
// An object for a single-quoted inline handler: onclick='openJob(${jsonAttr(j)})'. & first, so text like &quot; stays text.
function jsonAttr(o){return JSON.stringify(o).replace(/&/g,'&amp;').replace(/'/g,'&#39;').replace(/</g,'&lt;');}
// Plain (unescaped) text: does it have a link (http://, https://, www.) to anywhere but yoodle.ca?
function hasOutsideLink(s){return(String(s||'').match(/(https?:\/\/|www\.)[^\s<>"]*/gi)||[]).some(u=>!isYoodleUrl(u));}
function linkify(s){return s.replace(/(https?:\/\/[^\s<&]+(?:&amp;[^\s<&]+)*|www\.[^\s<&]+(?:&amp;[^\s<&]+)*)/gi,function(url){const href=url.startsWith('www.')?'https://'+url:url;return'<a href="'+href+'" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;word-break:break-all">'+url+'</a>';});}
// The account's own picture as an <img>, or '' if there's none. The address comes from account data that a member can change,
// so only https addresses, always escaped.
function avatarImg(url){
  if(typeof url!=='string'||!/^https:\/\//i.test(url))return '';
  return `<img src="${esc(url)}" alt="" style="width:100%;height:100%;object-fit:cover">`;
}
// Avatar standard: black fill, white border, white initial: everywhere except map pins.
// Signature unchanged for call-site compatibility; color/border params are intentionally ignored.
function avatarCircle(name,color,size='36px',fontSize='14px',border=true,bg='#5C8A6A'){
  const initial=((name||'?')[0]).toUpperCase();
  return`<div style="width:${size};height:${size};border-radius:50%;background:${bg};border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${fontSize};color:#fff;flex-shrink:0;font-family:'Nunito',sans-serif">${esc(initial)}</div>`;
}
function timeAgo(d){const m=Math.floor((Date.now()-new Date(d).getTime())/60000);if(m<1)return'just now';if(m<60)return m+'m ago';const h=Math.floor(m/60);if(h<24)return h+'h ago';return Math.floor(h/24)+'d ago';}
