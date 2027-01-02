// The chat list (js/inbox.js, 2 Jan 2027): one question, {same:true} when nothing changed, and a copy on this device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const job = (id, o = {}) => ({ conversation_id: id, task_id: 't' + id, poster_id: 'P', other_id: 'O', title: 'Job', task_type: 'job', last_msg_created_at: '2027-01-02T12:00:00Z', has_unread: false, ...o });
const chat = (id, o = {}) => ({ chat_id: id, kind: 'direct', name: 'Ann', last_at: '2027-01-02T12:00:00Z', has_unread: false, ...o });
// disk: what is stored on the device; server: what the database has
function setup({ disk = null, jobs = [job('A')], chats = [chat('C')], invites = [], now = 1e12 } = {}) {
  const s = { disk, jobs, chats, invites, now, asked: [], wipe: false, gate: null };
  s.yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'chat-store.js', 'inbox.js'], { setup: (ctx) => { ctx.__s = s; ctx.indexedDB = {}; ctx.supportOwnsChat = (p, o, t) => p === 'TEAM' && t === 'Yoodle support'; ctx.yoodiOwnsChat = (p) => p === 'YOODI'; } });
  s.sig = () => JSON.stringify([s.jobs, s.chats, s.invites]);
  s.rpc = async (fn, a) => {
    s.asked.push([fn, a.p_sig || null]); const sig = s.sig(), all = { jobs: s.jobs, chats: s.chats, invites: s.invites, sig }; if (s.gate) await s.gate;
    return s.fail ? { data: null, error: { message: 'off' } } : { data: a.p_sig === sig ? { same: true } : structuredClone(all), error: null };
  };
  s.yd["(()=>{Date.now=()=>__s.now;me={id:'ME'};myProfileId='ME';sb={rpc:(f,a)=>__s.rpc(f,a)};_ksWipeDue=()=>__s.wipe;_ksDo=async(n,m,run)=>{let r=null;run({get:()=>{r=__s.disk;},put:v=>{__s.disk=structuredCloneX(v);},delete:()=>{__s.disk=null;}});return r;};globalThis.structuredCloneX=v=>JSON.parse(JSON.stringify(v));})()"];
  s.all = () => Promise.all([s.yd.ibJobs(), s.yd.ibChats(), s.yd.ibInvites()]);
  return s;
}
const ids = (r) => [...r.data].map((x) => x.conversation_id || x.chat_id);

test('the three parts asked in the same moment are one request; nothing changed: the list again, from {same:true}', async () => {
  const s = setup(); const [a, b, c] = await s.all();
  assert.equal(s.asked.length, 1); assert.equal(s.asked[0][0], 'my_inbox'); assert.deepEqual([ids(a), ids(b), c.data.length], [['A'], ['C'], 0]);
  const again = await s.all(); assert.equal(s.asked.length, 2); assert.ok(s.asked[1][1]); assert.deepEqual(ids(again[0]), ['A']);
  s.jobs = [job('B')]; assert.deepEqual(ids((await s.all())[0]), ['B']);
});
test('a question already sent is never shared: it may be from before the change', async () => {
  const s = setup(); let free; s.gate = new Promise((r) => { free = r; }); const old = s.yd.ibJobs(); await tick(); s.gate = null;
  s.jobs = [job('B')]; assert.deepEqual(ids(await s.yd.ibJobs()), ['B']); free(); assert.deepEqual(ids(await old), ['A']);
  assert.deepEqual(ids(await s.yd.ibJobs()), ['B']); assert.ok(s.asked[2][1].includes('"B"')); // the older answer didn't become the list we have
});
test('"same" means the same as the list that question was asked with, also if another answer came first', async () => {
  const s = setup(); await s.yd.ibJobs(); let free; s.gate = new Promise((r) => { free = r; });
  const first = s.yd.ibJobs(); await tick(); s.gate = null; s.jobs = [job('B')]; await s.yd.ibJobs(); free(); assert.deepEqual(ids(await first), ['A']);
  assert.deepEqual(ids(await s.yd.ibJobs()), ['B']);
});
test('no answer: an error for each part, and the list we have is kept for the next question', async () => {
  const s = setup(); await s.all(); s.fail = true; const r = await s.all(); assert.ok(r.every((x) => x.error && x.data === null));
  s.fail = false; assert.deepEqual(ids((await s.all())[0]), ['A']); assert.ok(s.asked[2][1]);
});
test('kept on the device: the next start has it before any answer, and asks only for changes', async () => {
  const a = setup(); await a.all(); await tick(); assert.equal(a.disk.id, 'inbox'); assert.equal(a.disk.owner, 'ME');
  const b = setup({ disk: a.disk }); await b.yd.ibReady(); assert.equal(b.asked.length, 0);
  assert.deepEqual(ids({ data: b.yd['tabCache.messages.kept.data'] }), ['A']); assert.equal(b.yd['tabCache.messages.kept.at'], 0);
  assert.deepEqual(ids((await b.all())[0]), ['A']); assert.equal(b.asked[0][1], a.disk.sig);
});
test('not kept: Yoodi, Contact support, invitations. Then the whole list is asked for at the next start', async () => {
  for (const o of [{ jobs: [job('A'), job('Y', { poster_id: 'YOODI' })] }, { jobs: [job('A'), job('S', { poster_id: 'TEAM', title: 'Yoodle support' })] }, { jobs: [job('A'), job('T', { task_type: 'support_chat' })] }, { invites: [{ chat_id: 'G' }] }]) {
    const a = setup(o); await a.all(); await tick(); assert.deepEqual([...a.disk.jobs].map((x) => x.conversation_id).join(), 'A'); assert.equal(a.disk.sig, null); assert.equal(a.disk.invites, undefined);
    const b = setup({ ...o, disk: a.disk }); const r = await b.all(); assert.equal(b.asked[0][1], null); assert.equal(r[0].data.length + r[2].data.length, (o.jobs || [1]).length + (o.invites || []).length);
  }
});
test('another account\'s, an old or a wiped copy is not used', async () => {
  const a = setup(); await a.all(); await tick();
  for (const o of [{ disk: { ...a.disk, owner: 'YOU' } }, { disk: a.disk, now: 1e12 + 22 * 864e5 }]) { const b = setup(o); await b.yd.ibReady(); assert.ok(!b.yd['tabCache.messages.kept']); await b.all(); assert.equal(b.asked[0][1], null); }
  const c = setup({ disk: a.disk }); c.wipe = true; await c.yd.ibReady(); assert.ok(!c.yd['tabCache.messages.kept']);
});
test('signed out with a question on its way: its answer isn\'t kept, in memory or on the device', async () => {
  const s = setup(); let free; s.gate = new Promise((r) => { free = r; }); const p = s.all(); await tick();
  s.yd['(()=>{ksStop();ibReset();me=null;myProfileId=null;})()']; free(); await p; await tick(); assert.equal(s.disk, null); assert.equal(s.yd['IB.all'], null);
  const t = setup(); t.gate = new Promise((r) => { free = r; }); const q = t.all(); await tick(); t.yd["(()=>{me={id:'YOU'};myProfileId='YOU';})()"]; free(); await q; await tick(); assert.equal(t.disk, null);
});
test('blocked, contact removed, chat deleted: the copy goes, an answer on its way doesn\'t bring it back, the next one does', async () => {
  for (const f of ['ksBlocked', 'ksContact', 'ksDrop']) {
    const s = setup(); await s.all(); await tick(); assert.ok(s.disk); s.yd['(()=>{_ksEach=async()=>{};_ksGone=()=>{};})()'];
    let free; s.gate = new Promise((r) => { free = r; }); s.jobs = [job('OLD')]; const p = s.all(); await tick(); s.gate = null;
    await s.yd[f]('O'); assert.equal(s.disk, null); free(); await p; await tick(); assert.equal(s.disk, null);
    s.jobs = [job('A')]; await s.all(); await tick(); assert.ok(s.disk); assert.ok(s.disk.sig);
  }
});
test('the copy can\'t be written: the answer still comes', async () => {
  const s = setup(); s.yd['(()=>{_ksDo=()=>{throw Error("full");};IB.ready=null;IB.owner="ME";})()']; assert.deepEqual(ids((await s.all())[0]), ['A']);
});
// with the real js/new-chats.js: the switch (my_switches) answers later than the list
test('just started, switch not known yet: private chats of the copy are in the list and count for the dot; switched off: they go', async () => {
  for (const on of [true, false]) {
    const s = { switch: null }; const sw = new Promise((r) => { s.answer = () => r({ data: { new_chats: on }, error: null }); });
    const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'chat-store.js', 'inbox.js', 'new-chats.js'], { setup: (ctx) => { ctx.__s = s; ctx.__sw = sw; ctx.indexedDB = {}; } });
    s.disk = { id: 'inbox', owner: 'ME', at: 1e12, sig: 'x', jobs: [job('A')], chats: [chat('C', { has_unread: true })] }; s.asks = 0;
    yd["(()=>{Date.now=()=>1e12;me={id:'ME'};myProfileId='ME';sb={rpc:async()=>({data:{same:true},error:null})};_ksWipeDue=()=>false;ksTidy=()=>{};mySwitches=()=>__sw;_ncSyncLive=()=>{};ctRefresh=()=>{};ctBadge=ctReset=undefined;refreshUnreadCount=()=>{__s.asks++;};loadMessages=()=>{};_ksDo=async(n,m,run)=>{let r=null;run({get:()=>{r=__s.disk;},put(){},delete(){}});return r;};ncInit();})()"];
    const first = await yd.ncRows(); assert.deepEqual([...first].map((c) => c.chat_id), ['C']); assert.equal(first[0].has_unread, true);
    s.answer(); await tick(); assert.equal(yd['NC.on'], on); assert.ok(s.asks > 0);
    assert.deepEqual([...await yd.ncRows()].map((c) => c.chat_id), on ? ['C'] : []); assert.equal(yd['NC.miss'], false);
  }
});
// Found by Roman on his phone, 2 Jan 2027: airplane mode, app reopened, only job chats in the list
function offline() {
  const s = { off: true, switches: 0, disk: { id: 'inbox', owner: 'ME', at: 1e12, sig: 'x', jobs: [job('A')], chats: [chat('C'), chat('G', { kind: 'group' }), chat('T', { kind: 'group' })], teams: ['T'] } };
  s.yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'chat-store.js', 'inbox.js', 'new-chats.js', 'groups.js', 'teams.js'], { setup: (ctx) => { ctx.__s = s; ctx.indexedDB = {}; } });
  s.yd["(()=>{Date.now=()=>1e12;me={id:'ME'};myProfileId='ME';const no=()=>({data:null,error:{message:'Failed to fetch'}});sb={rpc:async()=>__s.off?no():{data:{same:true},error:null}};_ksWipeDue=()=>false;ksTidy=()=>{__s.tidy=(__s.tidy||0)+1;};mySwitches=async()=>{__s.switches++;return __s.off?no():{data:{new_chats:true},error:null};};_ncSyncLive=()=>{};ctRefresh=()=>{};ctBadge=ctReset=undefined;refreshUnreadCount=loadMessages=_setMessageBadge=()=>{};globalThis._msgUnread=false;_ksDo=async(n,m,run)=>{let r=null;run({get:()=>{r=__s.disk;},put(){},delete(){}});return r;};})()"];
  s.ids = async () => [...await s.yd.ncRows()].map((c) => c.chat_id).join();
  return s;
}
test('no signal, and the start-up checks are still waiting: the kept list has private chats, groups and teams', async () => {
  const s = offline(); await s.yd.ibReady(); // Messages tapped before ncInit()
  assert.equal([...s.yd['tabCache.messages.kept.nc']].map((c) => c.chat_id).join(), 'C,G,T');
  assert.equal(s.yd["_grIsTeam('T')"], true); assert.equal(s.yd["_grIsTeam('G')"], false);
  s.yd["NC.chat={chat_id:'C',kind:'direct'}"]; s.yd.ncInit(); await tick(); assert.equal(s.yd['NC.chat.chat_id'], 'C'); // a chat opened meanwhile stays open
  assert.equal(await s.ids(), 'C,G,T');
});
test('the switch couldn\'t be asked without signal: asked again with the next check, and private chats are back without a restart', async () => {
  const s = offline(); s.yd.ncInit(); await tick(); assert.equal(s.yd['NC.on'], false); assert.equal(s.switches, 1);
  assert.equal(await s.ids(), 'C,G,T'); await tick(); assert.equal(s.switches, 2);
  s.off = false; await s.ids(); await tick(); assert.equal(s.yd['NC.on'], true); const n = s.switches; await s.ids(); await tick(); assert.equal(s.switches, n); assert.equal(s.tidy, 1);
});
test('signal back: photos in chats are asked about again too; at a normal start they are not asked twice', async () => {
  const s = offline(); s.yd['(()=>{globalThis.cpInit=()=>{__s.photos=(__s.photos||0)+1;};})()']; s.yd.ncInit(); await tick(); await s.ids(); await tick(); assert.equal(s.photos, undefined);
  s.off = false; await s.ids(); await tick(); assert.equal(s.photos, 1);
  const n = offline(); n.off = false; n.yd['(()=>{globalThis.cpInit=()=>{__s.photos=1;};})()']; n.yd.ncInit(); await tick(); assert.equal(n.yd['NC.on'], true); assert.equal(n.photos, undefined);
});
test('a tapped notification without signal: the chat opens from the kept list; switched off by an admin: not available', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  for (const off of [false, true]) {
    const s = offline(); s.disk.chats = [chat(id)]; s.yd["(()=>{nav=chatLeft=()=>{};chatOpening=()=>()=>true;toast=t=>{__s.toast=t;};ncOpen=i=>{__s.opened=i;};})()"];
    s.yd.ncInit(); await tick(); if (off) s.yd['NC.off=true']; await s.yd.ncOpenFromLink(id); await tick();
    assert.equal(s.opened, off ? undefined : id); assert.equal(!!s.toast, off);
  }
});
test('teams switched off: groups are no longer called teams', async () => {
  const s = offline(); await s.yd.ibReady(); assert.equal(s.yd["_grIsTeam('T')"], true); s.yd['tmInit({teams:false})']; assert.equal(s.yd["_grIsTeam('T')"], false);
});
test('which features are on: a failure is not remembered, an answer is', async () => {
  const s = { n: 0, off: true }; const yd = load(['core-config.js', 'core-state.js', 'core-ui.js', 'session.js'], { setup: (ctx) => { ctx.__s = s; ctx.setTimeout = (f) => { f(); }; } });
  yd["(()=>{me={id:'ME'};myProfileId='ME';sb={rpc:async()=>{__s.n++;return __s.off?{data:null,error:{message:'x'}}:{data:{new_chats:true},error:null};}};})()"];
  assert.ok((await yd.mySwitches()).error); assert.equal(s.n, 2); s.off = false; assert.equal((await yd.mySwitches()).data.new_chats, true); await yd.mySwitches(); assert.equal(s.n, 3);
});
