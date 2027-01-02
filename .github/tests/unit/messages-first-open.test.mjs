// Messages opens from the chat list already downloaded for the unread dot: tabKeep (js/core-state.js), refreshUnreadCount
// (js/realtime.js), loadMessages(true) (js/messages.js). One download less, and never an old list left standing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../load.mjs';

const row = (id, over = {}) => ({ conversation_id: id, task_id: 't' + id, poster_id: 'ME', other_id: 'O', other_name: 'Ann', title: 'Job ' + id, task_type: 'job', last_msg_body: 'hi', last_msg_created_at: '2026-12-31T15:00:00Z', has_unread: false, ...over });
const tick = () => new Promise((r) => setImmediate(r));

function setup(rows) {
  const s = { calls: 0, rows, nc: [], gate: null, fail: false, now: 1e12, badge: null, html: '', drawn: [], active: false };
  const el = { _tabHtml: null, get innerHTML() { return s.html; }, set innerHTML(v) { s.html = v; s.drawn.push(v === 'SPIN' ? 'SPIN' : 'list'); }, querySelectorAll: () => [] };
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'inbox.js', 'realtime.js', 'messages.js'], {
    setup: (ctx) => {
      const get = ctx.document.getElementById;
      ctx.document.getElementById = (id) => (id === 'conversations-list' ? el : id === 'app-messages' ? { classList: { contains: () => s.active } } : get(id));
      ctx.__s = s; ctx.ncRows = async () => s.nc; ctx.ncSig = (r) => JSON.stringify(r); ctx.ncMerge = (jobs, nc) => jobs.map((j) => j.html).join('') + nc.map((n) => n.id).join('');
    },
  });
  yd[`(()=>{Date.now=()=>__s.now;me={id:'ME'};myProfileId='ME';spin=()=>'SPIN';idvChip=()=>'';_setMessageBadge=v=>{__s.badge=v;};globalThis._notifs=[];askTitle=t=>t;
    sb={rpc:async(fn,a)=>{if(fn!=='my_inbox')throw Error(fn);__s.calls++;const d=__s.rows,f=__s.fail,sig=JSON.stringify(d);if(__s.gate)await __s.gate;return f?{data:null,error:{message:'off'}}:{data:a.p_sig===sig?{same:true}:{jobs:d,chats:[],invites:[],sig},error:null};}};})()`];
  s.yd = yd; s.has = (id) => s.html.includes(`data-conv="${id}"`);
  s.open = () => yd["tabFresh('messages')||loadMessages(true)"]; // as nav() does
  return s;
}

test('first tap after the start-up check: the list at once, no second download, no spinner left', async () => {
  const s = setup([row('A', { has_unread: true })]);
  await s.yd.refreshUnreadCount(); assert.equal(s.badge, true);
  s.now += 20000; const p = s.open(); assert.ok(s.has('A')); await p; // drawn before anything is waited for
  assert.equal(s.calls, 1);
  s.now += 39000; assert.equal(s.yd["tabFresh('messages')"], true);
  s.now += 2000; assert.equal(s.yd["tabFresh('messages')"], false); // its minute counts from the download, not from the tap
});
test('kept list older than a minute: shown at once, then reloaded behind it', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount();
  s.now += 120000; s.rows = [row('B')]; const p = s.open(); assert.ok(s.has('A')); await p;
  assert.equal(s.calls, 2); assert.ok(s.has('B') && !s.has('A'));
  assert.equal(s.drawn.filter((d) => d === 'SPIN').length, 1); // replaced in the same step, never painted
});
test('something changed after the check: reloaded', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); s.yd["tabDirty('messages')"];
  s.rows = [row('B')]; await s.open(); assert.equal(s.calls, 2); assert.ok(s.has('B'));
});
test('something changed while the check was on its way: its rows don\'t count as new', async () => {
  const s = setup([row('A')]); let free; s.gate = new Promise((r) => { free = r; });
  const p = s.yd.refreshUnreadCount(); await tick(); s.yd["tabDirty('messages')"]; free(); await p; s.gate = null;
  s.rows = [row('B')]; await s.open(); assert.equal(s.calls, 2); assert.ok(s.has('B'));
});
test('a later check that found something new is used on the next visit', async () => {
  const s = setup([row('A')]); await s.open(); assert.equal(s.calls, 1);
  s.now += 5000; s.rows = [row('B')]; await s.yd.refreshUnreadCount(); await s.open(); assert.equal(s.calls, 2); assert.ok(s.has('B') && !s.has('A'));
});
test('an older check never replaces a newer list', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); s.now += 1000; s.rows = [row('B')]; await s.yd.loadMessages();
  s.now += 61000; s.fail = true; await s.open(); assert.ok(s.has('B') && !s.has('A'));
});
test('direct calls (after an action) always download', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); await s.yd.loadMessages(); assert.equal(s.calls, 2);
});
test('signed out, or another account: nothing of the last one is shown', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); s.yd['tabClearAll()']; s.rows = [row('B')]; await s.open(); assert.ok(!s.has('A') && s.has('B'));
  const t = setup([row('A')]); await t.yd.refreshUnreadCount(); t.yd["(()=>{me={id:'YOU'};myProfileId='YOU';})()"]; t.rows = [row('B')];
  const p = t.open(); assert.ok(!t.has('A')); await p; assert.ok(t.has('B'));
  const u = setup([row('A')]); let free; u.gate = new Promise((r) => { free = r; }); const q = u.yd.refreshUnreadCount(); await tick();
  u.yd["(()=>{tabClearAll();me={id:'YOU'};myProfileId='YOU';})()"]; free(); await q; assert.equal(u.yd["tabKept('messages',{_tabHtml:null})"], null); // answer after the switch
});
test('the check failed: a normal load, with its error', async () => {
  const s = setup([row('A')]); s.fail = true; await s.yd.refreshUnreadCount(); await s.open(); assert.equal(s.calls, 2); assert.match(s.html, /Error loading messages/);
});
test('no chats at all, and private and group chats in the kept list', async () => {
  const s = setup([]); await s.yd.refreshUnreadCount(); await s.open(); assert.equal(s.calls, 1); assert.equal(s.html, '');
  const t = setup([row('A')]); t.nc = [{ id: 'GROUP1' }]; await t.yd.refreshUnreadCount(); await t.open(); assert.equal(t.calls, 1); assert.match(t.html, /GROUP1/);
});
const gated = (s) => { let free; s.gate = new Promise((r) => { free = r; }); return () => { s.gate = null; free(); }; };
test('Messages tapped while a reload after an action is on its way: never the list from before the action', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); s.now += 5000; s.rows = [row('B')];
  const free = gated(s); const direct = s.yd.loadMessages(); await tick(); const tap = s.open(); free(); await direct; await tap;
  assert.ok(s.has('B') && !s.has('A'));
});
test('the reload after an action failed: the next tap downloads', async () => {
  const s = setup([row('A')]); await s.yd.refreshUnreadCount(); s.now += 5000; s.rows = [row('B')];
  s.fail = true; await s.yd.loadMessages(); s.fail = false; await s.open(); assert.ok(s.has('B') && !s.has('A'));
});
test('a slow check from before an action never comes back over the newer list', async () => {
  const s = setup([row('A')]); const free = gated(s); const check = s.yd.refreshUnreadCount(); await tick(); s.gate = null;
  s.now += 1000; s.rows = [row('B')]; await s.yd.loadMessages(); free(); await check; await s.open(); assert.ok(s.has('B') && !s.has('A'));
});
test('Messages open: a check that finds something new redraws it from the same answer; nothing new, nothing done', async () => {
  const s = setup([row('A')]); s.active = true; await s.open(); s.now += 61000; s.rows = [row('A', { has_unread: true }), row('B')];
  await s.yd.refreshUnreadCount(); await tick(); assert.equal(s.calls, 2); assert.equal(s.badge, true); assert.ok(s.has('B'));
  const n = s.drawn.length; await s.yd.refreshUnreadCount(); await tick(); assert.equal(s.calls, 3); assert.equal(s.drawn.length, n);
});
test('Messages open, live message: the check and the reload share one download', async () => {
  const s = setup([row('A')]); s.active = true; await s.open(); s.rows = [row('B')]; const free = gated(s);
  s.yd["(()=>{tabDirty('messages');refreshUnreadCount();loadMessages();})()"]; free(); await tick(); await tick(); await tick();
  assert.equal(s.calls, 2); assert.ok(s.has('B')); assert.equal(s.yd['!!tabCache.messages.busy'], false);
});
test('the new chats didn\'t load: shown, but asked for again', async () => {
  const s = setup([row('A')]); s.yd['(()=>{globalThis.NC={miss:true};})()']; await s.yd.refreshUnreadCount();
  s.yd['(()=>{NC.miss=false;})()']; s.nc = [{ id: 'GROUP1' }]; await s.open(); assert.equal(s.calls, 2); assert.match(s.html, /GROUP1/);
});
test('a direct load sets the unread dot', async () => {
  const s = setup([row('A', { has_unread: true })]); await s.yd.loadMessages(); assert.equal(s.badge, true); s.rows = []; await s.yd.loadMessages(); assert.equal(s.badge, false);
});
test('nav() opens Messages from the kept list', () => {
  const nav = readFileSync(new URL('../../../js/navigation.js', import.meta.url), 'utf8');
  assert.match(nav, /view==='messages'&&!tabFresh\('messages'\)\)\{loadMessages\(true\);\}/);
});
test('a check asked before the tap and answered after it never replaces the newer list', async () => {
  const s = setup([row('A')]); s.active = true; const free = gated(s); const check = s.yd.refreshUnreadCount(); await tick(); s.gate = null;
  s.rows = [row('A'), row('B')]; await s.open(); assert.ok(s.has('B')); free(); await check; await tick(); await tick(); assert.ok(s.has('B'));
});
test('a load still on its way at sign-out is never drawn for the next account', async () => {
  const s = setup([row('A')]); const free = gated(s); const old = s.yd.loadMessages(); await tick(); s.gate = null;
  s.yd["(()=>{tabClearAll();me={id:'YOU'};myProfileId='YOU';})()"]; free(); await old;
  assert.ok(!s.has('A')); assert.equal(s.yd["tabFresh('messages')"], false); s.rows = [row('B')]; await s.open(); assert.ok(s.has('B') && !s.has('A'));
});
test('a check answered after sign-out does nothing', async () => {
  const s = setup([row('A', { has_unread: true })]); s.active = true; const free = gated(s); const check = s.yd.refreshUnreadCount(); await tick();
  s.yd['(()=>{tabClearAll();me=null;myProfileId=null;})()']; free(); await check; await tick(); assert.equal(s.html, ''); assert.equal(s.badge, null);
});
