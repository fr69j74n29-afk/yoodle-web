// Yoodle Edge Function: identity-start (8 Oct 2026; 15 Oct 2026: stripe 23.0.0 = API 2026-09-30.endive, Option A badge;
// 16 Oct 2026: 3-try limit kept (Roman) — Stripe bills every completed check, verified or unverified;
// 25 Oct 2026: pro.yoodle.ca allowed — callers are sent back to the site they came from;
// 12 Dec 2026: iOS app 1.1+ allowed (origin capacitor://localhost) — the app does the ID check in its in-app browser sheet;
// Stripe's return page (yoodle.ca/?idv=done) loads inside that sheet and the app checks the result when it closes;
// 21 Dec 2026: Android app allowed (origin https://localhost), same as iOS)
// After payment: creates a Stripe Identity VerificationSession (document + matching selfie) and returns ONLY its url.
// verify_jwt = false: the function checks the caller's Supabase access token itself.
// Secrets: STRIPE_SECRET_KEY.
// Source copied from the live function (version 33) on 21 Dec 2026; the only change is "https://localhost" in ORIGINS.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@23.0.0";

const ORIGINS = ["https://yoodle.ca", "https://www.yoodle.ca", "https://pro.yoodle.ca", "capacitor://localhost", "https://localhost"];
const PATHS = ["/", "/test.html"];
const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
};
const json = (req: Request, b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), "Content-Type": "application/json" } });
const returnBase = async (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  const site = o === "https://pro.yoodle.ca" ? o : "https://yoodle.ca";   // the apps (capacitor:// / https://localhost) → yoodle.ca, inside the sheet
  let path = "/";
  try { const b = await req.json(); if (b && PATHS.includes(b.return_path)) path = b.return_path; } catch (_) { /* empty body = "/" */ }
  return site + path;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  try {
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json(req, { error: "not_signed_in" }, 401);
    const base = await returnBase(req);

    const { data: row } = await sb.from("identity_verifications").select("*").eq("profile_id", user.id).maybeSingle();
    // Option A (14 Oct 2026): verified = verified, whatever the display name
    if (row?.status === "verified") return json(req, { error: "already_verified" }, 409);
    if (!row?.paid_at) return json(req, { error: "not_paid" }, 402);
    if (row.attempts_used >= row.max_attempts) return json(req, { error: "no_attempts_left" }, 402);
    if (row.status === "processing") return json(req, { error: "processing" }, 409);

    const stripe = new Stripe(env("STRIPE_SECRET_KEY"), { httpClient: Stripe.createFetchHttpClient() });
    const vs = await stripe.identity.verificationSessions.create({
      type: "document",
      options: { document: { allowed_types: ["driving_license", "passport", "id_card"],
        require_matching_selfie: true, require_live_capture: true } },
      provided_details: user.email ? { email: user.email } : undefined,
      client_reference_id: user.id,
      metadata: { profile_id: user.id },
      return_url: base + "?idv=done",
    });
    await sb.from("identity_verifications").update({
      status: "pending", stripe_session_id: vs.id, last_error_code: null, livemode: vs.livemode,
      updated_at: new Date().toISOString(),
    }).eq("profile_id", user.id);
    return json(req, { url: vs.url });          // single-use, 48 h — never stored or logged
  } catch (e) {
    console.error("identity-start", (e as Error).message);
    return json(req, { error: "server" }, 500);
  }
});
