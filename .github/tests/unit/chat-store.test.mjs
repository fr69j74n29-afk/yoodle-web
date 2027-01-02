// Chats kept on this device (js/chat-store.js): fixes from the review of 1 Jan 2027.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const KEY = 'chat:X', T = (n) => new Date(Date.UTC(2026, 11, 30, 12, 0, n)).toISOString();
const msg = (n, o = {}) => ({ id: 'm' + n, kind: 'text', body: 'text ' + n, sender_id: 'ANN', created_at: T(n), ...o });
const tick = () => new Promise((r) => setImmediate(r));

// before: what the server answers when asked for anything older than the kept messages
function setup(before = { data: [], error: null }) {
  const s = { timers: [], puts: [], asked: 0, drops: [] };
  const q = { then: (a, b) => { s.asked++; return Promise.resolve(before).then(a, b); } };
  q.select = q.eq = q.lt = q.limit = () => q;
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'chat-send.js', 'chat-earlier.js', 'chat-store.js', 'message-menu.js'],
    { setup: (ctx) => { ctx.__s = s; ctx.__q = q; ctx.indexedDB = {}; ctx.setTimeout = (f) => s.timers.push(f); } });
  yd[`(()=>{sb={from:()=>__q};me={id:'ME'};myProfileId='ME';activeChatOtherName='Ann';toast=()=>{};_csKey=()=>'${KEY}';
    loadChatMessages=refreshUnreadCount=maybeAskPushAfterSend=tabDirty=()=>{};})()`];
  s.yd = yd;
  s.open = (from, more) => { yd.ceReset(); yd[`(()=>{CE.key='${KEY}';CE.from='${from}';CE.more=${more};})()`]; };
  return s;
}
const older = Array.from({ length: 10 }, (_, i) => msg(i));
const newest = Array.from({ length: 20 }, (_, i) => msg(i + 10, i === 5 ? { body: 'ok', sender_id: 'ME' } : {}));
const keep = (s) => { s.yd['ksOlder=async()=>__s.older']; s.older = older; };

test('a message on its way isn\'t mistaken for an older one with the same words, and says so when it fails', async () => {
  const s = setup(); s.older = older; keep(s); s.open(newest[0].created_at, true);
  let fail; const sending = s.yd.csSend(KEY, 'ok', () => new Promise((r) => { fail = () => r({ data: null, error: { code: '', message: 'offline' } }); }));
  await tick();
  s.yd.csMerge(KEY, await s.yd.ksJoin(Promise.resolve({ id: KEY, more: true, msgs: older }), newest));
  assert.deepEqual([...s.yd['CS.rows']].map((r) => r.state), ['sending']);
  fail(); await sending;
  assert.deepEqual([...s.yd['CS.rows']].map((r) => r.state), ['bad']);
});

test('"Show earlier messages": the server is asked, not the copy', async () => {
  for (const [answer, want] of [[{ data: [{ id: 'a' }], error: null }, true], [{ data: [], error: null }, false], [{ data: null, error: {} }, true]]) {
    const s = setup(answer); keep(s); s.open(newest[0].created_at, true);
    const all = await s.yd.ksJoin(Promise.resolve({ id: KEY, more: false, msgs: older }), newest);
    assert.equal(all.length, 30); assert.equal(s.yd['CE.more'], want);
  }
});

test('the delayed save doesn\'t run after the chat was left, also when it\'s open again', () => {
  const s = setup(); s.yd['_ksPut=(id)=>{__s.puts.push(id);}']; s.open(T(0), true);
  s.yd.ksSave(KEY, older); s.timers.at(-1)(); assert.equal(s.puts.length, 2); // still open: at once, and again
  s.yd.ksSave(KEY, older); s.open(null, false); s.timers.at(-1)(); assert.equal(s.puts.length, 3);
});

test('drawn twice without signal: kept quotes are still forgotten once the server answers', () => {
  const s = setup();
  s.yd[`(()=>{NC={chat:{kind:'direct',other_id:'ANN'}};CP={rows:{},from:{},hid:null};safetyTipHtml=ncMsgHtml=csHtml=()=>'';cpAfter=rxShow=()=>{};globalThis.rxBy={};})()`];
  const copy = { id: KEY, msgs: [msg(1, { reply_to: 'q' })], quotes: [msg(0, { id: 'q' })], rx: {}, photos: {}, names: {}, hid: [] };
  s.yd.ksDraw({}, copy); s.yd.ksDraw({}, copy);
  assert.deepEqual([...s.yd['MM.kept']].sort(), ['m1', 'q']);
});

test('a contact removed: our private chat goes, job chats and others stay', async () => {
  const s = setup(); s.chats = [{ id: 'chat:A', other: 'ANN' }, { id: 'job:B', other: 'ANN' }, { id: 'chat:C', other: 'BOB' }, { id: 'chat:G', other: null }];
  s.yd['(()=>{_ksEach=async(n,f)=>{__s.chats=__s.chats.filter(c=>f(c)!==null);};_ksGone=id=>{__s.drops.push(id);};})()'];
  await s.yd.ksContact('ANN');
  assert.deepEqual(s.chats.map((c) => c.id), ['job:B', 'chat:C', 'chat:G']); assert.deepEqual(s.drops, ['chat:A']);
});
