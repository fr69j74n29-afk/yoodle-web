// Yoodle Edge Function: identity-iap (12 Dec 2026)
// iOS app → Yoodle. After an Apple In-App Purchase of `ca.yoodle.app.idv`, the app sends the StoreKit transactionId.
// We ask Apple directly (App Store Server API, signed with our In-App Purchase key) for that transaction — the app's own
// copy is never trusted — then record the payment once and unlock the same ID check as a web Stripe payment (3 tries).
// After this function answers ok, the app finishes the StoreKit transaction (autoFinishTransactions: false in the app).
//
// verify_jwt = false: the function checks the caller's Supabase access token itself (like identity-checkout / identity-start).
// Secrets: APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_PRIVATE_KEY (.p8 contents). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY built in.
// Library: jose 6.3.1 (ES256 JWT for Apple), supabase-js 2 (same import as the other identity functions).
// Sandbox purchases (TestFlight, App Review, sandbox testers) are accepted and recorded with livemode = false.
//
// 24 Dec 2026: source added to the repo (copied from the live version 2) with one fix: tries are given once per purchase.
// Before, if the identity_payments insert failed, every retry from the app reset attempts_used to 0 again.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { SignJWT, importPKCS8, decodeJwt } from "npm:jose@6.3.1";

const BUNDLE_ID = "ca.yoodle.app";
const PRODUCT_ID = "ca.yoodle.app.idv";
const MAX_ATTEMPTS = 3;
const APPLE = { prod: "https://api.storekit.itunes.apple.com", sandbox: "https://api.storekit-sandbox.itunes.apple.com" };
const ORIGINS = ["capacitor://localhost", "https://yoodle.ca", "https://www.yoodle.ca"];

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
const now = () => new Date().toISOString();
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
};
const json = (req: Request, b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), "Content-Type": "application/json" } });

// ── Apple App Store Server API ──────────────────────────────────────
async function appleToken(): Promise<string> {
  const pem = env("APPLE_IAP_PRIVATE_KEY").replace(/\\n/g, "\n").trim();
  const key = await importPKCS8(pem, "ES256");
  return await new SignJWT({ bid: BUNDLE_ID })
    .setProtectedHeader({ alg: "ES256", kid: env("APPLE_IAP_KEY_ID"), typ: "JWT" })
    .setIssuer(env("APPLE_IAP_ISSUER_ID")).setIssuedAt().setExpirationTime("10m").setAudience("appstoreconnect-v1")
    .sign(key);
}
// Production first; a sandbox transaction is "not found" there (404), so then try sandbox.
async function getTransaction(txId: string): Promise<Record<string, any> | null> {
  const tok = await appleToken();
  for (const base of [APPLE.prod, APPLE.sandbox]) {
    const r = await fetch(`${base}/inApps/v1/transactions/${encodeURIComponent(txId)}`, { headers: { Authorization: `Bearer ${tok}` } });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`apple ${r.status} ${await r.text()}`);
    const { signedTransactionInfo } = await r.json();
    // Came straight from Apple over TLS with our key, so the payload is Apple's own answer.
    return decodeJwt(signedTransactionInfo) as Record<string, any>;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  try {
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json(req, { error: "not_signed_in" }, 401);

    let txId = "";
    try { const b = await req.json(); txId = String(b?.transactionId ?? ""); } catch (_) { /* bad body */ }
    if (!/^\d{1,30}$/.test(txId)) return json(req, { error: "bad_transaction" }, 400);
    const ref = "apple:" + txId;

    // Already recorded? (app retries, relaunch with an unfinished transaction) → tell the app it can finish it.
    const { data: seen } = await sb.from("identity_payments").select("profile_id").eq("checkout_session_id", ref).maybeSingle();
    if (seen) return seen.profile_id === user.id ? json(req, { ok: true, duplicate: true }) : json(req, { error: "other_member" }, 409);

    const tx = await getTransaction(txId);
    if (!tx) return json(req, { error: "not_found" }, 404);
    if (tx.bundleId !== BUNDLE_ID || tx.productId !== PRODUCT_ID || tx.type !== "Consumable") return json(req, { error: "wrong_product" }, 400);
    if (String(tx.appAccountToken ?? "").toLowerCase() !== user.id.toLowerCase()) return json(req, { error: "other_member" }, 409);
    if (tx.revocationDate) return json(req, { error: "refunded" }, 410);

    const livemode = tx.environment === "Production";
    const { data: row } = await sb.from("identity_verifications").select("status, stripe_checkout_id").eq("profile_id", user.id).maybeSingle();
    // Tries are given once per purchase: if the payment row below failed to save, a retry must not reset attempts_used.
    if (row?.status !== "verified" && row?.stripe_checkout_id !== ref) {   // never touch an already verified member's badge
      const fields = { paid_at: now(), attempts_used: 0, max_attempts: MAX_ATTEMPTS, stripe_checkout_id: ref, livemode, updated_at: now() };
      const { error: e1 } = row
        ? await sb.from("identity_verifications").update({ ...fields, status: row.status === "processing" ? "processing" : "none" }).eq("profile_id", user.id)
        : await sb.from("identity_verifications").insert({ profile_id: user.id, status: "none", ...fields });
      if (e1) throw new Error(e1.message);
    }
    // Recorded last (same order as identity-webhook): if anything above failed, the app retries and nothing is half-done.
    // A retry after a failed save skips the tries (check above) and only records.
    const cents = typeof tx.price === "number" ? Math.round(tx.price / 10) : null;   // Apple price is in milliunits
    const { error: e2 } = await sb.from("identity_payments").insert({
      checkout_session_id: ref, source: "apple", apple_transaction_id: txId, profile_id: user.id,
      amount_subtotal: cents, amount_tax: null, amount_total: cents,   // Apple adds and remits sales tax itself
      currency: tx.currency ? String(tx.currency).toLowerCase() : null, storefront: tx.storefront ?? null, livemode,
    });
    if (e2 && e2.code !== "23505") throw new Error(e2.message);
    return json(req, { ok: true, already_verified: row?.status === "verified" || undefined });
  } catch (e) {
    console.error("identity-iap", (e as Error).message);
    return json(req, { error: "server" }, 500);
  }
});
