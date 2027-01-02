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

// One live update per app version (5 Dec 2026): after a native change (app 1.1), 1.0 phones must keep getting 1.0 bundles.
const b = (version, min_native) => ({ version, url: `https://example.invalid/${version}.zip`, checksum: 'x', min_native });

test('bundles: each phone picks the entry for its own app version, else "bundle"', () => {
  const { yd } = setup();
  const m = { bundle: b('1.1.9', '1.1'), bundles: { '1.0': b('1.0.8', '1.0'), '1.1': b('1.1.9', '1.1') } };
  assert.equal(yd.auPickBundle(m, '1.0').version, '1.0.8');
  assert.equal(yd.auPickBundle(m, '1.0.2').version, '1.0.8'); // 1.0.x uses the 1.0 entry
  assert.equal(yd.auPickBundle(m, '1.1').version, '1.1.9');
  assert.equal(yd.auPickBundle(m, '1.2').version, '1.1.9'); // no entry: falls back to "bundle"
  assert.equal(yd.auPickBundle({ bundle: b('1.0.3', '1.0') }, '1.0').version, '1.0.3'); // today's format
  assert.equal(yd.auPickBundle({ bundle: null }, '1.0'), null);
  assert.equal(yd.auPickBundle({ bundle: b('1.0.3', '1.0'), bundles: 'oops' }, '1.0').version, '1.0.3');
});

test('bundles: a 1.0 phone downloads its 1.0 bundle, never the 1.1 one; the fallback is still guarded', async () => {
  const run = async (m, native) => {
    const { yd } = setup();
    const got = [];
    const U = { getNextBundle: async () => null, list: async () => ({ bundles: [] }),
      download: async (o) => { got.push(o.version); return { id: 'id-' + o.version }; }, next: async () => {} };
    await yd.auLiveUpdate(U, yd.auPickBundle(m, native), { bundle: { id: 'builtin', version: 'builtin' }, native }, native);
    return got;
  };
  const both = { bundle: b('1.1.9', '1.1'), bundles: { '1.0': b('1.0.8', '1.0'), '1.1': b('1.1.9', '1.1') } };
  assert.deepEqual([...await run(both, '1.0')], ['1.0.8']);
  assert.deepEqual([...await run(both, '1.1')], ['1.1.9']);
  // Old format with only a 1.1 bundle: a 1.0 phone skips it (min_native), as before
  assert.deepEqual([...await run({ bundle: b('1.1.9', '1.1') }, '1.0')], []);
});

// Hidden staging switch (5 Dec 2026, App Review 2.3.1): 7 taps only work for admins and test accounts.
function tapSetup({ admin = false, tester = false, signedIn = true } = {}) {
  const yd = load(['native-app.js'], {
    setup: (ctx) => {
      ctx.Capacitor = { isNativePlatform: () => false, getPlatform: () => 'ios', Plugins: {} };
      ctx.me = signedIn ? { id: 'u1', email: 'a@b.c' } : null;
      ctx.myProfileId = 'u1';
      ctx.sb = { from: (t) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (
        t === 'admin_users' ? { data: admin ? { email: 'a@b.c' } : null, error: null }
          : { data: { is_tester: tester }, error: null }) }) }) }) };
    },
  });
  yd["AU.plugin = { current: async () => ({ native: '1.0', bundle: { id: 'builtin' } }) }"];
  return yd;
}
async function tap7(yd) { for (let i = 0; i < 7; i++) await yd.appVerTap(); }

test('staging switch: a normal member tapping 7 times changes nothing', async () => {
  const yd = tapSetup();
  await tap7(yd);
  assert.equal(yd.auChannel(), 'production');
  const out = tapSetup({ signedIn: false });
  await tap7(out);
  assert.equal(out.auChannel(), 'production');
});

test('staging switch: admins and test accounts can turn it on, and anyone can turn it off', async () => {
  for (const who of [{ admin: true }, { tester: true }]) {
    const yd = tapSetup(who);
    await tap7(yd);
    assert.equal(yd.auChannel(), 'staging', JSON.stringify(who));
  }
  const yd = tapSetup();
  yd.localStorage.setItem('yoodle_update_channel', 'staging');
  await tap7(yd);
  assert.equal(yd.auChannel(), 'production');
});

// A separate "latest" for each store (30 Dec 2026): Android was told about 1.2.1, which only the App Store had.
test('latest_ios / latest_android: each phone follows its own store; without them "latest" counts', () => {
  const m = manifest({ min: '1.1', latest: '1.2', latest_ios: '1.2.1', latest_android: '1.2' });
  for (const [platform, native, want] of [['android', '1.2', []], ['android', '1.1', ['banner']], ['ios', '1.2', ['banner']], ['ios', '1.2.1', []]]) {
    const { yd, shown } = setup(platform);
    yd.auVersionGate(m, native, '99');
    assert.deepEqual(shown, want, platform + ' ' + native);
  }
  const old = setup('android');
  old.yd.auVersionGate(manifest({ latest: '1.3' }), '1.2', '99');
  assert.deepEqual(old.shown, ['banner']);
});

// "Yoodle has been updated" bar (30 Dec 2026)
test('refresh bar: offered once an update is downloaded or already waiting, dropped when the file goes back', async () => {
  const { yd, shown: ready } = setup();
  yd["auReady = (x) => { AU.ready = x; shown.push(x && x.version); }"];
  let waiting = null;
  const U = { getNextBundle: async () => waiting, list: async () => ({ bundles: [] }), download: async (o) => ({ id: 'id-' + o.version }), next: async (o) => { waiting = { id: o.id, version: '1.2.10' }; } };
  const cur = { bundle: { id: 'x', version: '1.2.9' }, native: '1.2' };
  await yd.auLiveUpdate(U, b('1.2.10', '1.2'), cur, '1.2');
  assert.equal(ready.at(-1), '1.2.10');
  await yd.auLiveUpdate(U, b('1.2.10', '1.2'), cur, '1.2'); // next check, still waiting
  assert.equal(ready.at(-1), '1.2.10');
  await yd.auLiveUpdate(U, b('1.2.9', '1.2'), cur, '1.2'); // pointed back at the one that's running
  assert.equal(ready.at(-1), null);
});

// A separate minimum for each store (31 Dec 2026): iPhone 1.2 must go to 1.2.1, which Google Play doesn't have.
test('min_ios / min_android: iPhone 1.2 is forced to 1.2.1, Android 1.2 is left alone', () => {
  const m = manifest({ min: '1.2', latest: '1.2', min_ios: '1.2.1', latest_ios: '1.2.1', min_android: '1.2', latest_android: '1.2' });
  for (const [platform, native, want] of [['ios', '1.1', true], ['ios', '1.2', true], ['ios', '1.2.1', false], ['ios', '1.3', false], ['android', '1.1', true], ['android', '1.2', false], ['android', '1.2.1', false]]) {
    const { yd, shown } = setup(platform);
    yd.auVersionGate(m, native, '99');
    assert.equal(yd.AU.blocked, want, platform + ' ' + native);
    assert.deepEqual(shown, want ? ['store'] : [], platform + ' ' + native);
  }
});

test('nobody is forced to a version their store does not have', () => {
  const cases = [
    { min: '1.2.1', latest: '1.2.1', latest_android: '1.2' },         // shared minimum too high for Google Play
    { min: '1.2', min_android: '1.3', latest: '1.2', latest_android: '1.2' }, // typo in min_android
    { min: '1.2.1' },                                                   // newest version unknown
  ];
  for (const c of cases) {
    const { yd, shown } = setup('android');
    yd.auVersionGate({ store: {}, ...c }, '1.2', '99');
    assert.equal(yd.AU.blocked, false, JSON.stringify(c));
    assert.deepEqual(shown, [], JSON.stringify(c));
  }
});

// Rhea, 1 Jan 2027: closing the banner only lasts until the app is opened again
test('the closed banner stays away while the app is open, and comes back when it is opened again, until the update', () => {
  const m = manifest({ min: '1.2', latest: '1.2', latest_ios: '1.2.2', latest_android: '1.2.2' });
  for (const platform of ['ios', 'android']) {
    const { yd, shown } = setup(platform);
    yd.document.getElementById = () => null;
    yd["auShowBanner = (m) => { AU.manifest = m; shown.push('banner'); }"];
    yd.localStorage.setItem('yoodle_update_banner_closed', '1.2.2'); // closed in an older version: doesn't count any more
    yd.auVersionGate(m, '1.2', '99'); assert.equal(shown.length, 1, platform);
    yd.auCloseBanner();
    yd.auVersionGate(m, '1.2', '99'); assert.equal(shown.length, 1); // a check while it's open
    yd.auBannerBack(); assert.equal(shown.length, 2); // opened again
    yd.auBannerBack(); assert.equal(shown.length, 2); // wasn't closed: nothing to do
    yd.auCloseBanner(); yd.auBannerBack(); assert.equal(shown.length, 3); // every time
    const done = setup(platform); done.yd.auVersionGate(m, '1.2.2', '99'); done.yd.auBannerBack();
    assert.deepEqual(done.shown, []); // updated
  }
});
