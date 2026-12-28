// Withdraw inside a job chat: not picked yet = "withdrew their interest"; picked meanwhile = an unclaim (js/chat.js chatWithdraw)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

async function run(status, updateError) {
  const updates = [], notes = [], closed = [];
  const sb = { from: (table) => {
    let upd = null;
    const q = {};
    for (const m of ['select', 'eq', 'in', 'order', 'limit', 'or', 'not']) q[m] = () => q;
    q.single = q.maybeSingle = () => q;
    q.update = (v) => { upd = v; updates.push([table, v.status]); return q; };
    q.then = (a, b) => Promise.resolve(upd ? { error: updateError || null } : { data: {
      applications: { task_id: 'T1', status }, conversations: { id: 'C1' }, tasks: { poster_id: 'P1', doer_id: status === 'assigned' ? 'ME' : null, title: 'Sofa' }, profiles: { name: 'Ann' },
    }[table] ?? null }).then(a, b);
    return q;
  } };
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'job-detail.js', 'chat.js'], { setup: (ctx) => { ctx.HTMLTextAreaElement = class { get value() { return ''; } set value(v) {} }; ctx.__t = { sb, notes, closed }; } });
  yd[`(()=>{sb=__t.sb;me={id:'ME',email:'a@b.c'};myProfileId='ME';activeChatTaskId='T1';activeChatConvId='C1';
    sendSystemMessage=async(c,t,f,to,body)=>{__t.notes.push(body);};closeOv=id=>__t.closed.push(id);toast=()=>{};loadJobs=loadMyJobs=loadMessages=()=>{};})()`];
  await yd["chatWithdraw('T1','A1')"];
  return { updates, notes, closed };
}

test('not picked yet: withdraws, tells the poster so, leaves the job alone, closes the chat', async () => {
  const r = await run('pending');
  assert.deepEqual(r.notes, ['↩️ Ann withdrew their interest.']);
  assert.deepEqual(r.updates, [['applications', 'withdrawn'], ['conversations', 'archived']]);
  assert.ok(r.closed.includes('chat-modal'));
});

test('picked while the chat was open: an unclaim, the job is open again', async () => {
  const r = await run('assigned');
  assert.match(r.notes[0], /unclaimed this job/);
  assert.deepEqual(r.updates[0], ['tasks', 'open']);
});

test('withdrawing fails: the chat stays open and the poster gets no message', async () => {
  const r = await run('pending', { message: 'no connection' });
  assert.deepEqual(r.notes, []);
  assert.ok(!r.closed.includes('chat-modal'));
});
