-- Google Play purchases of ID verification (Android app, 21 Dec 2026).
-- identity-iap-google records them like identity-iap records Apple's: checkout_session_id = 'google:' || orderId.
-- Refunds: identity-iap-google-voided, run daily by the cron job below (sets refunded_at, removes tries / badge).
-- Run BEFORE deploying identity-iap-google: it saves google_order_id, google_purchase_token and source = 'google', which
-- only exist after this file. Deploy both functions right after (the daily refund job's first run is at 09:23 UTC). Not yet run.
-- (Was "run after deploying" until 24 Dec 2026: that order made every Android purchase fail to save.)

alter table public.identity_payments
  add column if not exists google_order_id text,
  add column if not exists google_purchase_token text;

alter table public.identity_payments drop constraint if exists identity_payments_source_check;
alter table public.identity_payments add constraint identity_payments_source_check
  check (source = any (array['stripe'::text, 'apple'::text, 'google'::text]));

alter table public.identity_payments drop constraint if exists identity_payments_google_fields_check;
alter table public.identity_payments add constraint identity_payments_google_fields_check
  check (source <> 'google' or (google_order_id is not null and google_purchase_token is not null
                                and checkout_session_id = 'google:' || google_order_id));

alter table public.identity_payments drop constraint if exists identity_payments_google_order_key;
alter table public.identity_payments add constraint identity_payments_google_order_key unique (google_order_id);
alter table public.identity_payments drop constraint if exists identity_payments_google_token_key;
alter table public.identity_payments add constraint identity_payments_google_token_key unique (google_purchase_token);

-- Daily refund check, 09:23 UTC. Uses the same x-cron-secret as the other jobs (read from agency-sync-daily, like
-- brevo-announce-hourly and search-ping-google), so the secret isn't written here.
select cron.unschedule('identity-iap-google-voided-daily')
where exists (select 1 from cron.job where jobname = 'identity-iap-google-voided-daily');
select cron.schedule('identity-iap-google-voided-daily', '23 9 * * *', $cron$
  select net.http_post(
    url := 'https://pyzugtltkbpcxvokdmps.supabase.co/functions/v1/identity-iap-google-voided',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
      (select substring(command from $re$'x-cron-secret'\s*,\s*'([^']+)'$re$) from cron.job where jobname='agency-sync-daily')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
$cron$);

-- Check: should return 2 columns, 1 job.
-- select (select count(*) from information_schema.columns where table_name='identity_payments' and column_name like 'google_%') as cols,
--        (select count(*) from cron.job where jobname='identity-iap-google-voided-daily') as job;
