// Dates and times members see: "5m ago", notification expiry, job expiry reminders, the contact-limit message.
// The clock is frozen at NOW, Toronto time (see ../load.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const NOW = '2026-11-29T12:00:00-05:00'; // a Sunday, noon in Toronto
const at = (ms) => new Date(new Date(NOW).getTime() + ms).toISOString();
const MIN = 60e3, HOUR = 36e5, DAY = 864e5;
const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'contact.js', 'notifications.js', 'job-expiry.js', 'map-pins.js', 'home-services.js'], { now: NOW });

test('timeAgo: each step', () => {
  assert.equal(yd.timeAgo(at(-30e3)), 'just now');
  assert.equal(yd.timeAgo(at(-1 * MIN)), '1m ago');
  assert.equal(yd.timeAgo(at(-59 * MIN)), '59m ago');
  assert.equal(yd.timeAgo(at(-60 * MIN)), '1h ago');
  assert.equal(yd.timeAgo(at(-23 * HOUR - 59 * MIN)), '23h ago');
  assert.equal(yd.timeAgo(at(-24 * HOUR)), '1d ago');
  assert.equal(yd.timeAgo(at(-10 * DAY)), '10d ago');
});

test('contactLimitText: one period at the end, never "p.m.." (the bug fixed in 56657b5)', () => {
  for (const hour of [9, 15, 23]) {
    const until = new Date(new Date(NOW).getTime() + DAY);
    until.setHours(hour, 5, 0, 0);
    const t = yd.contactLimitText({ details: until.toISOString(), hint: '5' });
    assert.ok(t.endsWith('.') && !t.endsWith('..'), `ends badly: ${t}`);
    assert.match(t, /^Daily limit reached \(5 helpers\)\. Try again after Mon/);
  }
});

test('contactLimitText: 10 helpers unless the database says 5; "tomorrow" without a usable time', () => {
  assert.equal(yd.contactLimitText({ hint: '10' }), 'Daily limit reached (10 helpers). Try again after tomorrow.');
  assert.equal(yd.contactLimitText({ details: 'not a date' }), 'Daily limit reached (10 helpers). Try again after tomorrow.');
  assert.equal(yd.contactLimitText(null), 'Daily limit reached (10 helpers). Try again after tomorrow.');
});

test('ntLeft: notifications go after 3 days; pinned ones stay', () => {
  assert.equal(yd.ntLeft({ created_at: at(0) }), 'Gone in 3 days');
  assert.equal(yd.ntLeft({ created_at: at(-1 * DAY) }), 'Gone in 2 days');
  assert.equal(yd.ntLeft({ created_at: at(-2 * DAY) }), 'Gone in 1 day');
  assert.equal(yd.ntLeft({ created_at: at(-2 * DAY - HOUR) }), 'Gone in 23 h');
  assert.equal(yd.ntLeft({ created_at: at(-3 * DAY + 10 * MIN) }), 'Gone in 1 h');
  assert.equal(yd.ntLeft({ created_at: at(-4 * DAY) }), 'Gone in 1 h', 'already past: never shows 0 or a negative number');
  assert.equal(yd.ntLeft({ created_at: at(0), pinned_at: at(0) }), '📌 Pinned');
});

test('ntLeft: unpinning starts a fresh 3 days (clock_at wins over created_at)', () => {
  assert.equal(yd.ntLeft({ created_at: at(-10 * DAY), clock_at: at(0) }), 'Gone in 3 days');
});

test('jobExpiryFields: a reminder is only set up when the job ends in under 7 days', () => {
  const soon = yd.jobExpiryFields(new Date(at(3 * DAY)), true);
  assert.deepEqual(Object.keys(soon).sort(), ['end_date_chosen', 'expires_at', 'expiry_reminder_for']);
  assert.equal(soon.expiry_reminder_for, soon.expires_at);
  assert.equal(soon.end_date_chosen, true);
  const later = yd.jobExpiryFields(new Date(at(10 * DAY)), 0);
  assert.equal(later.expiry_reminder_for, undefined);
  assert.equal(later.end_date_chosen, false);
  assert.equal(later.expires_at, at(10 * DAY));
});

test('jobIsNew: the "new" glow lasts 48 hours', () => {
  assert.equal(yd.jobIsNew({ created_at: at(-47 * HOUR) }), true);
  assert.equal(yd.jobIsNew({ created_at: at(-49 * HOUR) }), false);
  assert.equal(yd.jobIsNew({ created_at: 'garbage' }), false);
  assert.equal(yd.jobIsNew(null), false);
});

test('hsvcInSeason: seasonal services only show in their months (frozen in November)', () => {
  assert.equal(yd.hsvcInSeason({ months: [11, 12, 1] }), true, 'snow clearing in November');
  assert.equal(yd.hsvcInSeason({ months: [5, 6, 7] }), false, 'lawn mowing not in November');
  assert.equal(yd.hsvcInSeason({ months: [] }), true, 'no months = all year');
  assert.equal(yd.hsvcInSeason({}), true);
});
