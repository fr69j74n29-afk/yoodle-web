// Asking to turn on notifications (js/push-ask.js): who is asked, how often, and which button.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 15) Chrome/143.0', PC = 'Mozilla/5.0 (Windows NT 10.0) Chrome/143.0';
function setup({ ua = PC, perm = 'default', tz = 'America/Toronto', app = null, touch = 0, standalone = false } = {}) {
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'push-prompts.js', 'push-ask.js'], {
    setup: (ctx) => {
      ctx.navigator = { userAgent: ua, maxTouchPoints: touch, standalone };
      if (perm) ctx.Notification = { permission: perm };
      ctx.Intl = { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: tz }) }) };
      if (app) ctx.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
      ctx.npPermission = () => app;
    },
  });
  yd["me={id:'ME'},myProfileId='ME'"];
  return yd;
}
const state = (o) => setup(o).paState();

test('the button for each device', () => {
  assert.equal(state(), 'ask');
  assert.equal(state({ perm: 'denied' }), 'blocked');
  assert.equal(state({ perm: 'granted' }), null, 'push is on: never asked');
  assert.equal(state({ perm: null }), null, 'a browser without notifications');
  assert.equal(state({ ua: IPHONE, perm: null }), 'iphone');
  assert.equal(state({ ua: IPHONE, perm: null, tz: 'Europe/Kyiv' }), 'home');
  assert.equal(state({ ua: IPHONE, standalone: true }), 'ask', 'on the Home Screen');
  assert.equal(state({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', perm: null, touch: 5 }), 'iphone', 'an iPad says it is a Mac');
  assert.equal(state({ ua: ANDROID }), 'android');
  assert.equal(state({ ua: ANDROID, perm: 'granted' }), null);
  assert.equal(state({ ua: ANDROID, perm: null }), 'android', 'inside Facebook or Instagram');
  assert.equal(state({ ua: ANDROID, tz: 'Asia/Manila' }), 'ask');
  assert.deepEqual(['default', 'denied', 'granted', 'unknown', 'unavailable'].map((p) => state({ app: p })), ['ask', 'blocked', null, null, null]);
});
test('Canada and the US by time zone', () => {
  for (const z of ['America/Vancouver', 'America/St_Johns', 'America/Montreal', 'America/Indiana/Knox', 'Pacific/Honolulu', 'US/Eastern', 'Canada/Pacific', 'UTC', '']) assert.equal(setup({ tz: z }).paInStores(), true, z);
  for (const z of ['America/Mexico_City', 'America/Sao_Paulo', 'America/Bogota', 'Europe/London', 'Asia/Kolkata']) assert.equal(setup({ tz: z }).paInStores(), false, z);
});
test('every time for the main actions, once a week for the rest', () => {
  const yd = setup();
  assert.equal(yd._paDue(true), 'ask'); assert.equal(yd._paDue(true), 'ask');
  assert.equal(yd._paDue(false), null, 'an ordinary message right after');
  yd['localStorage.setItem(PA_KEY,String(Date.now()-PA_WEEK-1))'];
  assert.equal(yd._paDue(false), 'ask'); assert.equal(yd._paDue(false), null);
});
test('blocked before: once a week, whatever they do', () => {
  for (const o of [{ perm: 'denied' }, { app: 'denied' }, { ua: ANDROID, perm: 'denied' }]) {
    const yd = setup(o); assert.ok(yd._paDue(true)); assert.equal(yd._paDue(true), null);
  }
});
test('signed out: nothing', () => { const yd = setup(); yd['me=null']; assert.equal(yd._paDue(true), null); });
