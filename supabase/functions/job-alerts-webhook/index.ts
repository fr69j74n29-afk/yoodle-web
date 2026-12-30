// Yoodle Edge Function: job-alerts-webhook (30 Dec 2026)
// Stripe → job_alert_subscriptions. verify_jwt = false; every request is authenticated by the Stripe-Signature header.
// Events to send: checkout.session.completed, customer.subscription.created | updated | deleted. (A renewal or a failed payment
// also changes the subscription, so invoice events aren't needed.) Other subscriptions on the same Stripe account are ignored.
// Secrets: STRIPE_ALERTS_SECRET_KEY, STRIPE_ALERTS_WEBHOOK_SECRET.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@23.0.0";

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const iso = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null);

Deno.serve(async (req) => {
  const body = await req.text();                 // raw body is required for signature verification
  let event: Stripe.Event;
  let stripe: Stripe;
  try {
    stripe = new Stripe(env("STRIPE_ALERTS_SECRET_KEY"), { httpClient: Stripe.createFetchHttpClient() });
    event = await stripe.webhooks.constructEventAsync(body, req.headers.get("stripe-signature") ?? "", env("STRIPE_ALERTS_WEBHOOK_SECRET"), undefined, cryptoProvider);
  } catch (e) {
    return new Response(`Webhook Error: ${(e as Error).message}`, { status: 400 });
  }
  try {
    const o = event.data.object as { id: string; metadata?: Record<string, string> | null; subscription?: string | { id: string } | null };
    if (o.metadata?.purpose !== "job_alerts") return Response.json({ ignored: true });
    let id: string | undefined;
    if (event.type === "checkout.session.completed") id = typeof o.subscription === "string" ? o.subscription : o.subscription?.id;
    else if (event.type.startsWith("customer.subscription.")) id = o.id;
    if (!id) return Response.json({ ignored: event.type });

    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    // Read our row, THEN ask Stripe for the current state, and save only if our row hasn't changed since. Events arrive late,
    // out of order and at the same time; this way an older state never overwrites a newer one.
    for (let i = 0; i < 5; i++) {
      const { data: prev, error: eP } = await sb.from("job_alert_subscriptions").select("updated_at").eq("stripe_subscription_id", id).maybeSingle();
      if (eP) throw new Error(eP.message);
      const s = await stripe.subscriptions.retrieve(id);
      const ended = s.status === "canceled" || s.status === "incomplete_expired";
      const row = {
        profile_id: s.metadata.profile_id, stripe_customer_id: typeof s.customer === "string" ? s.customer : s.customer.id,
        status: s.status, livemode: s.livemode, current_period_end: iso(s.items.data[0]?.current_period_end),
        cancel_at_period_end: s.cancel_at_period_end || !!s.cancel_at,
        ended_at: ended ? iso(s.ended_at) ?? new Date().toISOString() : null, updated_at: new Date().toISOString(),
      };
      if (prev) {
        const { data, error } = await sb.from("job_alert_subscriptions").update(row)
          .eq("stripe_subscription_id", id).eq("updated_at", prev.updated_at).select("stripe_subscription_id");
        if (error) throw new Error(error.message);
        if (data?.length) return Response.json({ ok: s.status });
      } else {
        const { error } = await sb.from("job_alert_subscriptions").insert({ stripe_subscription_id: id, ...row });
        if (!error) return Response.json({ ok: s.status });
        if (error.code === "23503") {              // the member has deleted their account: make sure nothing is charged again
          if (!ended && !row.cancel_at_period_end) await stripe.subscriptions.cancel(id);
          return Response.json({ ignored: "account deleted" });
        }
        if (error.code !== "23505") throw new Error(error.message);   // 23505: another event saved it first → again, as an update
      }
    }
    throw new Error("save failed after retries");
  } catch (e) {
    console.error("job-alerts-webhook", event.type, (e as Error).message);
    return new Response("handler error", { status: 500 });   // Stripe retries
  }
});
