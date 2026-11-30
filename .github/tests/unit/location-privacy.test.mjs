// Location privacy and distances. privacy.html section 3 promises: "Job and helper pins on the map are shifted
// randomly by up to about 80 metres", and "Other users may see an approximate distance".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'listings.js', 'location.js']);
const TORONTO = [43.6532, -79.3832];

test('haversineKm: real distances', () => {
  assert.equal(yd.haversineKm(...TORONTO, ...TORONTO), 0);
  const ottawa = yd.haversineKm(...TORONTO, 45.4215, -75.6972);
  assert.ok(Math.abs(ottawa - 352) < 3, `Toronto → Ottawa should be about 352 km, got ${ottawa.toFixed(1)}`);
  const block = yd.haversineKm(43.6532, -79.3832, 43.6541, -79.3832); // 0.0009° north
  assert.ok(Math.abs(block - 0.1) < 0.005, `0.0009° of latitude is about 100 m, got ${(block * 1000).toFixed(0)} m`);
});

test('fuzzyCoords: pins move, never more than ~80 m north/south or east/west of the real spot', () => {
  let moved = 0, maxNS = 0, maxEW = 0;
  for (let i = 0; i < 5000; i++) {
    const [lat, lng] = yd.fuzzyCoords(...TORONTO);
    const ns = yd.haversineKm(TORONTO[0], TORONTO[1], lat, TORONTO[1]) * 1000;
    const ew = yd.haversineKm(TORONTO[0], TORONTO[1], TORONTO[0], lng) * 1000;
    maxNS = Math.max(maxNS, ns); maxEW = Math.max(maxEW, ew);
    if (ns > 1 || ew > 1) moved++;
  }
  assert.ok(maxNS <= 80 && maxEW <= 80, `shifted up to ${maxNS.toFixed(0)} m N/S and ${maxEW.toFixed(0)} m E/W (policy: about 80 m)`);
  assert.ok(moved > 4900, 'almost every pin is moved away from the exact address');
});

test('jobPinCoords: a job keeps the same shifted spot (the pin doesn\'t jump around while you look at it)', () => {
  const job = { id: 'j1', lat: TORONTO[0], lng: TORONTO[1], type: 'task' };
  const a = [...yd.jobPinCoords(job)], b = [...yd.jobPinCoords(job)]; // copied out of the sandbox, so they compare by value
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, TORONTO, 'a member\'s job is not shown at its exact address');
});

test('jobPinCoords: community / company jobs show their exact (public) address', () => {
  const job = { id: 'c1', lat: '43.65', lng: '-79.38', type: 'community_job' };
  assert.deepEqual([...yd.jobPinCoords(job)], [43.65, -79.38]);
});
