// apple-token (1 Dec 2026): Sign in with Apple tokens, so deleting a Yoodle account also removes Yoodle from the
// member's Apple ID ("Apps Using Apple ID"). Apple requires this for apps with Sign in with Apple (App Review 5.1.1(v)).
//
// POST {action:'store', code}: from the iOS app (Authorization: the member's Supabase JWT), right after Sign in with
//   Apple (js/auth.js). Swaps Apple's one-time authorization code (valid 5 minutes) for a refresh token and keeps it in
//   public.apple_tokens, which the site can't read (supabase/migrations/20261201_004_apple_tokens.sql).
// POST {action:'revoke', refresh_token}: from the database only (x-cron-secret, as the cron jobs call functions).
//   Deleting an account deletes its apple_tokens row (on delete cascade), and that row's trigger queues this call.
//
// Secrets (Edge Functions → Secrets): APPLE_SIWA_KEY_P8 (the .p8 key, "Yoodle Sign in with Apple"), APPLE_SIWA_KEY_ID,
// APPLE_TEAM_ID, CRON_SECRET; SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are built in. verify_jwt = false: 'store'
// checks the member's JWT itself and 'revoke' has no member JWT (the account is already gone).
// Nothing here logs a code or a token.
import { createClient } from 'npm:@supabase/supabase-js@^2.47.0';
import { SignJWT, importPKCS8, decodeJwt } from 'npm:jose@5';

const CLIENT_ID = 'ca.yoodle.app'; // the app's bundle ID: native Sign in with Apple tokens are issued to it
const ALLOWED_ORIGINS = new Set(['capacitor://localhost', 'https://yoodle.ca', 'https://www.yoodle.ca']);

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const reply = (req: Request, body: unknown, status = 200) => {
  const origin = req.headers.get('origin') ?? '';
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://yoodle.ca',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Vary': 'Origin',
      'Cache-Control': 'no-store',
    },
  });
};

// Apple's client secret: a short-lived ES256 JWT signed with the .p8 key
// (https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret)
async function clientSecret(): Promise<string> {
  // Pasted keys sometimes arrive with literal \n instead of line breaks
  const pem = (Deno.env.get('APPLE_SIWA_KEY_P8') ?? '').replace(/\\n/g, '\n').trim();
  const key = await importPKCS8(pem, 'ES256');
  return await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: Deno.env.get('APPLE_SIWA_KEY_ID')! })
    .setIssuer(Deno.env.get('APPLE_TEAM_ID')!)
    .setSubject(CLIENT_ID)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

async function apple(path: 'token' | 'revoke', params: Record<string, string>) {
  const r = await fetch('https://appleid.apple.com/auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: await clientSecret(), ...params }),
  });
  let body: Record<string, unknown> = {};
  try { body = await r.json(); } catch { /* revoke answers 200 with an empty body */ }
  return { ok: r.ok, status: r.status, body };
}

// Compares two strings without stopping at the first difference
function sameSecret(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

async function store(req: Request, code: unknown) {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return reply(req, { error: 'Not signed in.' }, 401);
  const { data: { user }, error: userError } = await admin.auth.getUser(jwt);
  if (userError || !user) return reply(req, { error: 'Not signed in.' }, 401);
  if (typeof code !== 'string' || !code || code.length > 2000) return reply(req, { error: 'Missing code.' }, 400);

  // The member's Apple identity: the code must belong to it, so nobody can attach someone else's Apple ID
  const ident = (user.identities ?? []).find((i) => i.provider === 'apple');
  const appleSub = String(ident?.identity_data?.sub ?? ident?.id ?? '');
  if (!appleSub) return reply(req, { error: 'This account has no Apple sign-in.' }, 400);

  const t = await apple('token', { grant_type: 'authorization_code', code });
  const refresh = typeof t.body.refresh_token === 'string' ? t.body.refresh_token : '';
  if (!t.ok || !refresh || typeof t.body.id_token !== 'string') {
    console.error('apple-token store: Apple answered', t.status, String(t.body.error ?? ''));
    return reply(req, { error: 'Apple did not accept the code.' }, 502);
  }
  // Straight from Apple over TLS, so the claims can be read without checking the signature
  const claims = decodeJwt(t.body.id_token);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== 'https://appleid.apple.com' || !aud.includes(CLIENT_ID) || claims.sub !== appleSub) {
    console.error('apple-token store: token is for a different app or Apple ID');
    // Don't keep a token that isn't this member's, but don't leave it working either
    await apple('revoke', { token: refresh, token_type_hint: 'refresh_token' }).catch(() => {});
    return reply(req, { error: 'This Apple ID is not the one on your account.' }, 403);
  }

  const { error } = await admin.from('apple_tokens').upsert(
    { user_id: user.id, apple_sub: appleSub, refresh_token: refresh, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  );
  if (error) {
    console.error('apple-token store: save failed', error.message);
    return reply(req, { error: 'Could not save.' }, 500);
  }
  return reply(req, { ok: true });
}

async function revoke(req: Request, token: unknown) {
  if (!sameSecret(req.headers.get('x-cron-secret') ?? '', Deno.env.get('CRON_SECRET') ?? '')) {
    return reply(req, { error: 'Forbidden' }, 403);
  }
  if (typeof token !== 'string' || !token) return reply(req, { error: 'Missing token.' }, 400);
  const r = await apple('revoke', { token, token_type_hint: 'refresh_token' });
  if (!r.ok) {
    // pg_net keeps this response for a few hours (net._http_response) for checking
    console.error('apple-token revoke: Apple answered', r.status, String(r.body.error ?? ''));
    return reply(req, { error: 'Apple did not revoke the token.', status: r.status }, 502);
  }
  return reply(req, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return reply(req, { ok: true });
  if (req.method !== 'POST') return reply(req, { error: 'Method not allowed' }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return reply(req, { error: 'Bad request' }, 400); }
  try {
    if (body.action === 'store') return await store(req, body.code);
    if (body.action === 'revoke') return await revoke(req, body.refresh_token);
    return reply(req, { error: 'Unknown action' }, 400);
  } catch (e) {
    console.error('apple-token', body.action, (e as Error)?.message);
    return reply(req, { error: 'Something went wrong.' }, 500);
  }
});
