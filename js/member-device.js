// Which kind of device a member uses Yoodle on (11 Dec 2026), so admins can send a notification to Apple or Android users.
// Own file, classic script; bump ?v= on every change.
// Saves the device kind to public.member_devices via member_device_seen() (migration 20261211_001):
//   device  'ios' (iPhone, iPad) · 'android' · 'mac' · 'windows' · 'other'
//   surface 'app' (iOS / Android app) · 'pwa' (website added to the home screen) · 'web' (browser)
// At most once a day per member and device kind (localStorage 'yoodle_md'), at start-up and when the app comes back
// to the screen. Nothing else is sent: no device ID, no fingerprint. Separate from js/device-signals.js on purpose:
// that one is for fraud prevention only (privacy policy section 1).
// Fire-and-forget: never awaited, never shows anything, a failed call is only a console warning "[log]",
// and no new try for an hour after a failure (localStorage 'yoodle_md_retry').
// Hook (guarded): showApp() in js/session.js → if(window.mdCheck)mdCheck();
(function(){
  const KEY='yoodle_md', RETRY='yoodle_md_retry';
  const DAY=24*60*60*1000, HOUR=60*60*1000;
  let busy=false;

  function kind(){
    let device='other', surface='web';
    try{
      const C=window.Capacitor;
      if(C&&C.isNativePlatform&&C.isNativePlatform()){
        return {device:(C.getPlatform&&C.getPlatform())==='android'?'android':'ios', surface:'app'};
      }
      if(window.navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches)surface='pwa';
      const ua=navigator.userAgent||'';
      // iPadOS Safari says "Macintosh" by default; a Mac has no touch screen, an iPad does.
      if(/iPhone|iPad|iPod/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1))device='ios';
      else if(/Android/i.test(ua))device='android';
      else if(/Macintosh|Mac OS X/i.test(ua))device='mac';
      else if(/Windows/i.test(ua))device='windows';
    }catch(e){}
    return {device, surface};
  }
  function saved(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}

  window.mdCheck=function(){
    try{
      if(busy||typeof sb==='undefined'||!sb||typeof me==='undefined'||!me)return;
      const k=kind(), tag=k.device+'|'+k.surface, last=saved();
      if(last&&last.u===me.id&&last.k===tag&&Date.now()-(last.ts||0)<DAY)return;
      try{if(Date.now()<Number(localStorage.getItem(RETRY)||0))return;}catch(e){}
      busy=true;
      const uid=me.id;
      setTimeout(async()=>{   // off the start-up path
        try{
          const r=await sb.rpc('member_device_seen',{p_device:k.device,p_surface:k.surface});
          if(r&&r.error){console.warn('[log] member_device_seen: '+r.error.message);try{localStorage.setItem(RETRY,String(Date.now()+HOUR));}catch(e){}}
          else{try{localStorage.removeItem(RETRY);localStorage.setItem(KEY,JSON.stringify({u:uid,k:tag,ts:Date.now()}));}catch(e){}}
        }catch(e){console.warn('[log] member_device_seen: '+(e&&e.message||e));try{localStorage.setItem(RETRY,String(Date.now()+HOUR));}catch(e2){}}
        finally{busy=false;}
      },2500);
    }catch(e){busy=false;}
  };

  // App back on screen / tab return: only does work if a day has passed.
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')window.mdCheck();});
})();
