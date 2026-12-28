// Leaving a job: Withdraw before I was picked, Unclaim, Complete, Cancel (js/chat.js, js/job-detail.js).
// The message goes into that job's own chat, whatever chat was opened last, and nobody stays booked after a Withdraw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

// ME answered two jobs. T1: the one I leave. T2: another job, whose chat was opened last.
function setup({ meId = 'ME', t1 = {}, a1 = {}, openTask = 'T2', openConv = 'C2', before } = {}) {
  const db = {
    tasks: [{ id: 'T1', title: 'Sofa', status: 'open', poster_id: 'P1', doer_id: null, type: 'job', ...t1 }, { id: 'T2', title: 'Lawn', status: 'open', poster_id: 'P2', doer_id: null, type: 'job' }],
    applications: [{ id: 'A1', task_id: 'T1', applicant_id: 'ME', status: 'pending', ...a1 }, { id: 'A2', task_id: 'T2', applicant_id: 'ME', status: 'pending' }],
    conversations: [{ id: 'C1', task_id: 'T1', applicant_id: 'ME', status: 'active' }, { id: 'C2', task_id: 'T2', applicant_id: 'ME', status: 'active' }],
    profiles: [{ id: meId, name: 'Ann' }],
  };
  const s = { db, notes: [], closed: [], toasts: [] };
  const from = (table) => {
    let upd = null, ret = false, one = false; const f = [], q = {};
    q.select = () => { ret = true; return q; }; q.update = (v) => { upd = v; return q; };
    q.eq = (k, v) => { f.push((r) => r[k] === v); return q; }; q.neq = (k, v) => { f.push((r) => r[k] !== v); return q; };
    q.single = q.maybeSingle = () => { one = true; return q; };
    q.then = (a, b) => (async () => {
      if (before) await before(s, table, upd);
      if (s.fail?.(table, upd)) return { data: null, error: { message: 'no connection' } };
      const rows = db[table].filter((r) => f.every((x) => x(r)) && !(upd && table === 'tasks' && ![r.poster_id, r.doer_id].includes(meId)));
      const out = rows.map((r) => ({ ...r }));
      if (upd) rows.forEach((r) => Object.assign(r, upd));
      return { data: upd && !ret ? null : one ? out[0] ?? null : out, error: null };
    })().then(a, b);
    return q;
  };
  const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'messages.js', 'job-detail.js', 'chat.js'], { setup: (ctx) => {
    ctx.HTMLTextAreaElement = class { get value() { return ''; } set value(v) {} }; ctx.__s = s; ctx.__from = from;
  } });
  yd[`(()=>{sb={from:__from};me={id:'${meId}',email:'a@b.c'};myProfileId='${meId}';activeChatTaskId='${openTask}';activeChatConvId='${openConv}';
    sendSystemMessage=async(c,t,f,to,body)=>{__s.notes.push([c,to,body]);};closeOv=id=>__s.closed.push(id);toast=m=>{__s.toasts.push(m);};
    loadJobs=loadMyJobs=loadMessages=openRatingModal=()=>{};})()`];
  s.run = (code) => yd[code];
  s.conv = (id) => db.conversations.find((c) => c.id === id).status;
  return s;
}
const T1 = (s) => s.db.tasks[0], A1 = (s) => s.db.applications[0];
const otherChatUntouched = (s) => { assert.equal(s.conv('C2'), 'active'); assert.ok(s.notes.every((n) => n[0] === 'C1')); assert.equal(s.run('activeChatConvId'), 'C2'); assert.ok(!s.closed.includes('chat-modal')); };

test('Withdraw in the chat, not picked yet: the poster reads it, the job is untouched, the chat closes', async () => {
  const s = setup({ openTask: 'T1', openConv: 'C1' });
  await s.run("chatWithdraw('T1','A1')");
  assert.deepEqual(s.notes.map((n) => [...n]), [['C1', 'P1', '↩️ Ann withdrew their interest.']]);
  assert.equal(A1(s).status, 'withdrawn'); assert.equal(T1(s).status, 'open'); assert.equal(s.conv('C1'), 'archived');
  assert.ok(s.closed.includes('chat-modal')); assert.equal(s.run('activeChatConvId'), null);
});

test('Withdraw from the card while another job\'s chat was opened last: that chat stays', async () => {
  const s = setup();
  await s.run("withdrawApplication('A1')");
  assert.equal(s.conv('C1'), 'archived'); otherChatUntouched(s);
});

test('Withdraw when I was picked meanwhile: the job is open again, not stuck with me', async () => {
  const s = setup({ t1: { status: 'claimed', doer_id: 'ME' }, a1: { status: 'assigned' } });
  await s.run("withdrawApplication('A1')");
  assert.equal(T1(s).status, 'open'); assert.equal(T1(s).doer_id, null); assert.equal(A1(s).status, 'withdrawn');
  assert.match(s.notes[0][2], /unclaimed this job/); otherChatUntouched(s);
});

test('Withdraw when I am picked between the check and the update', async () => {
  let hit = false;
  const s = setup({ before: (x, table, upd) => {
    if (!hit && table === 'applications' && upd) { hit = true; Object.assign(x.db.tasks[0], { status: 'claimed', doer_id: 'ME' }); x.db.applications[0].status = 'assigned'; }
  } });
  await s.run("withdrawApplication('A1')");
  assert.ok(hit); assert.equal(T1(s).status, 'open'); assert.equal(T1(s).doer_id, null); assert.match(s.notes[0][2], /unclaimed/);
});

test('Withdraw twice at once: one message', async () => {
  const s = setup({ openTask: 'T1', openConv: 'C1' });
  await Promise.all([s.run("chatWithdraw('T1','A1')"), s.run("chatWithdraw('T1','A1')")]);
  assert.equal(s.notes.length, 1);
});

test('Withdraw after someone else was picked: status stays, no message', async () => {
  const s = setup({ t1: { status: 'claimed', doer_id: 'X' }, a1: { status: 'rejected' } });
  await s.run("withdrawApplication('A1')");
  assert.equal(A1(s).status, 'rejected'); assert.equal(T1(s).doer_id, 'X'); assert.equal(s.notes.length, 0);
});

test('Withdraw fails: nothing sent, the chat stays open', async () => {
  const s = setup({ openTask: 'T1', openConv: 'C1' });
  s.fail = (table, upd) => table === 'applications' && !!upd;
  await s.run("chatWithdraw('T1','A1')");
  assert.equal(s.notes.length, 0); assert.equal(s.conv('C1'), 'active'); assert.ok(!s.closed.includes('chat-modal'));
});

for (const [name, code, who, t1, text, to] of [
  ['Unclaim by the helper', "chatUnclaim('T1')", 'ME', { status: 'claimed', doer_id: 'ME' }, /unclaimed/, 'P1'],
  ['Unclaim by the poster', "chatUnclaim('T1')", 'P1', { status: 'claimed', doer_id: 'ME' }, /unclaimed/, 'ME'],
  ['Complete by the poster', "chatComplete('T1','ME')", 'P1', { status: 'claimed', doer_id: 'ME' }, /marked complete/, 'ME'],
  ['Cancel a help request', "cancelHelpOffer('T1')", 'P1', { status: 'claimed', doer_id: 'ME', type: 'help_offer' }, /cancelled this request/, 'ME'],
  ['Decline a help request', "cancelHelpOffer('T1')", 'ME', { status: 'claimed', doer_id: 'ME', type: 'help_offer' }, /declined this request/, 'P1'],
]) {
  test(`${name}: the message goes to that job's chat, the chat opened last stays`, async () => {
    const s = setup({ meId: who, t1, a1: { status: 'assigned' } });
    await s.run(code);
    assert.equal(s.notes.length, 1); assert.equal(s.notes[0][0], 'C1'); assert.equal(s.notes[0][1], to); assert.match(s.notes[0][2], text);
    assert.equal(s.conv('C1'), 'archived'); otherChatUntouched(s);
  });
  test(`${name}: from its own chat, that chat closes`, async () => {
    const s = setup({ meId: who, t1, a1: { status: 'assigned' }, openTask: 'T1', openConv: 'C1' });
    await s.run(code);
    assert.equal(s.conv('C1'), 'archived'); assert.ok(s.closed.includes('chat-modal')); assert.equal(s.run('activeChatConvId'), null);
  });
}

for (const status of ['completed', 'cancelled', 'expired']) {
  for (const code of ["withdrawApplication('A1')", "chatUnclaim('T1')"]) {
    test(`${code} from an old screen, job already ${status}: nothing changes`, async () => {
      const s = setup({ t1: { status, doer_id: 'ME' }, a1: { status: 'assigned' } });
      await s.run(code);
      assert.equal(T1(s).status, status); assert.equal(T1(s).doer_id, 'ME'); assert.equal(A1(s).status, 'assigned'); assert.equal(s.notes.length, 0);
    });
  }
}

test('The chat lookup fails: the open chat is used only if it is this job', async () => {
  const claimed = { t1: { status: 'claimed', doer_id: 'ME' }, a1: { status: 'assigned' } };
  const own = setup({ ...claimed, openTask: 'T1', openConv: 'C1' }), other = setup(claimed);
  for (const s of [own, other]) { s.fail = (table, upd) => table === 'conversations' && !upd; await s.run("chatUnclaim('T1')"); }
  assert.equal(own.notes[0][0], 'C1'); assert.equal(own.conv('C1'), 'archived');
  assert.equal(other.notes.length, 0); assert.equal(other.conv('C2'), 'active');
});
