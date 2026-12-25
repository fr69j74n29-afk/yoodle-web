// Yoodle Edge Function: identity-iap-google-voided (21 Dec 2026)
// Google Play refunds of the ID-verification purchase (Android). Same rule as identity-iap-notify (Apple): Google can
// refund a purchase whatever our own no-refund terms say; when it does, the member loses the unused tries, and a member
// verified with that purchase loses the verification (badge) and the private legal name (Roman, 12 Dec 2026).
// Google doesn't call us for refunds without a Pub/Sub setup, so this runs once a day (pg_cron job
// identity-iap-google-voided-daily) and reads Google's Voided Purchases list for the last 7 days.
//
// Auth: x-cron-secret header = CRON_SECRET (same as search-ping / brevo-announce). verify_jwt = false.
// Secrets: GOOGLE_PLAY_SA (same service account as identity-iap-google). Body: {} = daily run · {"days": n} = look back n days (max 30).
import { createClient } from "jsr:@supabase/supabase-js@2";

const PACKAGE = "ca.yoodle.app";
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
const now = () => new Date().toISOString();

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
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

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return new Response("Unauthorized", { status: 401 });
  try {
    // deno-lint-ignore no-explicit-any
    const body: any = await req.json().catch(() => ({}));
    const days = Math.max(1, Math.min(30, Number(body.days) || 7));
    const tok = await googleToken();
    // Voided one-time purchases (type 0) since startTime. Paged with nextPageToken.
    const voided: { orderId: string; voidedTimeMillis: string }[] = [];
    let page = "";
    do {
      const q = new URLSearchParams({ startTime: String(Date.now() - days * 86400000), type: "0", maxResults: "1000" });
      if (page) q.set("token", page);
      const r = await fetch(`${API}/purchases/voidedpurchases?${q}`, { headers: { Authorization: `Bearer ${tok}` } });
      if (!r.ok) throw new Error(`google voided ${r.status} ${(await r.text()).slice(0, 200)}`);
      const j = await r.json();
      for (const v of j.voidedPurchases ?? []) if (v.orderId) voided.push(v);
      page = j.tokenPagination?.nextPageToken ?? "";
    } while (page);

    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    let applied = 0;
    const failed: string[] = [];
    const must = (what: string, r: { error: { message: string } | null }) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); };
    for (const v of voided) {
      const ref = "google:" + v.orderId;
      try {
        // Already handled (refunded_at set) → skip. Each step below can be repeated safely, and refunded_at is set last,
        // so a run that fails halfway is finished by the next daily run (25 Dec 2026 review).
        const pay = await sb.from("identity_payments").select("refunded_at").eq("checkout_session_id", ref).maybeSingle();
        must("payment", pay);
        if (pay.data?.refunded_at) continue;
        // Tries given for this purchase. Also without a payment row: if saving it kept failing, the purchase was never
        // consumed and Google refunded it by itself after 3 days, but the tries were already given (identity-iap-google).
        const rows = await sb.from("identity_verifications").select("profile_id, status").eq("stripe_checkout_id", ref);
        must("verifications", rows);
        if (!pay.data && !rows.data?.length) continue;   // another app's or product's order
        // Same as identity-iap-notify: not verified yet → remove the unused tries; verified with this purchase → remove the
        // private legal name first, then the verification and badge (still "verified" if the delete fails, so it's retried).
        for (const r of rows.data ?? []) {
          if (r.status === "verified") {
            must("legal name", await sb.from("identity_legal_names").delete().eq("profile_id", r.profile_id));
            must("unverify", await sb.from("identity_verifications").update({
              status: "none", verified_at: null, paid_at: null, name_at_verification: null, updated_at: now(),
            }).eq("profile_id", r.profile_id).eq("stripe_checkout_id", ref));
          } else {
            must("tries", await sb.from("identity_verifications").update({ paid_at: null, updated_at: now() })
              .eq("profile_id", r.profile_id).eq("stripe_checkout_id", ref).neq("status", "verified"));
          }
        }
        if (pay.data) must("refunded_at", await sb.from("identity_payments")
          .update({ refunded_at: new Date(Number(v.voidedTimeMillis)).toISOString() }).eq("checkout_session_id", ref));
        applied++;
      } catch (e) {
        console.error("identity-iap-google-voided", ref, (e as Error).message);
        failed.push(ref);
      }
    }
    // Failures → 500, so the cron run shows as failed; they're retried by the next daily run (7 days back).
    return Response.json({ ok: !failed.length, voided_seen: voided.length, applied, failed: failed.length }, { status: failed.length ? 500 : 200 });
  } catch (e) {
    console.error("identity-iap-google-voided", (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
