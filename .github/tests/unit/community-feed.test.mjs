// Community feed (js/community-feed.js): who has it, and what a card shows
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

function app(enabled) {
  const calls = [];
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'core-address.js', 'navigation.js', 'chat-photos.js', 'community-feed.js'], {
    setup: ctx => { ctx.fakeSb = { rpc: async (fn, a) => { calls.push([fn, a]); return fn === 'community_enabled' ? enabled : { data: null }; } }; },
  });
  yd['sb=fakeSb,me={id:"me"},myProfileId="me"'];
  return { yd, calls };
}
const POST = { kind: 'post', id: 'p1', by: 'u1', name: 'Pat <b>', body: '<img src=x>', photo: null, comments: 1, mine: false, can_delete: false, at: new Date().toISOString() };

test('only members with the switch have the feed; no answer means no', async () => {
  for (const [answer, on] of [[{ data: true }, true], [{ data: false }, false], [{ data: null, error: { message: 'x' } }, false]]) {
    const { yd } = app(answer);
    await yd.cfInit();
    assert.equal(yd.cfOn(), on);
    assert.equal(yd.bmHasFeed(), on);
  }
});

test('not for guests, and gone after signing out', async () => {
  const { yd } = app({ data: true });
  await yd.cfInit();
  yd['window._appGuest=true'];
  assert.equal(yd.cfOn(), false);
  yd['window._appGuest=false'];
  yd['browseMode="community",CF.items=[1]'];
  yd.cfReset();
  assert.equal(yd.cfOn(), false);
  assert.equal(yd['CF.items.length'], 0);
  assert.equal(yd['browseMode'], 'map');
});

test('what members write is shown as text, never as HTML', () => {
  const { yd } = app({ data: true });
  const h = yd.cfCard(POST);
  assert.match(h, /&lt;img src=x&gt;/);
  assert.match(h, /Pat &lt;b&gt;/);
  assert.doesNotMatch(h, /<img src=x>/);
});

test('Report on someone else\'s post, Delete on mine, both for an admin', () => {
  const { yd } = app({ data: true });
  const has = x => { const h = yd.cfCard({ ...POST, ...x }); return [/Report/.test(h), /Delete/.test(h)]; };
  assert.deepEqual(has({}), [true, false]);
  assert.deepEqual(has({ mine: true, can_delete: true }), [false, true]);
  assert.deepEqual(has({ can_delete: true }), [true, true]);
});
