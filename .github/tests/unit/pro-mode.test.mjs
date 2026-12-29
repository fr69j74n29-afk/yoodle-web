// Pro mode (js/pro-mode.js): saving must never lose the licence or insurance, and the listing status text
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'pro-mode.js']);
const plain = (o) => JSON.parse(JSON.stringify(o));
const NOW = Date.parse('2026-12-29T17:00:00Z');
const pro = { trades: ['plumber'], business_name: 'Old', service_radius_km: 25, address: '25 King St W, Toronto', lat: 43.6, lng: -79.3, status: 'approved', visible: true, expires_at: '2027-06-01T16:00:00Z', pro_terms_version: 'pro-2026-10' };
const cred = { licence_type: '306A', licence_body: 'Skilled Trades Ontario', licence_number: '123', insurer: 'Acme', insurance_expires: '2027-01-31' };

test('saving sends trade, address, licence and insurance back unchanged', () => {
  assert.deepEqual(plain(yd.pmSaveArgs(pro, cred, { name: 'New', bio: '', km: 50 })), {
    p_trades: ['plumber'], p_business_name: 'New', p_radius: 50, p_address: '25 King St W, Toronto', p_lat: 43.6, p_lng: -79.3, p_bio: null,
    p_licence_type: '306A', p_licence_body: 'Skilled Trades Ontario', p_licence_number: '123', p_insurer: 'Acme', p_insurance_expires: '2027-01-31',
    p_terms_version: 'pro-2026-10' });
});
test('no licence row: empty, not an error', () => {
  assert.equal(yd.pmSaveArgs(pro, null, { name: 'New', bio: 'x', km: 10 }).p_licence_number, null);
});
test('listing status', () => {
  const s = (o, lic) => yd.pmStatus({ ...pro, ...o }, !!lic, NOW).listing;
  assert.match(s({}), /^Live until Jun/);
  assert.equal(s({ visible: false }), 'Paused');
  assert.equal(s({ expires_at: '2026-12-01T00:00:00Z' }), 'Expired');
  assert.equal(s({ expires_at: null }), 'Expired');
  assert.equal(s({ status: 'pending' }), 'Waiting for approval');
  assert.equal(s({ status: 'suspended', visible: false }), 'Suspended');
});

const ph = load(['core-config.js', 'core-state.js', 'core-ui.js', 'core-address.js', 'map-pins.js', 'job-post.js', 'pro-mode.js', 'pro-map.js', 'pro-hire.js'], { now: '2026-12-29T12:00:00-05:00' });
test('Day help: says what is missing', () => {
  const d = { title: 'Demo helper', desc: 'Carry tiles', pay: 150, loc: { lat: 1 }, until: new Date() };
  assert.equal(ph.pmhDayError(d), '');
  assert.match(ph.pmhDayError({ ...d, title: 'a' }), /title/);
  assert.match(ph.pmhDayError({ ...d, desc: '' }), /details/);
  for (const pay of [0, 10001, NaN]) assert.match(ph.pmhDayError({ ...d, pay }), /pay/);
  assert.match(ph.pmhDayError({ ...d, loc: null }), /address/);
  assert.match(ph.pmhDayError({ ...d, until: null }), /last day/);
});
test('Offer dates and price', () => {
  const e = (o) => ph.pmhOfferError({ from: '2026-12-30', to: '2026-12-31', ask: false, rate: 500, ...o }, '2026-12-29', '2027-02-27');
  assert.equal(e({}), '');
  assert.equal(e({ ask: true, rate: 0 }), '');
  assert.match(e({ from: '2026-12-28' }), /past/);
  assert.match(e({ to: '2026-12-29' }), /on or after/);
  assert.match(e({ to: '2027-03-01' }), /60 days/);
  assert.match(e({ rate: 0 }), /day rate/);
  assert.match(e({ to: '' }), /dates/);
});
test('Offer trades: mine first, never another licensed trade', () => {
  const all = { plumber: { label: 'Plumber', lic: true }, hvac: { label: 'HVAC', lic: true }, roofer: { label: 'Roofer' }, drywall: { label: 'Drywall' } };
  assert.deepEqual(plain(ph.pmhTrades(['plumber'], all)), ['plumber', 'drywall', 'roofer']);
});
test('Offer price text', () => {
  assert.equal(ph.pmhOfferPrice({ day_rate: null }), 'Price on request');
  assert.equal(ph.pmhOfferPrice({ day_rate: 1200, crew_size: 2, rate_basis: 'crew' }), '$1,200 a day for the crew');
  assert.equal(ph.pmhOfferPrice({ day_rate: 400, crew_size: 1, rate_basis: 'person' }), '$400 a day');
});
test('Offer: tells me when other pros can not see it', () => {
  const s = (o) => ph.pmhUnseen({ ...pro, ...o }, NOW);
  assert.equal(s({}), '');
  assert.match(s({ status: 'pending' }), /approved/);
  assert.match(s({ visible: false }), /paused/);
  assert.match(s({ expires_at: '2026-12-01T00:00:00Z' }), /expired/);
  assert.match(s({ lat: null }), /address/);
});
test('Editing an offer that already started: first day becomes today', () => {
  assert.equal(ph.pmhOfferFrom({ available_from: '2026-12-27' }, '2026-12-29'), '2026-12-29');
  assert.equal(ph.pmhOfferFrom({ available_from: '2027-01-02' }, '2026-12-29'), '2027-01-02');
});
