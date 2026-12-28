// The chat a tapped notification or link leads to (js/session.js _takeChatLand, js/native-push.js npCanOpen; yoodle-docs #113).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const FILES = ['core-config.js', 'core-state.js', 'core-ui.js', 'session.js', 'native-push.js'];
const app = (pending = {}, saved) => load(FILES, { setup: (ctx) => { Object.assign(ctx, pending); if (saved) ctx.localStorage.setItem('yoodle_chat_land', JSON.stringify(saved)); } });
const take = (yd) => { const l = yd['_takeChatLand()']; return l && { ...l }; };

test('a tapped notification: once, and it wins over a link saved earlier', () => {
  const yd = app({ _pendingChatId: 'N' }, { t: 'OLD', c: 'C', ts: Date.now() });
  assert.deepEqual(take(yd), { n: 'N' });
  assert.equal(take(yd), null);
});
test('job chat, private chat and group links saved before sign-in', () => {
  assert.deepEqual(take(app({}, { t: 'T', c: 'C', ts: Date.now() })), { t: 'T', c: 'C' });
  assert.deepEqual(take(app({}, { n: 'N', ts: Date.now() })), { n: 'N' });
  assert.deepEqual(take(app({}, { g: 'G', ts: Date.now() })), { g: 'G' });
});
test('a saved link older than 7 days, or a normal start: nothing to open', () => {
  assert.equal(take(app({}, { t: 'T', ts: Date.now() - 8 * 864e5 })), null);
  assert.equal(take(app()), null);
});
test('a tap during the start-up checks waits: the chat id is kept, nothing opens', () => {
  const yd = app();
  yd['(()=>{sb={};me={id:"ME"};_appStarting=true;__opened=0;openChatFromNotification=()=>{__opened++;};})()'];
  yd['npOnClick({additionalData:{task_id:"T",conversation_id:"C"}})'];
  assert.equal(yd.__opened, 0);
  assert.deepEqual(take(yd), { t: 'T', c: 'C' });
  yd['(()=>{_appStarting=false;})()']; yd['npOnClick({additionalData:{task_id:"T",conversation_id:"C"}})'];
  assert.equal(yd.__opened, 1);
});
