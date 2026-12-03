// App version check (js/native-app.js): "min" (App Store version) and "min_build" (TestFlight builds, 2 Dec 2026).
// Every TestFlight build is version 1.0, so only min_build can tell an old test build to update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

function setup(platform = 'ios') {
  const shown = [];
  const yd = load(['native-app.js'], {
    setup: (ctx) => { ctx.Capacitor = { isNativePlatform: () => false, getPlatform: () => platform, Plugins: {} }; ctx.shown = shown; },
  });
  // The screen and banner need a page: record which one would show instead (set inside the sandbox, like the other tests)
  yd["auShowRequired = (m) => { shown.push(AU.testflight ? 'testflight' : 'store'); AU.manifest = m; }"];
  yd["auShowBanner = () => shown.push('banner')"];
  return { yd, shown };
}
const manifest = (extra) => ({ min: '1.0', latest: '1.0', store: { ios: 'https://apps.apple.com/app/id6838532207' }, ...extra });

test('TestFlight build below min_build: blocked, button opens TestFlight', () => {
  const { yd, shown } = setup();
  yd.auVersionGate(manifest({ min_build: '7' }), '1.0', '6.1');
  assert.equal(yd.AU.blocked, true);
  assert.equal(yd.AU.testflight, true);
  assert.deepEqual(shown, ['testflight']);
  yd.auOpenStore();
  assert.equal(yd.location.href, 'itms-beta://');
});

test('build at or above min_build, or no min_build, or unknown build: not blocked', () => {
  for (const [m, build] of [[manifest({ min_build: '6.1' }), '6.1'], [manifest({ min_build: '6.1' }), '10.1'], [manifest(), '1.1'], [manifest({ min_build: '7' }), '']]) {
    const { yd, shown } = setup();
    yd.auVersionGate(m, '1.0', build);
    assert.equal(yd.AU.blocked, false, JSON.stringify([m.min_build, build]));
    assert.deepEqual(shown, []);
  }
});

test('build numbers compare as numbers, not text (10.1 is newer than 9.1)', () => {
  const { yd } = setup();
  yd.auVersionGate(manifest({ min_build: '10' }), '1.0', '9.1');
  assert.equal(yd.AU.testflight, true);
  const b = setup();
  b.yd.auVersionGate(manifest({ min_build: '9' }), '1.0', '10.1');
  assert.equal(b.yd.AU.blocked, false);
});

test('below "min" (App Store version) wins over min_build: button opens the App Store', () => {
  const { yd, shown } = setup();
  yd.auVersionGate({ ...manifest({ min_build: '7' }), min: '1.1', latest: '1.1' }, '1.0', '6.1');
  assert.equal(yd.AU.blocked, true);
  assert.equal(yd.AU.testflight, false);
  assert.deepEqual(shown, ['store']);
  yd.auOpenStore();
  assert.equal(yd.location.href, 'itms-apps://apps.apple.com/app/id6838532207');
});

test('Android ignores min_build (no TestFlight)', () => {
  const { yd } = setup('android');
  yd.auVersionGate(manifest({ min_build: '7' }), '1.0', '6');
  assert.equal(yd.AU.blocked, false);
});
