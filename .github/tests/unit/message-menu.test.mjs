// Replies and reactions in chats: js/message-menu.js, js/reactions.js (the menu itself needs a real page)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const T = new Date().toISOString();
function app(chat, answers = {}) {
  const asked = [];
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'reactions.js', 'message-menu.js'], {
    setup: ctx => {
      ctx.ncChatId = () => chat;
      ctx.CSS = { escape: x => x };
      ctx._csKey = () => ctx.key || 'k1';
      ctx.fakeSb = { from(table) {
        const q = { select: () => q, eq: () => q, delete: () => { asked.push(['delete', table]); return q; }, upsert: r => { asked.push(['upsert', table, r]); return q; },
          in: (_, ids) => { asked.push(['in', table, [...ids]]); return q; }, then: f => f(answers[table] || { data: [] }) };
        return q; } };
    },
  });
  yd['sb=fakeSb,me={id:"me"},activeChatOtherName="Sam <b>"'];
  return { yd, asked };
}
const m = (id, sender_id, body, reply_to) => ({ id, sender_id, body, reply_to, created_at: T });

test('a reply shows who and what it answers, escaped', async () => {
  const { yd, asked } = app(null);
  const all = [m('a', 'sam', '<i>hi'), m('b', 'me', 'yes', 'a')];
  await yd.mmLoad(all);
  assert.equal(asked.length, 0); // nothing to look up
  assert.match(yd.mmQuote(all[1], true), /Sam &lt;b&gt;.*&lt;i&gt;hi/);
  assert.equal(yd.mmQuote(all[0], false), '');
});
test('a quoted message that isn\'t loaded is asked for once, in the right table', async () => {
  for (const [chat, table] of [[null, 'messages'], ['g', 'chat_messages']]) {
    const { yd, asked } = app(chat), r = m('b', 'sam', 'yes', 'old');
    await yd.mmLoad([r]); await yd.mmLoad([r]);
    assert.deepEqual(asked, [['in', table, ['old']]]);
    assert.match(yd.mmQuote(r, false), /Message not available/);
  }
});
test('a reply never goes to another chat, and only once', () => {
  const { yd } = app(null);
  yd.mmReplySet({ id: 'a', who: 'Sam', text: 'hi' });
  assert.equal(yd.mmTake().id, 'a');
  assert.equal(yd.mmTake(), null);
  yd.mmReplySet({ id: 'a', who: 'Sam', text: 'hi' });
  yd['key="k2"'];
  assert.equal(yd.mmTake(), null);
});
test('reactions: job chats and private chats each have their own table; an error puts the old one back', async () => {
  for (const [chat, table] of [[null, 'message_reactions'], ['g', 'chat_message_reactions']]) {
    const { yd, asked } = app(chat);
    await yd.rxSet('a', 'up');
    assert.equal(asked[0][1], table);
    assert.equal(yd.rxMine('a'), 'up');
  }
  const { yd } = app(null, { message_reactions: { error: { message: 'no' } } });
  await yd.rxSet('a', 'up');
  assert.equal(yd.rxMine('a'), null);
});
