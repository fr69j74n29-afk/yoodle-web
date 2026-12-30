// Messages show at once (js/chat-send.js): never twice, in order, and never lost without saying so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const OFF = { code: '', message: 'TypeError: Failed to fetch' };
function setup(key = 'chat:X', globals = {}) {
  const s = { server: [], sent: [], toasts: [], checkFails: false };
  const q = { then: (a, b) => Promise.resolve(s.checkFails ? { data: null, error: OFF } : { data: [...s.server].reverse(), error: null }).then(a, b) };
  q.select = q.eq = q.order = q.limit = () => q;
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'chat-send.js'], { setup: (ctx) => { ctx.__s = s; ctx.__q = q; Object.assign(ctx, globals); if (ctx.window) Object.assign(ctx.window, globals); } });
  yd[`(()=>{sb={from:()=>__q};me={id:'ME'};myProfileId='ME';activeChatOtherName='Sam';toast=m=>{__s.toasts.push(m);};_csKey=()=>'${key}';globalThis.CP_MARK='📷 ';
    loadChatMessages=refreshUnreadCount=maybeAskPushAfterSend=()=>{};})()`];
  s.yd = yd; s.rows = () => [...yd['CS.rows']].map((r) => r.body + ':' + r.state);
  s.merge = (msgs) => [...yd.csMerge(key, msgs)].map((m) => m.id);
  s.save = (body) => { const m = { id: 'S' + (s.server.length + 1), kind: 'text', body, sender_id: 'ME', created_at: new Date().toISOString() }; s.server.push(m); return m; };
  return s;
}
const tick = () => new Promise((r) => setImmediate(r));

test('one at a time, in the order they were written', async () => {
  const s = setup(); let free; const gate = new Promise((r) => { free = r; });
  s.yd.csSend('chat:X', 'one', async () => { s.sent.push('one'); await gate; return { data: s.save('one').id }; });
  s.yd.csSend('chat:X', 'two', async () => { s.sent.push('two'); return { data: s.save('two').id }; });
  await tick(); assert.deepEqual(s.sent, ['one']); assert.deepEqual(s.rows(), ['one:sending', 'two:wait']);
  free(); await tick(); await tick(); assert.deepEqual(s.sent, ['one', 'two']);
  assert.deepEqual(s.rows(), ['one:sent', 'two:sent']);
  s.merge(s.server); assert.deepEqual(s.rows(), []); // the server's copies take over
});
test('the server\'s copy arrives before the answer: not drawn twice, and an older message with the same words doesn\'t count', async () => {
  const s = setup(); s.save('ok'); s.merge(s.server);
  let free; const gate = new Promise((r) => { free = r; });
  s.yd.csSend('chat:X', 'ok', async () => { const m = s.save('ok'); await gate; return { data: m.id }; });
  s.merge([s.server[0]]); assert.deepEqual(s.rows(), ['ok:sending']); // only yesterday's "ok"
  await tick(); s.merge(s.server); assert.deepEqual(s.rows(), []); free(); await tick(); assert.deepEqual(s.rows(), []);
});
test('same words twice: one saved copy takes the place of one message only', async () => {
  const s = setup(); s.merge([]);
  s.yd.csSend('chat:X', 'ok', async () => ({ data: s.save('ok').id })); await tick(); await tick();
  s.yd.csSend('chat:X', 'ok', () => new Promise(() => {})); await tick();
  s.merge(s.server); assert.deepEqual(s.rows(), ['ok:sending']);
});
test('new chats: the answer was lost but the message was saved. Try again doesn\'t send it twice', async () => {
  const s = setup(); s.merge([]); let n = 0;
  s.yd.csSend('chat:X', 'hi', async () => { n++; s.save('hi'); return { error: OFF }; }); await tick(); await tick();
  assert.deepEqual(s.rows(), ['hi:bad']);
  s.checkFails = true; s.yd.csRetry(s.yd['CS.rows[0].id']); await tick(); await tick(); assert.deepEqual(s.rows(), ['hi:bad']); assert.equal(n, 1); // can't check: not sent
  s.checkFails = false; s.yd.csRetry(s.yd['CS.rows[0].id']); await tick(); await tick(); assert.equal(n, 1); assert.deepEqual(s.rows(), []);
});
test('job chats: trying again uses the same id, and "already there" means sent', async () => {
  const s = setup('job:C'); const ids = [];
  s.yd.csSend('job:C', 'hi', async (r) => { ids.push(r.id); return { error: ids.length === 1 ? OFF : { code: '23505', message: 'duplicate key' } }; }); await tick();
  assert.deepEqual(s.rows(), ['hi:bad']); s.yd.csRetry(ids[0]); await tick(); await tick();
  assert.deepEqual(s.rows(), ['hi:sent']); assert.equal(ids[0], ids[1]); assert.match(ids[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('refused by Yoodle: the reason and Edit, safely escaped; the next message still goes', async () => {
  const s = setup();
  s.yd.csSend('chat:X', '<img src=x onerror=1> http://x.com', async () => ({ error: { code: 'P0001', message: 'Messages can only include links to yoodle.ca.' } }));
  s.yd.csSend('chat:X', 'fine', async () => ({ data: s.save('fine').id })); await tick(); await tick();
  const h = s.yd.csHtml('chat:X'); assert.match(h, /Not sent\. Messages can only include links/); assert.match(h, /csEdit/); assert.doesNotMatch(h, /csRetry|<img/);
  assert.match(s.rows()[1], /^fine:sent/); assert.equal(s.yd.csHtml('chat:OTHER'), '');
});
test('a message that arrives while an older load is on its way stays, in the right place', () => {
  const s = setup(); const m = (id, min) => ({ id, body: id, sender_id: 'SAM', created_at: new Date(Date.now() - min * 6e4).toISOString() });
  s.merge([m('a', 9)]); s.yd.csIn('chat:X', m('b', 1), () => '');
  assert.deepEqual(s.merge([m('a', 9)]), ['a', 'b']); assert.deepEqual(s.merge([m('a', 9), m('b', 1), m('c', 0)]), ['a', 'b', 'c']);
});
test('signed out while sending: forgotten', async () => {
  const s = setup(); let free; s.yd.csSend('chat:X', 'hi', () => new Promise((r) => { free = r; })); await tick();
  s.yd.csReset(); free({ data: 'S1' }); await tick(); await tick(); assert.deepEqual(s.rows(), []); assert.deepEqual(s.toasts, []);
});
test('new chats: the chat never loaded, the answer was lost but the message was saved. Try again doesn\'t send it twice', async () => {
  const old = { id: 'OLD', kind: 'text', body: 'hi', sender_id: 'ME', created_at: new Date(Date.now() - 6e5).toISOString() };
  for (const saved of [true, false]) {
    const s = setup(); let n = 0; s.server.push(old);
    s.yd.csSend('chat:X', 'hi', async () => { n++; if (n > 1) return { data: s.save('hi').id }; if (saved) s.save('hi'); return { error: OFF }; }); await tick(); await tick();
    s.yd.csRetry(s.yd['CS.rows[0].id']); await tick(); await tick();
    assert.equal(n, saved ? 1 : 2); assert.equal(s.server.length, 2); // an older "hi" doesn't count as this one
  }
});
test('no answer at all: counts as failed and stopped, and the next message still goes', async () => {
  const s = setup('chat:X', { setTimeout: (f, ms) => setTimeout(f, ms >= 1000 ? 5 : ms), clearTimeout, AbortController }); s.merge([]); let stopped = false;
  const never = { abortSignal: (sig) => { sig.addEventListener('abort', () => { stopped = true; }); return never; }, then: () => {} };
  s.yd.csSend('chat:X', 'stuck', () => never);
  s.yd.csSend('chat:X', 'next', async () => ({ data: s.save('next').id }));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(s.rows(), ['stuck:bad', 'next:sent']); assert.equal(stopped, true); assert.match(s.yd.csHtml('chat:X'), /csRetry/);
});
