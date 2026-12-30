// Yoodle Edge Function: job-alerts-billing (30 Dec 2026)
// Job alerts subscription, $1 a month, on the website through Stripe. Same pattern as pro-checkout / pro-portal. Body: { action }
//   checkout → { url } Stripe Checkout (subscription). Comes back to ?ja=done | ?ja=cancel.
//   portal   → { url } Stripe's own page: change card, invoices, cancel at the end of the paid month.
//   stop     → { ok }  no more renewals. Called just before the member deletes their account (js/settings.js).
// The price is found by its Stripe LOOKUP KEY, so the same code works in test mode and live.
// Sandbox key: test accounts only. Live key: once _job_alerts_on_sale() is true (test accounts any time).
// verify_jwt = false: the caller's Supabase access token is checked here.
// Secrets: STRIPE_ALERTS_SECRET_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@23.0.0";

const LOOKUP = "job_alerts_m_v1";
const ORIGINS = ["https://yoodle.ca", "https://www.yoodle.ca", "capacitor://localhost", "https://localhost"];   // the apps only use stop
const PATHS = ["/", "/staging/"];
const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
};
const json = (req: Request, b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), "Content-Type": "application/json" } });
const OPEN = ["active", "trialing", "past_due", "unpaid", "paused"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  try {
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json(req, { error: "not_signed_in" }, 401);
    let body: { action?: string; return_path?: string } = {};
    try { body = await req.json(); } catch (_) { /* empty */ }
    const base = "https://yoodle.ca" + (PATHS.includes(body.return_path ?? "") ? body.return_path : "/");

    const key = env("STRIPE_ALERTS_SECRET_KEY");
    const live = !/^[rs]k_test_/.test(key);
    const stripe = new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
    const { data: subs, error: eS } = await sb.from("job_alert_subscriptions").select("*")
      .eq("profile_id", user.id).eq("livemode", live).order("created_at", { ascending: false });
    if (eS) throw new Error(eS.message);
    const open = (subs ?? []).filter((s) => !s.ended_at && OPEN.includes(s.status));

    if (body.action === "stop") {
      for (const s of open) {
        // Unpaid: end it now, or Stripe would keep retrying the card. Paid: it runs out at the end of the month.
        if (s.status === "active" || s.status === "trialing") {
          if (!s.cancel_at_period_end) await stripe.subscriptions.update(s.stripe_subscription_id, { cancel_at_period_end: true });
        } else await stripe.subscriptions.cancel(s.stripe_subscription_id);
        const { error } = await sb.from("job_alert_subscriptions")
          .update({ cancel_at_period_end: true, updated_at: new Date().toISOString() }).eq("stripe_subscription_id", s.stripe_subscription_id);
        if (error) throw new Error(error.message);
      }
      return json(req, { ok: true });
    }

    if (body.action === "portal") {
      const customer = (open[0] ?? (subs ?? [])[0])?.stripe_customer_id;
      if (!customer) return json(req, { error: "no_billing_account" }, 404);
      const ps = await stripe.billingPortal.sessions.create({ customer, return_url: base + "?ja=back" });
      return json(req, { url: ps.url });
    }

    if (body.action !== "checkout") return json(req, { error: "bad_request" }, 400);
    const { data: tester } = await sb.rpc("is_tester", { uid: user.id });
    if (!tester) {
      const { data: onSale } = await sb.rpc("_job_alerts_on_sale");
      if (!live || !onSale) return json(req, { error: "not_available" }, 403);
    }
    if (open.length) return json(req, { error: "already_subscribed" }, 409);

    // An earlier payment page: close it if it's still open. If it was just paid, our record may be a moment behind.
    const { data: last } = await sb.from("job_alert_checkouts").select("session_id").eq("profile_id", user.id).maybeSingle();
    if (last && last.session_id.startsWith(live ? "cs_live_" : "cs_test_")) {
      const old = await stripe.checkout.sessions.retrieve(last.session_id, { expand: ["subscription"] });
      if (old.status === "open") await stripe.checkout.sessions.expire(old.id);   // fails if paid this very second → "server", try again
      else if (old.status === "complete" && old.subscription && OPEN.includes((old.subscription as Stripe.Subscription).status)) {
        return json(req, { error: "already_subscribed" }, 409);
      }
    }

    const price = (await stripe.prices.list({ lookup_keys: [LOOKUP], active: true, limit: 1 })).data[0];
    if (!price) { console.error("job-alerts-billing", "no price for", LOOKUP); return json(req, { error: "server" }, 500); }
    const customer = (subs ?? [])[0]?.stripe_customer_id;
    const meta = { purpose: "job_alerts", profile_id: user.id };
    const cs = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: price.id, quantity: 1 }],
      allowed_payment_method_types: ["card"],          // card + card wallets only, same as ID verification
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      ...(customer ? { customer, customer_update: { address: "auto", name: "auto" } } : { customer_email: user.email ?? undefined }),
      client_reference_id: user.id,
      metadata: meta,
      subscription_data: { metadata: meta, description: "Yoodle Job alerts" },
      success_url: base + "?ja=done",
      cancel_url: base + "?ja=cancel",
    });
    const { error: eC } = await sb.from("job_alert_checkouts")
      .upsert({ profile_id: user.id, session_id: cs.id, created_at: new Date().toISOString() }, { onConflict: "profile_id" });
    if (eC) throw new Error(eC.message);               // not remembered → don't hand it out
    return json(req, { url: cs.url });
  } catch (e) {
    console.error("job-alerts-billing", (e as Error).message);
    return json(req, { error: "server" }, 500);
  }
});
