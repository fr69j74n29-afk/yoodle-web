# Unit tests

Tests for the **pure logic** in `js/`: functions that take values and return values, without the page or Supabase. They run in CI (`.github/workflows/checks.yml`, "Unit tests" step) on every pull request and before every deploy.

Run them locally (Node 22 or later, nothing to install):

```
node --test --test-reporter=spec ".github/tests/unit/*.test.mjs"
```

| File | What it protects |
|---|---|
| `unit/security.test.mjs` | `esc`, `escJs`, `linkify`: a member's text (names with apostrophes, messages, links) can't run as code on someone else's screen |
| `unit/location-privacy.test.mjs` | Job pins are shifted at most ~80 m (privacy.html §3), stay put while you look, company jobs stay exact; distances |
| `unit/dates.test.mjs` | "5m ago", notifications gone after 3 days and pinning, job expiry reminders, the contact-limit message (no "p.m.."), "new" glow, seasonal services |
| `unit/rules.test.mjs` | Prices, categories, ID verification states, community/agency jobs, addresses saved with jobs and helper areas |
| `unit/device-signals.test.mjs` | The app sends **no fingerprint** (Apple guideline 5.1.2(iii)) and draws no canvas; the website still does; `ios` / `android` platform names; a failed call pauses an hour instead of repeating on every resume |

## When to add a test

- A function has a rule that's easy to get wrong (money, dates, time zones, limits, escaping, privacy).
- A bug was found in a function: add a test that fails with the bug, then fix it. It stays fixed.

Not for code that builds screens or calls Supabase: the smoke test covers pages loading, and database rules need their own tests (see yoodle-docs `process/code-review-standard.md`).

## How it works

`load.mjs` runs the real `js/` files in a sandbox, with a stand-in page (every DOM call returns a harmless dummy), and gives you their functions by name:

```js
import { load } from '../load.mjs';
const yd = load(['core-config.js', 'core-ui.js'], { now: '2026-11-29T12:00:00-05:00' }); // optional frozen clock
// load([...], { setup: ctx => { ctx.sb = fakeSupabase; } })  // optional: add fakes (Supabase, Capacitor, me) first
yd.esc('<b>');
```

- List the files the function needs, in the order `index.html` loads them (`core-*` first).
- Dates use Toronto time on every machine; `now` freezes `Date.now()` and `new Date()`.
- Arrays and objects made inside the sandbox don't compare equal to ones made in the test. Copy them first: `[...yd.fn()]`, `{ ...yd.fn() }`.
