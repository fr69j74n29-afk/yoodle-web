// Device signals (js/device-signals.js). Apple never allows fingerprinting in apps, even for fraud prevention
// (App Review guideline 5.1.2(iii)), so the app must send no fingerprint hash and never draw the hidden canvas.
// privacy.html section 1 says the fingerprint is made on the website only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

// Loads the file with a fake Supabase and signed-in member; dsCheck's delayed call is collected in `later`.
function setup({ app = null, error = null } = {}) {
  const calls = [], later = [], made = [];
  const yd = load(['device-signals.js'], {
    setup: (ctx) => {
      if (app) ctx.Capacitor = { isNativePlatform: () => true, getPlatform: () => app };
      ctx.sb = { rpc: async (name, args) => { calls.push({ name, args }); return error ? { error: { message: error } } : { data: null }; } };
      ctx.me = { id: 'member-1' };
      ctx.yAnonId = () => 'device-1';
      ctx.setTimeout = (fn) => { later.push(fn); return 1; };
      const create = ctx.document.createElement;
      ctx.document.createElement = (tag) => { made.push(tag); return create(tag); };
    },
  });
  const run = async () => { yd.dsCheck(); while (later.length) await later.shift()(); };
  return { yd, calls, made, run, store: yd.localStorage };
}

test('iOS app: no fingerprint hash and no canvas, only device ID, time zone, language and screen', async () => {
  const { calls, made, run } = setup({ app: 'ios' });
  await run();
  assert.equal(calls.length, 1);
  const a = calls[0].args;
  assert.equal(calls[0].name, 'log_device_signal');
  assert.equal(a.p_fp_hash, null, 'the app must not send a fingerprint (Apple 5.1.2(iii))');
  assert.equal(a.p_device_id, 'device-1');
  assert.equal(a.p_platform, 'ios');
  assert.equal(a.p_reason, 'signin');
  assert.ok(a.p_screen && a.p_language);
  assert.deepEqual(made, [], 'no canvas or WebGL context in the app');
});

test('Android app: also no fingerprint, and the platform says android (not ios)', async () => {
  const { calls, made, run } = setup({ app: 'android' });
  await run();
  assert.equal(calls[0].args.p_fp_hash, null);
  assert.equal(calls[0].args.p_platform, 'android');
  assert.deepEqual(made, []);
});

test('website: fingerprint hash is sent (32 hex characters), platform web', async () => {
  const { calls, run } = setup();
  await run();
  assert.match(String(calls[0].args.p_fp_hash), /^[0-9a-f]{32}$/);
  assert.equal(calls[0].args.p_platform, 'web');
});

test('after a failed call, no new try for an hour (not one failing request per tab switch)', async () => {
  const { calls, run, store } = setup({ app: 'ios', error: 'function missing' });
  await run();
  await run();
  await run();
  assert.equal(calls.length, 1, 'only the first call is made while paused');
  assert.ok(Number(store.getItem('yoodle_ds_retry')) > Date.now(), 'pause saved');
});

test('after a successful call, nothing more is sent until the next day', async () => {
  const { calls, run } = setup({ app: 'ios' });
  await run();
  await run();
  assert.equal(calls.length, 1);
});
