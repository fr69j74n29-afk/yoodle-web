// Yoodle Edge Function: identity-iap-google (21 Dec 2026)
// Android app → Yoodle. After a Google Play purchase of `ca.yoodle.app.idv`, the app sends the purchase token.
// We ask Google directly (Google Play Developer API, signed with our service account) about that purchase — the app's own
// copy is never trusted — then record the payment once, unlock the same ID check as a web Stripe payment (3 tries), and
// consume the purchase. Google refunds a purchase that isn't consumed or acknowledged within 3 days, so consuming it here
// (after recording) is what keeps the payment. The app does not consume or acknowledge it itself
// (NativePurchases.autoFinishTransactions = false in capacitor.config.json).
// Same answers as identity-iap (Apple): ok / duplicate / already_verified / other_member / not_found / wrong_product /
// refunded / pending / server. Refunds: identity-iap-google-voided (daily).
//
// verify_jwt = false: the function checks the caller's Supabase access token itself (like identity-iap).
// Secrets: GOOGLE_PLAY_SA (the whole service-account JSON key; the account needs "View financial data" and
// "Manage orders and subscriptions" in Play Console → Users and permissions). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY built in.
// Licence-tester purchases (Play Console → License testing) are accepted and recorded with livemode = false.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PACKAGE = "ca.yoodle.app";
const PRODUCT_ID = "ca.yoodle.app.idv";
const MAX_ATTEMPTS = 3;
// Android app (Capacitor on Android serves the app from https://localhost), plus the iOS app and the website so the
// function answers them cleanly if ever called from there.
const ORIGINS = ["https://localhost", "capacitor://localhost", "https://yoodle.ca", "https://www.yoodle.ca"];
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;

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

// ── Google Play Developer API ───────────────────────────────────────
function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// Service-account JWT (RS256, WebCrypto) → OAuth access token (same method as search-ping).
async function googleToken(): Promise<string> {
  const sa = JSON.parse(env("GOOGLE_PLAY_SA"));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const t = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token", iat: t, exp: t + 3600 }));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`)));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${b64url(sig)}` }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`google token ${r.status} ${j.error ?? ""}`);
  return j.access_token;
}
// purchases.products.get: null when Google doesn't know the token (forged, or another app's).
async function getPurchase(tok: string, purchaseToken: string): Promise<Record<string, any> | null> {
  const r = await fetch(`${API}/purchases/products/${PRODUCT_ID}/tokens/${encodeURIComponent(purchaseToken)}`,
    { headers: { Authorization: `Bearer ${tok}` } });
  if (r.status === 404 || r.status === 400 || r.status === 410) return null;
  if (!r.ok) throw new Error(`google purchase ${r.status} ${(await r.text()).slice(0, 200)}`);
  return await r.json();
}
// purchases.products.consume. Already consumed → Google answers an error, which is fine (nothing left to do).
async function consume(tok: string, purchaseToken: string): Promise<void> {
  const r = await fetch(`${API}/purchases/products/${PRODUCT_ID}/tokens/${encodeURIComponent(purchaseToken)}:consume`,
    { method: "POST", headers: { Authorization: `Bearer ${tok}` } });
  if (!r.ok) console.warn("identity-iap-google consume", r.status, (await r.text()).slice(0, 200));
}
// orders.get, for the amount paid (reporting only). Best effort: amounts stay null if Google doesn't answer.
async function getAmount(tok: string, orderId: string): Promise<{ cents: number | null; tax: number | null; currency: string | null }> {
  try {
    const r = await fetch(`${API}/orders/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) return { cents: null, tax: null, currency: null };
    const o = await r.json();
    const c = (m: any) => m && (m.units != null || m.nanos != null) ? Math.round(Number(m.units ?? 0) * 100 + Number(m.nanos ?? 0) / 1e7) : null;
    return { cents: c(o.total), tax: c(o.tax), currency: o.total?.currencyCode ? String(o.total.currencyCode).toLowerCase() : null };
  } catch (_) { return { cents: null, tax: null, currency: null }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  try {
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json(req, { error: "not_signed_in" }, 401);

    let purchaseToken = "";
    try { const b = await req.json(); purchaseToken = String(b?.purchaseToken ?? ""); } catch (_) { /* bad body */ }
    if (!/^[A-Za-z0-9._-]{20,1024}$/.test(purchaseToken)) return json(req, { error: "bad_transaction" }, 400);

    // Already recorded? (app retries, relaunch) → consume again in case that step failed, and tell the app it's done.
    const { data: seen } = await sb.from("identity_payments").select("profile_id").eq("google_purchase_token", purchaseToken).maybeSingle();
    if (seen) {
      if (seen.profile_id !== user.id) return json(req, { error: "other_member" }, 409);
      await consume(await googleToken(), purchaseToken);
      return json(req, { ok: true, duplicate: true });
    }

    const tok = await googleToken();
    const p = await getPurchase(tok, purchaseToken);
    if (!p) return json(req, { error: "not_found" }, 404);
    // Pending before the orderId check: Google gives a pending purchase no orderId yet, and the app must say "not paid yet",
    // not "Google took your payment".
    if (p.purchaseState === 2) return json(req, { error: "pending" }, 409);      // cash / slow payment not done yet
    if (!p.orderId) return json(req, { error: "not_found" }, 404);
    if (p.purchaseState !== 0) return json(req, { error: "refunded" }, 410);     // 1 = cancelled
    if (String(p.obfuscatedExternalAccountId ?? "").toLowerCase() !== user.id.toLowerCase()) return json(req, { error: "other_member" }, 409);
    const ref = "google:" + p.orderId;
    if (p.consumptionState === 1) {
      // Consumed but not recorded can only mean it was recorded under another token row we don't have: refuse safely.
      const { data: byOrder } = await sb.from("identity_payments").select("profile_id").eq("checkout_session_id", ref).maybeSingle();
      return byOrder?.profile_id === user.id ? json(req, { ok: true, duplicate: true }) : json(req, { error: "wrong_product" }, 400);
    }

    const livemode = p.purchaseType == null;   // 0 = licence tester, 1 = promo code, 2 = rewarded; absent = real money
    const { data: row } = await sb.from("identity_verifications").select("status, stripe_checkout_id").eq("profile_id", user.id).maybeSingle();
    // Tries are given once per purchase. If the payment row below failed to save, the app retries this request on every
    // resume and start; without this check each retry would reset attempts_used to 0 (free tries from one purchase).
    if (row?.status !== "verified" && row?.stripe_checkout_id !== ref) {   // never touch an already verified member's badge
      const fields = { paid_at: now(), attempts_used: 0, max_attempts: MAX_ATTEMPTS, stripe_checkout_id: ref, livemode, updated_at: now() };
      const { error: e1 } = row
        ? await sb.from("identity_verifications").update({ ...fields, status: row.status === "processing" ? "processing" : "none" }).eq("profile_id", user.id)
        : await sb.from("identity_verifications").insert({ profile_id: user.id, status: "none", ...fields });
      if (e1) throw new Error(e1.message);
    }
    // Recorded after the tries (same order as identity-iap): if anything above failed, the app retries and nothing is half-done.
    // A retry after a failed save skips the tries (check above) and only records and consumes.
    const amt = await getAmount(tok, p.orderId);
    const { error: e2 } = await sb.from("identity_payments").insert({
      checkout_session_id: ref, source: "google", google_order_id: p.orderId, google_purchase_token: purchaseToken, profile_id: user.id,
      amount_subtotal: amt.cents != null && amt.tax != null ? amt.cents - amt.tax : null, amount_tax: amt.tax, amount_total: amt.cents,
      currency: amt.currency, storefront: p.regionCode ?? null, livemode,
    });
    if (e2 && e2.code !== "23505") throw new Error(e2.message);
    await consume(tok, purchaseToken);   // last: Google keeps the money only once it's consumed
    return json(req, { ok: true, already_verified: row?.status === "verified" || undefined });
  } catch (e) {
    console.error("identity-iap-google", (e as Error).message);
    return json(req, { error: "server" }, 500);
  }
});
