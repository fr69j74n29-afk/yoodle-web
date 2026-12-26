// ID verification in the app (js/id-verification.js, js/messages.js): nobody is offered the purchase, or charged, when their
// status couldn't be loaded, and a failed check goes to Profile (reason, tries left) instead of straight into a new try.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

function setup({ row = null, error = null } = {}) {
  const did = [];
  const yd = load(['core-ui.js', 'id-verification.js', 'messages.js'], {
    setup: (ctx) => {
      const buy = { getProducts: async () => ({ products: [] }), purchaseProduct: async () => { did.push('charge'); throw new Error('cancel'); } };
      ctx.IS_NATIVE = true; ctx.me = { id: 'member-1' }; ctx.myProfileId = 'member-1';
      ctx.Capacitor = { getPlatform: () => 'android', isPluginAvailable: () => true, Plugins: { NativePurchases: buy } };
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: row, error }) };
      ctx.sb = { from: () => q, rpc: async () => ({}) };
      ctx.did = did;
    },
  });
  yd['(toast=m=>did.push("toast: "+m),openIdvConsent=async()=>did.push("offer"),startIdvCheck=async()=>did.push("check"),nav=v=>did.push(v),logIdvTap=()=>null,refreshIdv=()=>{},closeOv=()=>{},0)'];
  return { yd, did };
}
const paid = { paid_at: '2026-12-26', attempts_used: 0, max_attempts: 3, status: 'none' };
const offline = { error: { message: 'timeout' } };

test('Stay safe card: status not loaded → no purchase offer', async () => {
  const { yd, did } = setup(offline);
  await yd.openIdvFromMap();
  assert.deepEqual(did, ['toast: Check your connection and try again']);
});
test('Buying: status not loaded → not charged', async () => {
  const { yd, did } = setup(offline);
  await yd._iapBuy();
  assert.deepEqual(did, ['toast: Check your connection and try again']);
});
test('Buying: never paid → charged once', async () => {
  const { yd, did } = setup();
  await yd._iapBuy();
  assert.deepEqual(did, ['charge']);
});
test('Stay safe card: new → offer, paid → check, failed check or verified → Profile', async () => {
  for (const [row, want] of [[null, 'offer'], [paid, 'check'], [{ ...paid, attempts_used: 1, status: 'requires_input' }, 'profile'], [{ ...paid, status: 'verified' }, 'profile']]) {
    const { yd, did } = setup({ row });
    await yd.openIdvFromMap();
    assert.deepEqual(did, [want]);
  }
});
