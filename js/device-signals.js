// YoodleTrust #11 · Device signals (29 Nov 2026). Own file, classic script; bump ?v= on every change.
// Saves a device ID + light fingerprint to public.device_signals (private; admins only) via log_device_signal():
//   • at every sign-in / sign-up on this device ('signin'), including after a sign-out on the same device,
//   • when the app opens or comes back to the screen and the last row is >24 h old ('daily'),
//   • when the device ID or time zone changes mid-session ('changed').
// Fire-and-forget: never awaited by sign-in, never shows anything, a failed call is only a console warning "[log]".
// Device ID = yAnonId() (js/analytics.js, localStorage 'yoodle_anon'), the same random browser ID landing_visits uses.
// In the app (iOS / Android): NO fingerprint hash (p_fp_hash = null). Apple never allows fingerprinting in apps, even for
// fraud prevention (App Review guideline 5.1.2(iii)); the app sends the device ID, time zone, language and screen only.
// After a failed call, no new try for an hour (localStorage 'yoodle_ds_retry'), so a broken function isn't called on every resume.
// Hooks (guarded, so the page works without this file):
//   showApp(), BEFORE startupChecks() → if(window.dsCheck)dsCheck();   (so a suspended member signing back in is logged too)
//   main.js onAuthStateChange, signed out → if(window.dsSignedOut)dsSignedOut();   (sync, no Supabase call)
(function(){
  const KEY='yoodle_ds';            // {u: user id, d: device id, tz, ts} of the last row sent from this device
  const RETRY='yoodle_ds_retry';    // time (ms) before which no new try is made, after a failed call
  const DAY=24*60*60*1000, HOUR=60*60*1000;
  let fp=null, busy=false;

  function saved(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}
  function isApp(){try{return !!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());}catch(e){return false;}}
  // 'ios' / 'android' in the app (log_device_signal must accept 'android' before an Android build ships), else 'pwa' / 'web'
  function platform(){
    try{
      if(isApp())return (window.Capacitor.getPlatform&&window.Capacitor.getPlatform())||'ios';
      if(window.navigator.standalone===true||window.matchMedia('(display-mode:standalone)').matches)return 'pwa';
    }catch(e){}
    return 'web';
  }
  function tz(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||null;}catch(e){return null;}}
  async function sha(str){
    try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
        return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);}
    catch(e){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16).padStart(8,'0').repeat(2);}
  }
  // GPU name from a throw-away WebGL context, released at once (iOS allows only a few contexts; the map needs its own).
  function gpu(){
    try{const c=document.createElement('canvas'),g=c.getContext('webgl');if(!g)return '';
        const x=g.getExtension('WEBGL_debug_renderer_info');const r=x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER);
        const l=g.getExtension('WEBGL_lose_context');if(l)l.loseContext();return String(r||'');}catch(e){return '';}
  }
  function canvasMark(){
    try{const c=document.createElement('canvas');c.width=200;c.height=40;const x=c.getContext('2d');
        x.textBaseline='top';x.font='16px Arial';x.fillStyle='#f60';x.fillRect(100,1,62,20);
        x.fillStyle='#069';x.fillText('Yoodle,neighbours 🏡',2,15);return c.toDataURL();}catch(e){return '';}
  }
  // Computed once per page load, only when a row is due (so start-up isn't slowed for everyone).
  async function fingerprint(){
    if(fp)return fp;
    const s=window.screen||{}, dpr=window.devicePixelRatio||1;
    const scr=(s.width||0)+'x'+(s.height||0)+'@'+Math.round(dpr*100)/100;
    if(isApp()){fp={hash:null,screen:scr};return fp;}   // no canvas / graphics card hash in the app (Apple 5.1.2(iii))
    const parts=[tz(),(navigator.languages||[navigator.language]).join(','),scr,s.colorDepth||'',
                 navigator.hardwareConcurrency||'',navigator.platform||'',gpu(),await sha(canvasMark())];
    fp={hash:await sha(parts.join('|')),screen:scr};
    return fp;
  }

  function pause(){try{localStorage.setItem(RETRY,String(Date.now()+HOUR));}catch(e){}}

  window.dsCheck=function(){
    try{
      if(busy||typeof sb==='undefined'||!sb||typeof me==='undefined'||!me)return;
      const dev=(typeof yAnonId==='function'?yAnonId():null), z=tz(), last=saved();
      let reason=null;
      if(!last||last.u!==me.id)reason='signin';
      else if(last.d!==dev||last.tz!==z)reason='changed';
      else if(Date.now()-(last.ts||0)>DAY)reason='daily';
      if(!reason)return;
      try{if(Date.now()<Number(localStorage.getItem(RETRY)||0))return;}catch(e){}
      busy=true;
      const uid=me.id;
      setTimeout(async()=>{   // off the start-up path; never inside onAuthStateChange
        try{
          const f=await fingerprint();
          const r=await sb.rpc('log_device_signal',{p_device_id:dev,p_fp_hash:f.hash,p_time_zone:z,
            p_tz_offset:-new Date().getTimezoneOffset(),p_language:navigator.language||null,
            p_screen:f.screen,p_platform:platform(),p_reason:reason});
          if(r&&r.error){console.warn('[log] log_device_signal: '+r.error.message);pause();}
          else{try{localStorage.removeItem(RETRY);}catch(e){}
            if(me&&me.id===uid){try{localStorage.setItem(KEY,JSON.stringify({u:uid,d:dev,tz:z,ts:Date.now()}));}catch(e){}}}
        }catch(e){console.warn('[log] log_device_signal: '+(e&&e.message||e));pause();}
        finally{busy=false;}
      },1500);
    }catch(e){busy=false;}
  };

  // Signed out (button or expired session): the next sign-in on this device counts as 'signin'. Keeps the device ID.
  window.dsSignedOut=function(){try{const l=saved();if(l){l.u=null;localStorage.setItem(KEY,JSON.stringify(l));}}catch(e){}};

  // App back on screen (iOS app resume, tab return): only does work if a row is due.
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')window.dsCheck();});
})();
