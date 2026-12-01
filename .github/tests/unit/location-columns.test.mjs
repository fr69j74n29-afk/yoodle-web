// Location privacy, 1 Dec 2026 (supabase/migrations/20261201_002). The exact location fields aren't read from
// the tables: myProfile() and addTaskLocation() (js/core-state.js) get them through functions. These check the helpers
// ask for the right things and put the answers in the same shape the old table reads had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

// A fake Supabase that records each call: from(table).select(cols)… and rpc(name, args).
function fakeSb(answers) {
  const calls = [];
  const builder = (table) => {
    const q = { table, filters: [] };
    const b = {
      select(cols) { q.cols = cols; return b; },
      eq(k, v) { q.filters.push([k, v]); return b; },
      maybeSingle() { calls.push({ from: table, cols: q.cols, filters: q.filters }); return Promise.resolve(answers.from(q)); },
    };
    return b;
  };
  return {
    calls,
    from: builder,
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return answers.rpc(name, args); },
  };
}

function setup(answers, signedIn = true) {
  const sb = fakeSb(answers);
  const yd = load(['core-config.js', 'core-state.js'], { setup: (ctx) => { ctx.fakeSb = sb; } });
  yd['sb = fakeSb']; // sb, me and myProfileId are top-level lets in the site's files: set them inside the sandbox
  if (signedIn) yd['me = { id: "m1" }, myProfileId = "m1"'];
  return { yd, sb };
}

test('TASK_COLS has no exact-location column', () => {
  const { yd } = setup({ from: () => ({}), rpc: () => ({}) }, false);
  const cols = yd.TASK_COLS.split(',');
  for (const hidden of ['lat', 'lng', 'address', '*']) assert.ok(!cols.includes(hidden), `TASK_COLS must not include ${hidden}`);
  assert.ok(cols.includes('id') && cols.includes('poster_id') && cols.includes('status'));
});

test('myProfile: readable columns from the table, location columns from profile_location(), merged into one row', async () => {
  const { yd, sb } = setup({
    from: () => ({ data: { id: 'm1', visible_on_map: true, helper_categories: ['Cleaning'] }, error: null }),
    rpc: () => ({ data: [{ id: 'm1', helper_address: '12 Main St, Leaside, Toronto', helper_lat: 43.7, helper_lng: -79.36 }], error: null }),
  });
  const { data, error } = await yd.myProfile('id,visible_on_map,helper_address,helper_categories,helper_lat');
  assert.equal(error, null);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), { id: 'm1', visible_on_map: true, helper_categories: ['Cleaning'], helper_address: '12 Main St, Leaside, Toronto', helper_lat: 43.7 });
  const sel = sb.calls.find((c) => c.from === 'profiles');
  assert.equal(sel.cols, 'id,visible_on_map,helper_categories', 'the table read must not name a location column');
  assert.deepEqual(sel.filters, [['id', 'm1']]);
  assert.deepEqual(JSON.parse(JSON.stringify(sb.calls.find((c) => c.rpc).args)), { p_ids: ['m1'] });
});

test('myProfile: no location columns asked → no profile_location() call; missing profile → null like maybeSingle()', async () => {
  const { yd, sb } = setup({ from: () => ({ data: null, error: null }), rpc: () => { throw new Error('should not be called'); } });
  const { data } = await yd.myProfile('name,avatar_color', 'other-id');
  assert.equal(data, null);
  assert.equal(sb.calls.length, 1);
  assert.deepEqual(sb.calls[0].filters, [['id', 'other-id']]);
});

test('myProfile: a failed profile_location() call is an error, not a row with empty location', async () => {
  const { yd } = setup({ from: () => ({ data: { id: 'm1' }, error: null }), rpc: () => ({ data: null, error: { message: 'boom' } }) });
  const { data, error } = await yd.myProfile('id,helper_address');
  assert.equal(data, null);
  assert.equal(error.message, 'boom');
});

test('addTaskLocation: exact for my jobs (task_location), shifted spot and area for the rest (task_public_location)', async () => {
  const { yd, sb } = setup({
    from: () => ({}),
    rpc: (name, args) => name === 'task_location'
      ? { data: [{ id: 'mine', lat: 43.7001, lng: -79.4001, address: '12 Main St, Leaside' }] }
      : { data: args.p_ids.includes('theirs') ? [{ id: 'theirs', lat: 43.71, lng: -79.41, address: 'Leaside, Toronto' }] : [] },
  });
  const res = { data: [{ id: 'mine', title: 'A' }, { id: 'theirs', title: 'B' }, { id: 'gone', title: 'C' }], error: null };
  const out = await yd.addTaskLocation(res);
  assert.equal(out, res, 'returns the same result object (works as .then(addTaskLocation))');
  const [a, b, c] = out.data;
  assert.equal(a.address, '12 Main St, Leaside');
  assert.equal(b.address, 'Leaside, Toronto');
  assert.equal(c.lat, null);
  assert.equal(c.address, null);
  const pub = sb.calls.find((x) => x.rpc === 'task_public_location');
  assert.deepEqual(JSON.parse(JSON.stringify(pub.args.p_ids)), ['theirs', 'gone'], 'only the ids task_location did not return');
});

test('addTaskLocation: single row, errors and signed out', async () => {
  const { yd, sb } = setup({ from: () => ({}), rpc: (name) => ({ data: name === 'task_public_location' ? [{ id: 'j', lat: 1, lng: 2, address: 'Area' }] : [] }) }, false);
  const one = await yd.addTaskLocation({ data: { id: 'j' }, error: null });
  assert.equal(one.data.address, 'Area');
  assert.ok(!sb.calls.some((c) => c.rpc === 'task_location'), 'signed out: only the public function');
  const err = { data: null, error: { message: 'x' } };
  assert.equal(await yd.addTaskLocation(err), err);
});
