// Photos in chats: which ones are shown, hidden behind a button, or gone because I reported them (js/chat-photos.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const ME = 'me', PHOTO = { id: 'p1', sender_id: 'sam', path: 'sam/chat/g/1.jpg', width: 800, height: 600, deleted_at: null };
const MSG = { id: 'm1', kind: 'text', sender_id: 'sam', body: '📷 Photo', created_at: new Date().toISOString() };

// A pretend database: answers by table or function name, and remembers what was asked
function app(answers = {}, group = true) {
  const calls = [];
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'account-checks.js', 'chat-photos.js', 'report-block.js'], {
    setup: ctx => {
      ctx.ncChatId = () => (group ? 'g' : null);
      ctx.grActive = () => group;
      ctx.GR = { names: { sam: 'Sam <b>' } };
      ctx.reloads = 0;
      ctx.loadChatMessages = () => { ctx.reloads++; };
      ctx.calls = calls;
      ctx.fakeSb = {
        from(table) { const q = { select: () => q, eq: () => q, in: () => q, not: () => q, maybeSingle: () => q, insert: () => { calls.push(['insert', table]); return q; }, then: f => f(answers[table] || { data: [] }) }; return q; },
        rpc: async (fn, args) => { calls.push([fn, args]); return answers[fn] || { data: null }; },
      };
    },
  });
  yd['sb=fakeSb,me={id:"me"},activeChatConvId="job1",activeChatOtherName="Sam"'];
  yd['CP.on=true,CP.owner="me",_cpYoodle=()=>false']; // the stand-in page says yes to every class
  return { yd, calls };
}
const html = (yd, m = MSG, isMe = false) => yd.cpMsgHtml(m, isMe, '');
const rows = { chat_photos: { data: [{ ...PHOTO, chat_message_id: 'm1', message_id: 'm1' }] } };

test('group: a photo from someone who isn\'t my contact waits for a tap', async () => {
  const { yd, calls } = app({ ...rows, chat_photo_from: { data: [] } });
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /Show photos from Sam &lt;b&gt;/);
  assert.match(html(yd), /Report photo/);
  assert.doesNotMatch(html(yd), /cp-ph/);
  await yd.cpShow({ dataset: { by: 'sam' } });
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['chat_photo_show_from', { p_chat: 'g', p_sender: 'sam' }]);
  assert.match(html(yd), /class="cp-ph"/);
});

test('group: a contact\'s photo is shown right away, without Report photo under it', async () => {
  const { yd } = app({ ...rows, chat_photo_from: { data: ['sam'] } });
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /class="cp-ph"/);
  assert.doesNotMatch(html(yd), /Report photo/); // in its menu (js/message-menu.js) and full screen, not under it
});

test('group: no answer about my contacts means not shown', async () => {
  const { yd } = app({ ...rows, chat_photo_from: { error: { message: 'offline' } } });
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /cp-hide/);
});

test('group: after a failed answer, Show photos from one person brings my contacts\' photos back too', async () => {
  const answers = { ...rows, chat_photo_from: { error: { message: 'offline' } } };
  const { yd } = app(answers);
  await yd.cpLoad([MSG]);
  answers.chat_photo_from = { data: ['sam', 'ana'] };
  await yd.cpShow({ dataset: { by: 'sam' } });
  await yd.cpLoad([MSG]); // the reload cpShow() asks for
  assert.ok(yd['CP.from.g.has("ana")']);
  assert.match(html(yd), /class="cp-ph"/);
});

test('a photo an admin removed is gone the next time the chat loads', async () => {
  const answers = { ...rows, chat_photo_from: { data: ['sam'] } };
  const { yd } = app(answers);
  await yd.cpLoad([MSG]);
  yd['CP.urls["sam/chat/g/1.jpg"]="blob:x"'];
  assert.match(html(yd), /class="cp-ph"/);
  answers.chat_photos = { data: [{ ...PHOTO, chat_message_id: 'm1', deleted_at: '2026-12-26T12:00:00Z' }] };
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /Photo deleted/);
  assert.equal(yd['Object.keys(CP.urls).length'], 0);
});

test('private chat: shown right away, nothing asked about contacts', async () => {
  const { yd, calls } = app(rows);
  yd['grActive=()=>false'];
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /class="cp-ph"/);
  assert.ok(!calls.some(c => c[0] === 'chat_photo_from'));
});

test('job chat: still waits for "Show photos in this chat"', async () => {
  const { yd } = app({ ...rows, chat_photo_views: { data: null } }, false);
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /Show photos in this chat/);
});

test('my own photo: shown, nothing to report', async () => {
  const { yd } = app({ chat_photos: { data: [{ ...PHOTO, sender_id: ME, chat_message_id: 'm1' }] } });
  await yd.cpLoad([MSG]);
  assert.match(html(yd, { ...MSG, sender_id: ME }, true), /class="cp-ph"/);
  assert.doesNotMatch(html(yd, { ...MSG, sender_id: ME }, true), /Report photo/);
});

test('a photo I reported stays hidden the next time too', async () => {
  const { yd } = app({ ...rows, chat_photo_from: { data: ['sam'] }, reports: { data: [{ photo_id: 'p1' }] } });
  await yd.cpLoad([MSG]);
  assert.match(html(yd), /You reported this photo/);
  assert.doesNotMatch(html(yd), /cp-ph/);
});

test('Report photo reports exactly that photo and hides it at once', async () => {
  const { yd, calls } = app({ ...rows, chat_photo_from: { data: ['sam'] } });
  await yd.cpLoad([MSG]);
  yd['openOv=()=>{},closeOv=()=>{},toast=()=>{},doBlock=()=>{}'];
  yd.cpReport({ dataset: { cp: 'm1' } });
  assert.equal(yd['_report.photoId'], 'p1');
  assert.equal(yd['_report.reportedId'], 'sam');
  await yd.submitReport();
  assert.equal(calls.at(-1)[0], 'chat_photo_report');
  assert.equal(calls.at(-1)[1].p_photo, 'p1');
  assert.ok(!calls.some(c => c[0] === 'insert'));
  assert.match(html(yd), /You reported this photo/);
  assert.equal(yd.reloads, 1);
});

test('sending: iPhone from app 1.2.1 on; Android and the website always', async () => {
  const can = (platform, version) => load(['core-config.js', 'core-state.js', 'core-ui.js', 'native-app.js', 'chat-photos.js'], {
    setup: ctx => { if (platform) ctx.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform, Plugins: { App: { getInfo: async () => ({ version }), addListener() {} } } }; },
  })['_cpCanSend()'];
  assert.equal(await can('ios', '1.1'), false);
  assert.equal(await can('ios', '1.2'), false);
  assert.equal(await can('ios', '1.2.1'), true);
  assert.equal(await can('ios', '1.3'), true);
  assert.equal(await can('android', '1.2'), true);
  assert.equal(await can(null), true);
});
