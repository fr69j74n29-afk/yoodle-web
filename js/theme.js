// Light / dark theme (also switches the map style).
// Part of the app's main code (split out of index.html, 25 Nov 2026). Classic script, same global scope as the
// other js/ files: see js/README.md for the load order and how to add code.

/* ── THEMES ── */
const THEMES=['sage-light','sage-dark']; // 'classic' retired: saved value migrates to sage-dark via fallback below
function setTheme(name,keep=true){
  if(!THEMES.includes(name))name='sage-dark';
  document.body.classList.remove(...THEMES.map(t=>'theme-'+t));
  if(name!=='sage-light')document.body.classList.add('theme-'+name);
  if(keep)localStorage.setItem('yoodle-theme',name); // keep=false: following the phone's setting, nothing saved
  THEMES.forEach(t=>{
    const el=document.getElementById('t-'+t);
    if(el)el.classList.toggle('active',t===name);
  });
  _refreshBaseStyle();
  _syncStatusBar(name);
}
// App only (5 Dec 2026): iOS draws the clock and battery in the PHONE's light/dark colour, not Yoodle's, so a phone in
// dark mode with Yoodle in light (or the reverse) showed them invisible. @capacitor/status-bar sets them to match.
// 'DARK' = light text for a dark background. Builds before the plugin (TestFlight 9 and older) don't have it: no-op.
function _syncStatusBar(name){
  try{
    const SB=typeof IS_NATIVE!=='undefined'&&IS_NATIVE&&window.Capacitor.Plugins&&window.Capacitor.Plugins.StatusBar;
    if(SB)SB.setStyle({style:name==='sage-dark'||document.body.classList.contains('pro-mode')?'DARK':'LIGHT'}).catch(()=>{});
  }catch(e){}
}
function toggleTheme(){
  setTheme(document.body.classList.contains('theme-sage-dark')?'sage-light':'sage-dark');
}
function initTheme(){
  const saved=localStorage.getItem('yoodle-theme');
  /* migrate old dark mode pref */
  if(!saved){
    const oldDark=localStorage.getItem('yoodle-dark');
    if(oldDark==='0') setTheme('sage-light');
    else if(oldDark) setTheme('sage-dark');
    else _followPhoneTheme(); // 30 Nov 2026 (Roman): no choice yet → follow the phone's light/dark setting
    return;
  }
  setTheme(saved);
}

// No saved choice: use the phone/computer setting, and follow it if it changes. Not saved, so the first tap on
// the sun/moon button (toggleTheme → setTheme) becomes the person's choice and is kept from then on.
function _followPhoneTheme(){
  const mq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)');
  const apply=()=>{if(!localStorage.getItem('yoodle-theme'))setTheme(mq&&mq.matches?'sage-dark':'sage-light',false);};
  apply();
  try{mq&&mq.addEventListener('change',apply);}catch(e){}
}

try{initTheme();}catch(e){}
