// Business rules: prices, categories, ID verification states, addresses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'core-address.js', 'listings.js', 'map.js', 'find-helper.js',
  'home-services.js', 'id-verification.js', 'job-post.js', 'helper-profile.js']);

test('hsvcMoney: whole dollars stay whole, cents always show two digits', () => {
  assert.equal(yd.hsvcMoney(5), '$5');
  assert.equal(yd.hsvcMoney('12'), '$12');
  assert.equal(yd.hsvcMoney(5.5), '$5.50');
  assert.equal(yd.hsvcMoney(0.1 + 0.2), '$0.30', 'no floating-point noise like $0.30000000000000004');
  assert.equal(yd.hsvcMoney(0), '$0');
});

test('normalizeCategory: old categories map to the current ones', () => {
  const expect = { handyman: 'assembly', tech: 'assembly', garden: 'yard', cleaning: 'errands', petcare: 'errands', childcare: 'errands', moving: 'moving' };
  for (const [from, to] of Object.entries(expect)) assert.equal(yd.normalizeCategory(from), to, from);
  assert.equal(yd.normalizeCategory(undefined), 'other');
  assert.equal(yd.normalizeCategory(''), 'other');
  assert.equal(yd.normalizeCategory('tutoring'), 'tutoring', 'unknown categories pass through unchanged');
});

test('ysKey: helper category names match whatever the case, spaces or old name', () => {
  assert.equal(yd.ysKey('  Assembly '), 'handyman');
  assert.equal(yd.ysKey('YARD'), 'yard & garden');
  assert.equal(yd.ysKey('Moving'), 'moving & lifting');
  assert.equal(yd.ysKey('Tutoring'), 'tutoring');
  assert.equal(yd.ysKey(null), '');
});

test('idvState: every ID verification state', () => {
  assert.equal(yd.idvState(null), 'new');
  assert.equal(yd.idvState({}), 'new');
  assert.equal(yd.idvState({ status: 'verified', paid_at: 'x', attempts_used: 3, max_attempts: 3 }), 'verified', 'verified wins over used-up attempts');
  assert.equal(yd.idvState({ status: 'processing' }), 'processing');
  assert.equal(yd.idvState({ paid_at: 'x', attempts_used: 0, max_attempts: 2 }), 'paid');
  assert.equal(yd.idvState({ paid_at: 'x', attempts_used: 1, max_attempts: 2, status: 'requires_input' }), 'retry');
  assert.equal(yd.idvState({ paid_at: 'x', attempts_used: 2, max_attempts: 2, status: 'requires_input' }), 'used_up', 'no retry once attempts are used up');
});

test('community and agency jobs are recognised; pay and company text', () => {
  assert.equal(yd.isCommunityJob({ type: 'community_job' }), true);
  assert.equal(yd.isCommunityJob({ type: 'task' }), false);
  assert.equal(yd.isAgencyJob({ url: 'https://x' }), true);
  assert.equal(yd.isAgencyJob({ type: 'task' }), false);
  assert.equal(yd.agencyPay({ price: 22 }), '$22/hr');
  assert.equal(yd.agencyPay({ price: null }), 'See details');
  assert.equal(yd.jobPay({ price: 40 }), '$40');
  for (const price of [null, undefined, 0, '0']) assert.equal(yd.jobPay({ price, type: 'partner_role' }), 'See details');
  assert.equal(yd.communityCompany({ description: 'Acme Movers · Etobicoke\nWe need help' }), 'Acme Movers');
  assert.equal(yd.communityCompany({ description: '' }), 'the employer');
  assert.equal(yd.communityCompany({ description: 'x'.repeat(101) }), 'the employer', 'a long first line isn\'t a company name');
});

test('addrDisplay: drops empty and repeated parts', () => {
  assert.equal(yd.addrDisplay(['12 Main St', '', 'Toronto', 'Toronto', 'ON', null]), '12 Main St, Toronto, ON');
});

// Address search results (OpenStreetMap / Nominatim format)
const osm = (address, display_name = 'fallback one, two, three, four') => ({ address, display_name });

test('jobAddrText: the address saved with a job', () => {
  assert.equal(yd.jobAddrText(osm({ house_number: '373', road: 'King St W', suburb: 'Entertainment District', city: 'Toronto', state_code: 'ON' })),
    '373 King St W, Entertainment District, Toronto, ON');
  assert.equal(yd.jobAddrText(osm({ road: 'Queen St E', city: 'Toronto', state: 'Ontario' })), 'Queen St E, Toronto, Ontario');
  assert.equal(yd.jobAddrText(osm({ suburb: 'Toronto', city: 'Toronto', state_code: 'ON' })), 'Toronto, ON', 'no repeats');
  assert.equal(yd.jobAddrText(osm({})), 'fallback one, two, three', 'nothing usable: first three parts of the full name');
});

test('jobAddrFormat: main line and sub line for the address picker', () => {
  const r = yd.jobAddrFormat(osm({ house_number: '10', road: 'Bay St', suburb: 'Downtown', city: 'Toronto', state: 'Ontario', country_code: 'ca' }));
  assert.deepEqual({ ...r }, { main: '10 Bay St', sub: 'Downtown, Toronto, Ontario, CA' });
  const bare = yd.jobAddrFormat(osm({}, 'Somewhere, Canada'));
  assert.deepEqual({ ...bare }, { main: 'Somewhere', sub: 'Somewhere, Canada' });
});

test('hpIsVagueItem: a helper must pick more than a whole city as their area', () => {
  assert.equal(yd.hpIsVagueItem({ addresstype: 'city' }), true);
  assert.equal(yd.hpIsVagueItem({ addresstype: 'province' }), true);
  assert.equal(yd.hpIsVagueItem({ addresstype: 'road' }), false);
  assert.equal(yd.hpIsVagueItem({ address: { city: 'Toronto' } }), true);
  assert.equal(yd.hpIsVagueItem({ address: { postcode: 'M5V 2T6' } }), false);
  assert.equal(yd.hpIsVagueItem({ address: { neighbourhood: 'Liberty Village' } }), false);
  assert.equal(yd.hpIsVagueItem(null), true);
});
