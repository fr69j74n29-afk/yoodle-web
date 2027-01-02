// Profiles aren't loaded again within 5 minutes (1 Jan 2027): my own tab (profFresh, js/core-state.js) and another member's
// profile (_opKept, js/other-profile.js). And when they must be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../load.mjs';

const MIN = 60000;
function setup() {
  const s = { calls: [], now: 1e12, loads: 0, tips: 0, err: null, gates: {}, names: {}, html: '' };
  const content = { get innerHTML() { return s.html; }, set innerHTML(v) { s.html = v; }, querySelector: () => null, querySelectorAll: () => [] };
  const q = (table) => {
    const b = { select: () => b, order: () => b, eq: (c, v) => { if (c === 'id') b.id = v; return b; }, update: () => b, maybeSingle: () => b,
      then: (ok, no) => (async () => { const key = table + ':' + b.id; s.calls.push(key); const name = s.names[b.id] || 'Ann'; if (s.gates[b.id]) await s.gates[b.id];
        return s.err ? { data: null, error: { message: s.err } } : { data: { id: b.id, name, visible_on_map: true, helper_categories: [] }, error: null }; })().then(ok, no) };
    return b;
  };
  const rpc = (fn, a) => { const r = (async () => { s.calls.push(fn); return { data: fn === 'get_last_active' ? 'today' : null, error: s.rpcErr === fn ? { message: 'x' } : null }; })(); r.maybeSingle = () => r; return r; };
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'navigation.js', 'profile.js', 'other-profile.js'], {
    setup: (ctx) => {
      const get = ctx.document.getElementById;
      ctx.document.getElementById = (id) => (id === 'op-content' ? content : get(id));
      Object.assign(ctx, { __s: s, fakeSb: { from: q, rpc }, hiddenUserIds: new Set(), iBlockedIds: new Set(), isIdVerified: () => false, idvChip: () => '', rtwChip: () => '',
        _idvRow: null, _opParentModal: null, clipText() {}, updateProfileHelperBlock() {}, loadViewStats() {}, renderRtwBlock() {}, renderIdvBlock() {}, loadBlockedList() {},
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
  s.yd["_idvRow={status:'verified'}"]; await s.tab(); assert.equal(s.loads, 3);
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
