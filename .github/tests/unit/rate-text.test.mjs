// A helper's rate (js/core-ui.js rateText): "Free" only when they chose it
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const { rateText } = load(['core-config.js', 'core-state.js', 'core-ui.js']);

test('free only when chosen', () => {
  assert.equal(rateText('free', null), 'Free of charge');
  assert.equal(rateText('free', 20, true), 'Free');
  for (const t of ['ask', 'hourly', 'daily', 'flat', null, undefined]) for (const r of [null, undefined, 0]) assert.equal(rateText(t, r), 'Ask for price');
});
test('prices, long and short', () => {
  assert.equal(rateText('ask', 35), 'Ask for price');
  assert.equal(rateText('hourly', 35), '$35 / hour');
  assert.equal(rateText('hourly', '35', true), '$35/hr');
  assert.equal(rateText('daily', 200, true), '$200/day');
  assert.equal(rateText('flat', 60), '$60 flat rate');
});
