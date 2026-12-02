-- Sign in with Apple: revoke the member's Apple tokens when their account is deleted (1 Dec 2026, Rhea).
-- Apple requires it for apps that offer Sign in with Apple (App Review guideline 5.1.1(v)): afterwards Yoodle is gone
-- from the member's Apple ID (Settings → Apple Account → Sign in with Apple).
--
-- How it works:
--   1. Sign-in (iOS app, js/auth.js): the app sends Apple's one-time code to the apple-token Edge Function, which swaps
--      it for a refresh token and keeps it here (supabase/functions/apple-token).
--   2. Deletion: delete_my_account() deletes auth.users, which cascades to this table. The trigger below queues a call
--      (pg_net, sent only once the deletion has committed) to apple-token, which asks Apple to revoke the token.
--      Any other way an account is deleted (admin, dashboard) does the same.
--
-- Needs: the apple-token function deployed (verify_jwt off) and its secrets set: APPLE_SIWA_KEY_P8, APPLE_SIWA_KEY_ID,
-- APPLE_TEAM_ID, CRON_SECRET.
begin;

create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  apple_sub text not null,       -- the member's Apple user id (the token's sub)
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
comment on table public.apple_tokens is
  'Sign in with Apple refresh tokens, only for revoking at account deletion. Edge Function apple-token only (service role); no access for the site.';
alter table public.apple_tokens enable row level security; -- and no policies: anon / authenticated see nothing
revoke all on public.apple_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.apple_tokens to service_role;

-- The secret the database sends to Edge Functions (x-cron-secret). The cron jobs have it written in their commands;
-- copy it into Vault here, in SQL, so the value isn't typed or pasted anywhere.
do $$
declare v text;
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    select substring(command from $re$'x-cron-secret'\s*,\s*'([^']+)'$re$) into v from cron.job where jobname = 'agency-sync-daily';
    if v is null then raise exception 'cron secret not found in cron job agency-sync-daily'; end if;
    perform vault.create_secret(v, 'cron_secret', 'x-cron-secret for database → Edge Function calls (same as CRON_SECRET)');
  end if;
end $$;

create or replace function public._apple_tokens_revoke()
 returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_secret text;
begin
  -- Never stops the deletion: if the call can't be queued, the account is still deleted
  begin
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
    if v_secret is not null then
      perform net.http_post(
        url := 'https://pyzugtltkbpcxvokdmps.supabase.co/functions/v1/apple-token',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
        body := jsonb_build_object('action', 'revoke', 'refresh_token', old.refresh_token),
        timeout_milliseconds := 15000);
    else
      raise warning 'apple_tokens: no cron_secret in Vault, Apple token not revoked';
    end if;
  exception when others then
    raise warning 'apple_tokens: revoke not queued: %', sqlerrm;
  end;
  return old;
end $f$;
revoke execute on function public._apple_tokens_revoke() from public, anon, authenticated;

drop trigger if exists apple_tokens_revoke on public.apple_tokens;
create trigger apple_tokens_revoke after delete on public.apple_tokens
  for each row execute function public._apple_tokens_revoke();

commit;

-- Undo:
--   drop table public.apple_tokens;  -- (drops the trigger too)
--   drop function public._apple_tokens_revoke();
--   delete from vault.secrets where name = 'cron_secret';  -- optional: nothing else uses it yet
