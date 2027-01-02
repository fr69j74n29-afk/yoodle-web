// Native app only (Capacitor iOS/Android, capacitor-build.md §2.7 in the private yoodle-docs repo). Does nothing on the website.
// Reads https://yoodle.ca/app-version.json on start and on resume (at most every 10 min) and uses it for two things:
//
// 1. App version check (Roman, note 1 §3 / note 2 §B), against the installed app build (App Store / Play version):
//    below "min"    → full-screen "Update required" with one button to the store. For native changes old builds can't do
//                     without (plugins, permissions), or a database change old code would break on. Web-only changes
//                     never need it: live updates (2.) deliver them.
//    below "latest" → a "New version available" banner. × closes it until the app is opened again:
//                     it comes back every time, until the phone has the new version (Rhea, 1 Jan 2027).
//                     "latest_ios" / "latest_android" (30 Dec 2026): the version each store really has; used instead of "latest".
//                     Apps from before that only read "latest": keep it at the LOWER of the two, or phones on the other store
//                     are told about an update that isn't there (Android, 28-30 Dec 2026).
//                     "min_ios" / "min_android" (31 Dec 2026, Roman): the same for "min". Never forced to a version that phone's own
//                     store doesn't have: a minimum above latest_ios / latest_android (or with no latest at all) is ignored.
//                     So raise latest_<store> only once that version can really be downloaded there.
//                     Text for Android: "message_android" ("message" names the App Store).
//    "store": { "ios": "https://apps.apple.com/app/id…", "android": "…" } is where the button goes. Set it before raising min.
//    A "min" above "latest" is treated as a typo and ignored, so one wrong digit can't lock everyone out.
//    below "min_build" (iOS, before launch: 2 Dec 2026) → the same full screen, but for TestFlight builds: every
//                     TestFlight build is version 1.0, so "min" can't tell them apart. min_build is compared with the
//                     build number (the iOS TestFlight run, e.g. "6.1", shown in App Store Connect → TestFlight) and the
//                     button opens the TestFlight app ("store": {"testflight": …}, default itms-beta://) to tap Update.
//                     Remove min_build once the app is in the App Store: store builds would be sent to TestFlight.
//
// 2. Self-hosted live updates: the free @capgo/capacitor-updater plugin in manual mode (capacitor.config.json autoUpdate
//    "off"), no Capgo account. "bundle" (version / url / checksum / min_native) names the current web bundle, a GitHub
//    Release asset made by .github/workflows/app-bundle.yml. If it differs from the one running: download it (the plugin
//    verifies the sha256 checksum) → next(): the phone switches to it the next time the app goes to the background.
//    The new bundle must call notifyAppReady() (below) within 10 s or the plugin rolls back to the previous one; that
//    version is then remembered as failed and not downloaded again.
//    While an update waits, a "Yoodle has been updated" bar offers Refresh = switch now (30 Dec 2026, Rhea). Never by itself, and
//    not while the member is in the middle of something (auBusy). Not now = the bar goes, and the update starts as it always
//    did: when the app goes to the background, so the next time it's opened.
//    Rollback for everyone: point app-version.json back at an older bundle; phones switch to whatever the file names.
//    One bundle per app version (5 Dec 2026): "bundles": { "1.0": {…}, "1.1": {…} } (key = app version major.minor).
//    A phone uses the entry for its own app version, else "bundle". Without this, the first native change after launch
//    (new app version 1.1, bundles with min_native 1.1) would leave 1.0 phones with no live updates at all, and the only
//    way to fix a bug for them would be "Update required". Keep "bundle" while there's only one app version.
//
// Test phones: tap "App version" at the bottom of Settings 7 times to use /staging/app-version.json instead.
// Only for admins (admin_users, as admin.html checks) and test accounts (profiles.is_tester), 5 Dec 2026: for anyone
// else it does nothing, so App Store users have no hidden way to load other code (App Review guideline 2.3.1).
// Switching back to normal updates always works.
// Plain script (the site has no bundler), so plugins come from window.Capacitor.Plugins, not imports.
var AU = { on: false, plugin: null, busy: false, lastCheck: 0, blocked: false, testflight: false, taps: 0, tapTimer: null, ready: null, readyTimer: null, readyClosed: '', bannerClosed: false };
var AU_EVERY_MS = 10 * 60 * 1000; // resume checks: at most every 10 minutes (Supabase isn't involved, but keep it light)

(function () {
  var C = window.Capacitor;
  if (!(C && C.isNativePlatform && C.isNativePlatform())) return;
  AU.on = true;
  var P = C.Plugins || {};
  var U = P.CapacitorUpdater;
  if (P.App) P.App.addListener('resume', function () { auBannerBack(); auCheck(false); });
  // Android back button (21 Dec 2026): with a listener, Android no longer closes the app on its own (iOS has no back button)
  if (P.App && C.getPlatform && C.getPlatform() === 'android') P.App.addListener('backButton', function () { nativeBack(P.App); });
  if (!U) { auCheck(true); return; }
  AU.plugin = U;
  // First, before anything else can fail: this bundle started fine, keep it.
  U.notifyAppReady().catch(function () {});
  // A bundle that rolled back since the last start: never offer that version again (the plugin deletes failed bundles,
  // so without this the same broken bundle would be downloaded and tried on every check).
  if (U.getFailedUpdate) U.getFailedUpdate().then(function (f) {
    var v = f && f.bundle && f.bundle.version;
    if (v) { auFailedAdd(v); console.warn('Live update ' + v + ' failed to start and was rolled back'); }
  }).catch(function () {}).then(function () { auCheck(true); });
  else auCheck(true);
  auShowVersion();
})();

// ---- Android back button: close the top sheet, else go back to the map, else leave the app (to the background) ----
// Sheets are the ones closeAllMemberOverlays() (js/session.js) knows. Those with clean-up of their own use their close
// function (the chat stops Yoodi / support / contact state, another member's profile reopens the chat it came from).
// Required screens (Update required, Terms, suspended, choose your area) are never closed by Back: the app goes to the
// background instead, as it would from the map.
var NB_SHEETS = '.modal-ov.open,.hs-ov.open,.op-ov.open,.del-ov.open,.live-ov.open,.ref-modal.open,.loc-suggestions.open';
var NB_CLOSE = {
  'chat-modal': function () { if (typeof closeChat === 'function') closeChat(); else closeOv('chat-modal'); },
  'op-modal': function () { if (typeof closeOtherProfile === 'function') closeOtherProfile(); else closeOv('op-modal'); },
  'cf-sheet': function () { if (typeof cfClose === 'function') cfClose(); else closeOv('cf-sheet'); },
  'report-modal': function () { if (typeof closeReport === 'function') closeReport(); else closeOv('report-modal'); },
  // Connect / contacts card (js/contacts.js, js/connect.js): same as tapping outside it. cnDismiss() forgets a declined
  // invitation, or it comes back at the next start.
  'ct-sheet': function () { closeOv('ct-sheet'); if (typeof cnDismiss === 'function') cnDismiss(); }
};
function nbShown(id) { var el = document.getElementById(id); return !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none'; }
function nativeBack(App) {
  try {
    var leave = function () { if (App.minimizeApp) App.minimizeApp(); else App.exitApp(); };
    // 1. Screens the member has to deal with: Back doesn't skip them
    if (AU.blocked || ['terms-gate', 'suspended-gate', 'home-gate'].some(nbShown)) return leave();
    // Invitation page for signed-out visitors (js/connect.js): a full page above everything, not a sheet
    if (document.getElementById('cn-invite') && typeof cnGuestClose === 'function') { cnGuestClose(); return; }
    // Full-screen chat photo (js/chat-photos.js, z-index 20000, above the chat): close only the photo, not the chat under it
    if (document.getElementById('cp-full') && typeof cpFullClose === 'function') { cpFullClose(); return; }
    // The choices of the View button (js/navigation.js)
    if (document.getElementById('bm-menu') && typeof bmClose === 'function') { bmClose(); return; }
    // Message menu (js/message-menu.js): only the menu, not the chat under it
    if (document.getElementById('mm') && typeof mmClose === 'function') { mmClose(); return; }
    // Prompts made on the fly (no .open class): push notifications, street address, paused listing. Back = tapping
    // outside them; if a prompt has no outside tap, it's just removed (as closeAllMemberOverlays does).
    var ask = ['push-ask', 'hp-area-ask', 'hsvc-resume'].map(function (id) { return document.getElementById(id); }).filter(Boolean).pop();
    if (ask) { ask.click(); if (ask.isConnected) ask.remove(); return; }
    // 2. The top open sheet: highest z-index, then the last one in the page
    var open = Array.prototype.slice.call(document.querySelectorAll(NB_SHEETS));
    if (open.length) {
      var top = open.reduce(function (a, b) {
        var za = parseInt(getComputedStyle(a).zIndex, 10) || 0, zb = parseInt(getComputedStyle(b).zIndex, 10) || 0;
        return zb >= za ? b : a;
      });
      if (NB_CLOSE[top.id]) NB_CLOSE[top.id](); else top.classList.remove('open');
      return;
    }
    // 3. Signed out (landing page): the sign-in sheet, then the guest job form
    if (document.getElementById('ga-sheet') && document.getElementById('ga-sheet').classList.contains('open')) { closeAuthSheet(); return; }
    var gp = document.getElementById('ga-post');
    if (gp && !gp.hidden && typeof closeGuestPost === 'function') { closeGuestPost(); return; }
    // 4. Another tab: back to the map (or list), Yoodle's home
    var view = document.querySelector('.app-view.active');
    if (view && view.id === 'app-contacts' && typeof nav === 'function') { nav('messages'); return; } // its own back button goes there too
    if (view && view.id !== 'app-map' && view.id !== 'app-list' && view.id !== 'app-community' && !window._appGuest && typeof nav === 'function') { nav('browse'); return; }
    // 5. Home already: leave, like other Android apps
    leave();
  } catch (e) { console.warn('back button', e); }
}

function auChannel() {
  try { return localStorage.getItem('yoodle_update_channel') === 'staging' ? 'staging' : 'production'; } catch (e) { return 'production'; }
}
function auManifestUrl() {
  return 'https://yoodle.ca/' + (auChannel() === 'staging' ? 'staging/' : '') + 'app-version.json';
}
function auFailed() {
  try { return JSON.parse(localStorage.getItem('yoodle_update_failed') || '[]'); } catch (e) { return []; }
}
function auFailedAdd(v) {
  var l = auFailed().filter(function (x) { return x !== v; }); l.push(v);
  try { localStorage.setItem('yoodle_update_failed', JSON.stringify(l.slice(-20))); } catch (e) {}
}
// Compares dotted version numbers: -1, 0 or 1. "1.0" and "1.0.0" are equal.
function auCmp(a, b) {
  var x = String(a || '0').split('.'), y = String(b || '0').split('.');
  for (var i = 0; i < Math.max(x.length, y.length); i++) {
    var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
// Installed app build version ("1.0"): from the updater if present, else from @capacitor/app
async function auNativeVersion(cur) {
  if (cur && cur.native) return cur.native;
  var A = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  return A ? (await A.getInfo()).version : '';
}

// Installed build number ("6.1", iOS CFBundleVersion), for min_build. '' if unknown: then min_build never blocks.
async function auNativeBuild() {
  try {
    var A = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    return A ? String((await A.getInfo()).build || '') : '';
  } catch (e) { return ''; }
}

async function auCheck(force) {
  if (!AU.on || AU.busy) return;
  var now = Date.now();
  // While "Update required" is showing, check on every resume: the user may have come back from the store.
  if (!force && !AU.blocked && now - AU.lastCheck < AU_EVERY_MS) return;
  AU.busy = true; AU.lastCheck = now;
  try {
    var r = await fetch(auManifestUrl() + '?t=' + now, { cache: 'no-store' });
    if (!r.ok) return;
    var m = await r.json();
    var U = AU.plugin;
    var cur = U ? await U.current() : null; // { bundle: { id, version, ... }, native: "1.0" }
    var native = await auNativeVersion(cur);
    if (native) auVersionGate(m, native, await auNativeBuild());
    if (U) await auLiveUpdate(U, auPickBundle(m, native), cur, native);
  } catch (e) {
    console.warn('App version / live update check failed:', e);
  } finally {
    AU.busy = false;
  }
}

// The live update meant for this app version: "bundles"["1.0"] for app 1.0 (also 1.0.x), else "bundle".
// Either way auLiveUpdate still checks min_native and never goes below the installed app version.
function auPickBundle(m, native) {
  var v = String(native || '').split('.');
  var key = (parseInt(v[0], 10) || 0) + '.' + (parseInt(v[1], 10) || 0);
  var own = m && m.bundles && typeof m.bundles === 'object' ? m.bundles[key] : null;
  return own || (m && m.bundle);
}

async function auLiveUpdate(U, b, cur, native) {
  // "bundle": null (Roll back to "none"), or an update older than the installed app (Roll back to 1.0.x on app 1.1):
  // go back to the code built into the app. Without this a phone already on a bad update would keep it.
  if (b === null || (b && b.version && auCmp(b.version, native) < 0)) { auReady(null); return auUseBuiltIn(U, cur); }
  if (!b || !b.version || !b.url) return; // nothing readable in the file: keep the bundle that's running
  if (b.min_native && auCmp(native, b.min_native) < 0) return; // made for a newer app build: this phone needs the store update first
  // Bundles are numbered <app major.minor>.<run>. One below the installed app version (e.g. 1.0.57 on app 1.1) is older
  // than the code built into this app, so it's never installed (same rule as Capgo's "no bundles below native"; above).
  if (AU.ready && AU.ready.version !== b.version) auReady(null); // the file names another update now
  if (cur.bundle && cur.bundle.version === b.version) return; // already running it
  if (auFailed().indexOf(b.version) >= 0) return; // rolled back on this phone before
  var next = U.getNextBundle ? await U.getNextBundle() : null;
  if (next && next.version === b.version) return auReady(next); // already downloaded, waiting for the app to go to the background
  // Downloaded before (e.g. going back to an older bundle)? Reuse it instead of downloading again.
  var have = ((await U.list()).bundles || []).filter(function (x) { return x.version === b.version && x.status !== 'error' && x.status !== 'deleted' && x.status !== 'deleting' && x.status !== 'downloading'; })[0];
  if (!have) {
    var opts = { url: b.url, version: b.version };
    if (b.checksum) opts.checksum = b.checksum;
    if (b.session_key) opts.sessionKey = b.session_key; // only if bundles are encrypted (capacitor-build.md §2.7 change 1)
    have = await U.download(opts);
  }
  await U.next({ id: have.id });
  auReady({ id: have.id, version: b.version });
  console.info('Live update ' + b.version + ' (' + auChannel() + ') ready; it starts the next time the app goes to the background');
}

// Back to the code built into the app, the next time it goes to the background (id "builtin" in the plugin's docs).
// Nothing to do if that's what runs now and no other update is waiting, or if it's already queued.
async function auUseBuiltIn(U, cur) {
  var next = U.getNextBundle ? await U.getNextBundle() : null;
  var waiting = next && next.id, running = cur && cur.bundle && cur.bundle.id;
  if ((waiting || running || 'builtin') === 'builtin') return;
  await U.next({ id: 'builtin' });
  console.info('Live update removed (' + auChannel() + '): the built-in version starts the next time the app goes to the background');
}

// ---- "Yoodle has been updated" bar: switch to the waiting live update now instead of when the app goes to the background ----
// Switching starts the page again, so the bar only shows (and Refresh only works) while nothing can be lost.
var AU_CALM = ['app-map', 'app-list', 'app-community', 'app-myjobs', 'app-messages', 'app-contacts'];
var AU_DRAFTS = ['p-title', 'p-desc', 'fb-text', 'contact-msg']; // text stays in these after leaving their screen
function auBusy() {
  if (typeof me === 'undefined' || !me || AU.blocked) return true; // signed out: maybe in the middle of signing in
  var view = document.querySelector('.app-view.active');
  if (!view || AU_CALM.indexOf(view.id) < 0 || document.querySelector(NB_SHEETS)) return true;
  var f = document.activeElement;
  if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return true;
  if (AU_DRAFTS.some(function (id) { var el = document.getElementById(id); return el && String(el.value || '').trim(); })) return true;
  if (document.getElementById('pm-setup')) return true; // Pro set-up form, closed but filled in (js/pro-setup.js)
  if (typeof CF !== 'undefined' && CF && (CF.busy || (CF.draft && (CF.draft.pic || CF.draft.text.trim())))) return true; // community post not sent yet (js/community-feed.js)
  if (typeof CP !== 'undefined' && CP && CP.busy) return true; // photo being sent (js/chat-photos.js)
  if (typeof CS !== 'undefined' && CS && CS.rows && CS.rows.length) return true; // message not sent yet (js/chat-send.js)
  if (typeof _iapBusy !== 'undefined' && _iapBusy) return true; // paying for the ID check (js/id-verification.js)
  // Anything else on top of the screen: a prompt, a full-screen photo, a menu
  var top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
  return !(top && view.contains(top));
}
// b: the downloaded update { id, version }, or null: nothing is waiting any more
function auReady(b) {
  AU.ready = b && b.id ? { id: b.id, version: b.version } : null;
  if (AU.ready && !AU.readyTimer) AU.readyTimer = setInterval(auReadyBar, 2000);
  if (!AU.ready && AU.readyTimer) { clearInterval(AU.readyTimer); AU.readyTimer = null; }
  auReadyBar();
}
function auReadyBar() {
  var el = document.getElementById('au-ready');
  if (el && el.dataset.going) return; // Refresh was tapped
  // One bar at a time: the store banner has the same place. The update still starts when the app goes to the background.
  if (!AU.ready || AU.readyClosed === AU.ready.version || document.getElementById('au-banner') || auBusy()) { if (el) el.remove(); return; }
  if (el) return;
  document.body.appendChild(auBar('au-ready', 'Yoodle has been updated.', 'Refresh', 'auRefresh()', 'auReadyClose()', 'Not now'));
}
// Not now: next() already queued the update, so there's nothing to undo. Not offered again until a newer one is ready.
function auReadyClose() {
  AU.readyClosed = AU.ready ? AU.ready.version : '';
  auReadyBar();
}
async function auRefresh() {
  var el = document.getElementById('au-ready'), b = AU.ready;
  if (!el || !b || !AU.plugin || el.dataset.going) return;
  if (auBusy()) { el.remove(); return; }
  el.dataset.going = '1';
  var btn = el.querySelector('.au-go'), later = el.querySelector('.au-close');
  btn.disabled = true; btn.textContent = 'Refreshing…'; later.style.display = 'none';
  var failed = function (e) {
    if (e) console.warn('Live update: could not switch now', e);
    if (!el.isConnected) return;
    el.remove(); AU.readyClosed = b.version;
    if (typeof toast === 'function') toast('Yoodle will update when you leave the app');
  };
  setTimeout(failed, 12000); // the page is gone long before this if it worked
  // set() starts the page again from the new update and never answers; the 10-second roll-back works as for next()
  try { await AU.plugin.set({ id: b.id }); } catch (e) { failed(e); }
}

// ---- App version check: "Update required" screen and "New version available" banner ----
function auIsAndroid() { return !!(window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android'); }
// "min" / "latest" for this phone's store, else the shared one
function auForStore(m, key) { return m && (m[key + (auIsAndroid() ? '_android' : '_ios')] || m[key]); }
function auVersionGate(m, native, build) {
  var min = auForStore(m, 'min'), latest = auForStore(m, 'latest');
  // Never "Update required" for a version this phone's store doesn't have
  if (min && (!latest || auCmp(min, latest) > 0)) { console.warn('app-version.json: min ' + min + ' is above latest ' + (latest || '(none)') + ', ignored'); min = ''; }
  var block = !!(min && auCmp(native, min) < 0);
  // TestFlight builds (iOS only): an older build than min_build, and not already sent to the store by min
  var ios = !(window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android');
  AU.testflight = !block && ios && !!(m && m.min_build && build && auCmp(build, m.min_build) < 0);
  if (AU.testflight) block = true;
  AU.blocked = block;
  var ov = document.getElementById('au-required');
  if (block) auShowRequired(m);
  else if (ov) ov.remove();
  var banner = document.getElementById('au-banner');
  if (!block && latest && auCmp(native, latest) < 0) { if (!AU.bannerClosed) auShowBanner(m); }
  else if (banner) banner.remove();
}
function auStoreUrl(m) {
  var s = (m && m.store) || {};
  var android = window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android';
  if (android) return (s.android || 'https://play.google.com/store/apps/details?id=ca.yoodle.app').replace(/^https:\/\/play\.google\.com\/store\/apps\//, 'market://');
  return (s.ios || 'https://apps.apple.com/').replace(/^https:/, 'itms-apps:');
}
// itms-apps: / market: aren't web links, so Capacitor hands them to the phone, which opens the App Store / Play app
// (core-config.js only sends http(s) links to the in-app browser sheet).
function auOpenStore() {
  var s = (AU.manifest && AU.manifest.store) || {};
  window.location.href = AU.testflight ? (s.testflight || 'itms-beta://') : auStoreUrl(AU.manifest);
}
function auEsc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

function auShowRequired(m) {
  AU.manifest = m;
  var el = document.getElementById('au-required');
  if (!el) {
    el = document.createElement('div');
    el.id = 'au-required';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-modal', 'true');
    el.style.cssText = 'position:fixed;inset:0;z-index:5000;background:var(--bg);color:var(--text);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:calc(var(--sat,0px) + 24px) 28px calc(env(safe-area-inset-bottom,0px) + 24px);font-family:\'Nunito\',sans-serif';
    document.body.appendChild(el);
  }
  el.innerHTML =
    '<img src="icon-192.png" alt="" style="width:84px;height:84px;border-radius:20px;margin-bottom:22px">' +
    '<div style="font-size:24px;font-weight:800;margin-bottom:10px">Update required</div>' +
    '<div style="font-size:15.5px;line-height:1.55;color:var(--text2);max-width:340px;margin-bottom:26px">' +
      auEsc(AU.testflight
        ? ((m && m.testflight_message) || 'A newer test version of Yoodle is ready. Open TestFlight and tap Update next to Yoodle.')
        : ((m && (auIsAndroid() ? m.message_android : m.message)) || 'This version of Yoodle is no longer supported. Please update the app to keep using it.')) + '</div>' +
    '<button class="btn-primary" style="max-width:340px" onclick="auOpenStore()">' + (AU.testflight ? 'Open TestFlight' : 'Update Yoodle') + '</button>';
}
// The bar at the top: one line, one button, and × or the words in "later" to close it. Fixed texts only (not escaped).
function auBar(id, text, label, go, close, later) {
  var el = document.createElement('div');
  el.id = id;
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;left:10px;right:10px;top:calc(var(--sat,0px) + 8px);z-index:1900;display:flex;align-items:center;gap:10px;padding:10px 10px 10px 14px;border-radius:14px;background:var(--surface);color:var(--text);border:1px solid var(--border);box-shadow:0 6px 24px rgba(0,0,0,.18);font-family:\'Nunito\',sans-serif;font-size:14px;font-weight:600';
  var goBtn = '<button class="au-go" onclick="' + go + '" style="flex:none;border:0;border-radius:10px;padding:8px 12px;background:var(--text);color:var(--bg);font:inherit;font-weight:700">' + label + '</button>';
  var closeBtn = '<button class="au-close" onclick="' + close + '"' + (later
    ? ' style="flex:none;border:0;background:none;color:var(--muted);font:inherit;font-weight:700;white-space:nowrap;min-height:40px;padding:8px 6px">' + later
    : ' aria-label="Close" style="border:0;background:none;color:var(--muted);font-size:20px;line-height:1;padding:4px 6px">×') + '</button>';
  el.innerHTML = '<span style="flex:1;line-height:1.35">' + text + '</span>' + (later ? closeBtn + goBtn : goBtn + closeBtn);
  return el;
}
function auShowBanner(m) {
  AU.manifest = m;
  if (document.getElementById('au-banner')) return;
  document.body.appendChild(auBar('au-banner', 'A new version of Yoodle is available.', 'Update', 'auOpenStore()', 'auCloseBanner()'));
  auReadyBar(); // same place on the screen: the Refresh bar goes at once
}
function auCloseBanner() {
  var el = document.getElementById('au-banner');
  if (el) el.remove();
  AU.bannerClosed = true; // in memory only: a fresh start shows it again
}
// The app is opened again from the background: the closed banner comes back. Right away, as auCheck() asks at most every 10 minutes.
function auBannerBack() {
  if (!AU.bannerClosed) return;
  AU.bannerClosed = false;
  if (!AU.blocked && AU.manifest) auShowBanner(AU.manifest);
}

// "App version 1.0 · update 1.0.57" at the bottom of Settings (app only). Handy for support; 7 taps switch the update channel.
async function auShowVersion() {
  var el = document.getElementById('app-ver-line');
  if (!el || !AU.plugin) return;
  try {
    var cur = await AU.plugin.current();
    var v = cur.bundle && cur.bundle.version && cur.bundle.id !== 'builtin' ? cur.bundle.version : 'built-in';
    el.textContent = 'App version ' + cur.native + ' · update ' + v + (auChannel() === 'staging' ? ' · staging updates' : '');
    el.style.display = '';
  } catch (e) {}
}
// Signed in as an admin or a test account? false on any error, so the switch stays off.
async function auCanUseStaging() {
  try {
    if (typeof sb === 'undefined' || !sb || typeof me === 'undefined' || !me) return false;
    var pid = (typeof myProfileId !== 'undefined' && myProfileId) || me.id;
    var r = await Promise.all([
      me.email ? sb.from('admin_users').select('email').eq('email', me.email).maybeSingle() : Promise.resolve({ data: null }),
      sb.from('profiles').select('is_tester').eq('id', pid).maybeSingle()
    ]);
    return !!((!r[0].error && r[0].data) || (!r[1].error && r[1].data && r[1].data.is_tester));
  } catch (e) { return false; }
}
async function appVerTap() {
  if (!AU.plugin) return;
  AU.taps++;
  clearTimeout(AU.tapTimer);
  AU.tapTimer = setTimeout(function () { AU.taps = 0; }, 2000);
  if (AU.taps < 7) return;
  AU.taps = 0;
  var to = auChannel() === 'staging' ? 'production' : 'staging';
  if (to === 'staging' && !(await auCanUseStaging())) return; // not an admin or test account: nothing happens
  try { if (to === 'staging') localStorage.setItem('yoodle_update_channel', 'staging'); else localStorage.removeItem('yoodle_update_channel'); } catch (e) {}
  if (typeof toast === 'function') toast(to === 'staging' ? 'Staging updates on (test phones only)' : 'Back to normal updates');
  auShowVersion();
  auCheck(true);
}
