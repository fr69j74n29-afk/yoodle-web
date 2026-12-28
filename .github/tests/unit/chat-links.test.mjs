// "Reply" in an email opens the app at that chat (js/session.js chatAppLink, the phone's link rules; yoodle-docs #114).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../load.mjs';

const T = '33333333-3333-4333-8333-333333333333', C = '44444444-4444-4444-8444-444444444444', URL1 = `https://yoodle.ca/chat/?task_id=${T}&conv_id=${C}`;
function app(state) {
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'session.js'], { setup: (ctx) => { ctx.__in = state; } });
  yd[`(()=>{sb={auth:{getSession:async()=>({data:{session:__in==='out'?null:{}}})}};me=__in==='open'?{id:'ME'}:null;_appStarting=__in==='starting';__opened=[];_openChatLand=l=>{__opened.push(l.t+l.c);};toast=()=>{};})()`];
  return yd;
}
test('only chat links; an invitation, sign-in or look-alike address is left alone', () => {
  const yd = app('open');
  for (const u of ['https://yoodle.ca/connect/?c=1', 'ca.yoodle.app://auth?code=1', `https://yoodle.ca.evil.com/chat/?task_id=${T}`, `https://yoodle.ca/chatty/?task_id=${T}`, 'https://yoodle.ca/', null]) assert.equal(yd.chatAppLink(u), false);
  assert.equal(yd.chatAppLink('https://yoodle.ca/chat/?task_id=123'), true); assert.equal(yd.__opened.length, 0);
});
test('app open: the chat opens, once for a link reported twice, and not again after a page reload', () => {
  const yd = app('open');
  yd.chatAppLink(URL1, true); yd.chatAppLink(URL1); assert.deepEqual([...yd.__opened], [T + C]);
  yd['(()=>{_chatLinkLast={u:null,at:0};})()']; yd.chatAppLink(URL1, true); assert.equal(yd.__opened.length, 1); // getLaunchUrl() after a reload
  yd.chatAppLink(URL1); assert.equal(yd.__opened.length, 2); // tapped again later
});
test('still starting: opens after the checks. Signed out: kept through sign-in', async () => {
  for (const st of ['starting', 'out']) {
    const yd = app(st); yd.chatAppLink(URL1); await new Promise((r) => setImmediate(r));
    assert.equal(yd.__opened.length, 0); assert.equal(!!yd["localStorage.getItem('yoodle_chat_land')"], st === 'out');
    assert.deepEqual({ ...yd['_takeChatLand()'] }, { t: T, c: C }); assert.equal(yd['_takeChatLand()'], null);
  }
});
test('the phone\'s link rules: iPhone and Android open /chat/', () => {
  const root = new URL('../../../', import.meta.url), c = JSON.parse(readFileSync(new URL('.well-known/apple-app-site-association', root))).applinks.details[0].components;
  assert.deepEqual(c.map((x) => x['/']), ['/connect/', '/chat/']); assert.equal(c[1]['?'].task_id.length, T.length);
  assert.match(readFileSync(new URL('mobile/android/app/src/main/AndroidManifest.xml', root), 'utf8'), /android:host="yoodle\.ca" android:path="\/chat\/"/);
});
