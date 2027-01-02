// Profiles aren't loaded again within 5 minutes (1 Jan 2027): my own tab (profFresh, js/core-state.js) and another member's
// profile (_opKept, js/other-profile.js). And when they must be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../load.mjs';

const MIN = 60000;
function setup() {
  const s = { calls: [], now: 1e12, loads: 0, tips: 0, err: null, gates: {}, names: {}, html: '', blocks: 0, pro: null };
  const content = { get innerHTML() { return s.html; }, set innerHTML(v) { s.html = v; }, querySelector: () => null, querySelectorAll: () => [] };
  s.content = content;
  const q = (table) => {
    const b = { select: () => b, order: () => b, eq: (c, v) => { if (c === 'id') b.id = v; return b; }, update: () => b, maybeSingle: () => b,
      then: (ok, no) => (async () => { const key = table + ':' + b.id; s.calls.push(key); const name = s.names[b.id] || 'Ann'; if (s.gates[b.id]) await s.gates[b.id];
        return s.err ? { data: null, error: { message: s.err } } : { data: { id: b.id, name, visible_on_map: true, helper_categories: [] }, error: null }; })().then(ok, no) };
    return b;
  };
  const rpc = (fn, a) => { const r = (async () => { s.calls.push(fn); if (fn === 'get_public_pros' && s.pro) return s.pro; return { data: fn === 'get_last_active' ? 'today' : null, error: s.rpcErr === fn ? { message: 'x' } : null }; })(); r.maybeSingle = () => r; return r; };
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'navigation.js', 'profile.js', 'other-profile.js'], {
    setup: (ctx) => {
      const get = ctx.document.getElementById;
      ctx.document.getElementById = (id) => (id === 'op-content' ? content : get(id));
      Object.assign(ctx, { __s: s, fakeSb: { from: q, rpc }, hiddenUserIds: new Set(), iBlockedIds: new Set(), isIdVerified: () => false, idvChip: () => '', rtwChip: () => '',
        _idvRow: null, _opParentModal: null, clipText() {}, updateProfileHelperBlock() { s.blocks++; }, loadViewStats() {}, renderRtwBlock() {}, renderIdvBlock() {}, loadBlockedList() {},
        updateNotifTip() { s.tips++; }, updateNotifNudge() {}, chatLeft() {}, jobTextFill() {}, hsvcProfileSlot: (id, kept) => { s.pricesKept = kept; return ''; }, contactMarkButtons: (id) => { s.calls.push('open-request'); } });
    },
  });
  yd["(()=>{Date.now=()=>__s.now;me={id:'ME',email:'a@b.c'};myProfileId='ME';sb=fakeSb;const l=loadProfile;loadProfile=()=>{__s.loads++;return __s.p=l();};})()"];
  s.yd = yd;
  s.tab = async () => { yd["nav('profile',true)"]; await s.p; };
  s.other = (id) => yd[`openOtherProfile('${id}')`];
  s.count = (k) => s.calls.filter((c) => c === k).length;
  return s;
}

test('Profile tab: no reload within 5 minutes, a reload after', async () => {
  const s = setup(); await s.tab(); assert.equal(s.loads, 1);
  s.now += 4 * MIN; const tips = s.tips; await s.tab(); assert.equal(s.loads, 1); assert.equal(s.tips, tips + 1);
  s.now += 2 * MIN; await s.tab(); assert.equal(s.loads, 2);
});
test('Profile opened by the app itself (after a save, an ID check): always loads', async () => {
  const s = setup(); await s.tab(); s.yd["nav('profile')"]; await s.p; assert.equal(s.loads, 2);
});
test('Profile: a change, an open ID check, a failed load, another account: the next tap loads', async () => {
  const s = setup(); await s.tab();
  s.yd['profStale()']; await s.tab(); assert.equal(s.loads, 2);
  s.yd["_idvRow={status:'processing'}"]; await s.tab(); assert.equal(s.loads, 3);
  s.yd['_idvRow=null']; await s.tab(); assert.equal(s.loads, 3);
  s.yd["myProfileId='ME2'"]; await s.tab(); assert.equal(s.loads, 4);
  s.yd['tabClearAll()']; s.err = 'offline'; await s.tab(); assert.equal(s.loads, 5);
  s.err = null; await s.tab(); assert.equal(s.loads, 6);
});
test('Profile changed while it was loading: that load does not count', async () => {
  const s = setup(); let free; s.gates.ME = new Promise((r) => { free = r; });
  s.yd["nav('profile',true)"]; s.yd['profStale()']; free(); await s.p; s.gates = {};
  await s.tab(); assert.equal(s.loads, 2);
});
test('another profile opened again within 5 minutes: drawn at once; the open request is still asked', async () => {
  const s = setup(); await s.other('A'); assert.equal(s.count('profiles:A'), 1); assert.equal(s.pricesKept, false);
  s.now += 4 * MIN; s.html = ''; const p = s.other('A'); await p;
  assert.match(s.html, /Ann/); assert.equal(s.pricesKept, true);
  assert.equal(s.count('profiles:A'), 1); assert.equal(s.count('get_last_active'), 1); assert.equal(s.count('open-request'), 2);
  s.now += 2 * MIN; await s.other('A'); assert.equal(s.count('profiles:A'), 2);
});
test('another profile: not kept after a rating, sign-out, an error, for my own, or for another account', async () => {
  const s = setup();
  await s.other('A'); s.yd["opForget('A')"]; await s.other('A'); assert.equal(s.count('profiles:A'), 2);
  s.yd['tabClearAll()']; await s.other('A'); assert.equal(s.count('profiles:A'), 3);
  s.yd["myProfileId='ME2'"]; await s.other('A'); assert.equal(s.count('profiles:A'), 4);
  await s.other('ME2'); await s.other('ME2'); assert.equal(s.count('profiles:ME2'), 2);
  for (const fn of ['get_last_active', 'helper_public_location']) { s.rpcErr = fn; await s.other('E' + fn); s.rpcErr = null; await s.other('E' + fn); assert.equal(s.count('profiles:E' + fn), 2); }
});
test('prices: kept only if the full profile was drawn, not after the Pro card', async () => {
  const s = setup(); s.pro = { data: { visible: true, status: 'approved', expires_at: '2099-01-01', trades: [] }, error: null };
  s.yd['proTradesText=()=>"";proNeedsLicence=()=>false;proTrade=()=>({label:""});PRO_PIN=""'];
  await s.yd["openOtherProfile('A','pro')"]; assert.equal(s.pricesKept, undefined);
  await s.other('A'); assert.equal(s.pricesKept, false); assert.equal(s.count('profiles:A'), 1);
  await s.other('A'); assert.equal(s.pricesKept, true);
});
test('a kept profile opens at the top', async () => {
  const s = setup(); await s.other('A'); s.content.scrollTop = 140; await s.other('A'); assert.equal(s.content.scrollTop, 0);
});
test('an older, slower load of my profile never draws over a newer one', async () => {
  const s = setup(); let free; s.gates.ME = new Promise((r) => { free = r; });
  s.yd["nav('profile')"]; const slow = s.p; await new Promise((r) => setImmediate(r)); s.gates = {}; s.yd["nav('profile')"]; await s.p; assert.equal(s.blocks, 1);
  free(); await slow; assert.equal(s.blocks, 1); await s.tab(); assert.equal(s.loads, 2);
});
test('several taps on a slow connection: the first answer is drawn, without waiting for the last; not for another account', async () => {
  const s = setup(), free = [], loads = [];
  for (let i = 0; i < 3; i++) { s.gates.ME = new Promise((r) => free.push(r)); s.yd["nav('profile')"]; loads.push(s.p); await new Promise((r) => setImmediate(r)); }
  free[0](); await loads[0]; assert.equal(s.blocks, 1);
  free[1](); await loads[1]; assert.equal(s.blocks, 2);
  s.yd["myProfileId='ME2'"]; free[2](); await loads[2]; assert.equal(s.blocks, 2);
});
// The real cards (js/id-verification.js, js/ready-to-work.js): do they say the next tap must load?
async function card(file, call, answer) {
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', file], { setup: (ctx) => { ctx.__a = answer; } });
  yd["(()=>{me={id:'ME'};myProfileId='ME';const b={select:()=>b,eq:()=>b,maybeSingle:async()=>__a};sb={from:()=>b,rpc:async()=>__a};if(typeof verifiedIds!=='undefined')verifiedIds.add('x');profTab.at=Date.now();profTab.owner='ME';})()"];
  await yd[call]; return yd['profTab.at'] > 0;
}
test('ID card: unfinished or not loaded, the next tap asks again, also if it is approved meanwhile; verified or never started is kept', async () => {
  const idv = (data, error = null) => card('id-verification.js', 'renderIdvBlock()', { data, error });
  assert.equal(await idv({ status: 'processing' }), false);
  assert.equal(await idv(null, { message: 'x' }), false);
  assert.equal(await idv({ status: 'verified' }), true);
  assert.equal(await idv(null), true);
});
test('Ready to work card: not loaded, the next tap asks again', async () => {
  const rtw = (a) => card('ready-to-work.js', 'renderRtwBlock({visible_on_map:true})', a);
  assert.equal(await rtw({ data: null, error: { message: 'x' } }), false);
  assert.equal(await rtw({ data: { enabled: false }, error: null }), true);
});
test('hidden since (blocked, suspended): a kept profile is not shown', async () => {
  const s = setup(); await s.other('A'); s.html = ''; s.yd["hiddenUserIds.add('A')"]; await s.other('A'); assert.equal(s.html, '');
});
test('a slow answer for the profile before does not replace the one on screen', async () => {
  const s = setup(); s.names = { A: 'Slow', B: 'Bea' }; await s.other('B');
  let free; s.gates.A = new Promise((r) => { free = r; }); const a = s.other('A'); await s.other('B'); free(); await a;
  assert.match(s.html, /Bea/); assert.doesNotMatch(s.html, /Slow/);
});
test('the saves that change my profile say so, and only the tab itself may skip the load', () => {
  const js = (f) => readFileSync(new URL('../../../' + f, import.meta.url), 'utf8');
  for (const f of ['js/helper-profile.js', 'js/profile.js', 'js/ready-to-work.js']) assert.match(js(f), /profStale\(\)/, f);
  assert.match(js('js/ratings.js'), /opForget\(ratedId\)/);
  assert.equal(js('index.html').split("nav('profile',true)").length, 2);
});
