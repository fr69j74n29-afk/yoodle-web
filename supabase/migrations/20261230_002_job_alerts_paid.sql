-- Job alerts become a subscription: $1 a month, any number of categories (Rhea, 30 Dec 2026). Run after 20261230_001_job_alerts.sql.
--  * job_alert_subscriptions: one row per Stripe subscription, written only by the Edge Functions job-alerts-billing / job-alerts-webhook.
--  * Alerts go only to members whose subscription is paid. Everyone else keeps "New job nearby" as before.
--  * NOT ON SALE until _job_alerts_on_sale() returns true. Until then only test accounts see it, and Stripe test-mode
--    payments never count for anyone else.
--  * Deleting the account stops the renewal first (js/settings.js); the trigger below refuses the deletion if that didn't happen.
begin;

create table if not exists public.job_alert_subscriptions (
  stripe_subscription_id text        primary key,
  profile_id             uuid        not null references public.profiles(id) on delete cascade,
  stripe_customer_id     text        not null,
  status                 text        not null,
  livemode               boolean     not null,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean     not null default false,
  ended_at               timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists job_alert_subscriptions_profile on public.job_alert_subscriptions (profile_id);
alter table public.job_alert_subscriptions enable row level security;
revoke all on public.job_alert_subscriptions from public, anon, authenticated;
grant all on public.job_alert_subscriptions to service_role;

-- The member's latest payment page, so an older one is closed before a new one opens (nobody can pay twice).
create table if not exists public.job_alert_checkouts (
  profile_id uuid        primary key references public.profiles(id) on delete cascade,
  session_id text        not null,
  created_at timestamptz not null default now()
);
alter table public.job_alert_checkouts enable row level security;
revoke all on public.job_alert_checkouts from public, anon, authenticated;
grant all on public.job_alert_checkouts to service_role;

-- THE LAUNCH SWITCH: change false to true once live payments are set up.
create or replace function public._job_alerts_on_sale()
 returns boolean language sql immutable set search_path = public as $f$ select false $f$;
revoke execute on function public._job_alerts_on_sale() from public, anon, authenticated;
grant execute on function public._job_alerts_on_sale() to service_role;

-- 3 days' grace: a renewal that Stripe has charged but whose message to us is late doesn't stop the alerts.
create or replace function public._job_alerts_paid(p_uid uuid)
 returns boolean language sql stable security definer set search_path = public as $f$
  select exists (select 1 from public.job_alert_subscriptions s
    where s.profile_id = p_uid and s.status in ('active', 'trialing') and s.ended_at is null
      and s.current_period_end > now() - case when s.cancel_at_period_end then interval '0' else interval '3 days' end
      and (s.livemode or public.is_tester(p_uid)));
$f$;
revoke execute on function public._job_alerts_paid(uuid) from public, anon, authenticated;

-- Any number of categories now
alter table public.job_alerts drop constraint if exists job_alerts_categories_check;
alter table public.job_alerts add constraint job_alerts_categories_check check (cardinality(categories) between 1 and 100);

create or replace function public.my_job_alerts()
 returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'categories', coalesce(to_jsonb(a.categories), '[]'::jsonb),
    'radius_km', coalesce(a.radius_km, 25),
    'has_place', coalesce(p.helper_lat, p.last_lat) is not null and coalesce(p.helper_lng, p.last_lng) is not null,
    'offer', public._job_alerts_on_sale() or coalesce(p.is_tester, false),
    'paid', public._job_alerts_paid(p.id),
    'sub', (select jsonb_build_object('status', s.status, 'until', s.current_period_end, 'ending', s.cancel_at_period_end)
            from public.job_alert_subscriptions s
            where s.profile_id = p.id and s.ended_at is null and s.status not in ('incomplete', 'incomplete_expired', 'canceled')
              and (s.livemode or coalesce(p.is_tester, false))
            order by s.created_at desc limit 1))
  from public.profiles p left join public.job_alerts a on a.profile_id = p.id
  where p.id = auth.uid();
$f$;
revoke execute on function public.my_job_alerts() from public, anon;
grant execute on function public.my_job_alerts() to authenticated;

-- Choices can be saved before paying (they wait for the member while they're on Stripe's page). Sending checks the payment.
create or replace function public.set_my_job_alerts(p_categories text[], p_radius_km integer default 25)
 returns void language plpgsql security definer set search_path = public as $f$
declare
  v_cats text[];
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  select array_agg(distinct c) into v_cats from unnest(coalesce(p_categories, '{}')) c where c is not null;
  if v_cats is null then
    delete from public.job_alerts where profile_id = auth.uid();
    return;
  end if;
  if exists (select 1 from unnest(v_cats) c where not exists (
    select 1 from public.helper_categories h where h.name = c and coalesce(h.active, true))) then
    raise exception 'Unknown category';
  end if;
  if p_radius_km is null or p_radius_km not in (10, 25, 50) then
    raise exception 'Unknown distance';
  end if;
  insert into public.job_alerts (profile_id, categories, radius_km)
  values (auth.uid(), v_cats, p_radius_km)
  on conflict (profile_id) do update set categories = excluded.categories, radius_km = excluded.radius_km, updated_at = now();
end;
$f$;
revoke execute on function public.set_my_job_alerts(text[], integer) from public, anon;
grant execute on function public.set_my_job_alerts(text[], integer) to authenticated;

-- As in 20261230_001, plus the payment line
create or replace function public._job_alert_people(p_poster uuid, p_category text, p_lat double precision, p_lng double precision)
 returns setof uuid language sql stable security definer set search_path = public as $f$
  select a.profile_id
  from public.job_alerts a join public.profiles p on p.id = a.profile_id
  where exists (select 1 from unnest(a.categories) c where lower(c) = lower(p_category))
    and public._job_alerts_paid(p.id)   -- paid (30 Dec 2026)
    and p.id <> p_poster
    and coalesce(p.is_tester, false) = public.is_tester(p_poster)
    and p_lat is not null and p_lng is not null
    and 6371 * 2 * asin(least(1, sqrt(
          power(sin((radians(coalesce(p.helper_lat, p.last_lat)) - radians(p_lat)) / 2), 2) +
          cos(radians(p_lat)) * cos(radians(coalesce(p.helper_lat, p.last_lat))) *
          power(sin((radians(coalesce(p.helper_lng, p.last_lng)) - radians(p_lng)) / 2), 2)))) <= a.radius_km   -- no area: null, so not sent
    and not exists (select 1 from public.suspended_users s where s.user_id = p.id)
    and not exists (select 1 from public.blocks b
                    where (b.blocker_id = p.id and b.blocked_id = p_poster) or (b.blocker_id = p_poster and b.blocked_id = p.id));
$f$;
revoke execute on function public._job_alert_people(uuid, text, double precision, double precision) from public, anon, authenticated;

-- Never delete a member Stripe would keep charging. (Also reached when their profile is deleted: the rows cascade.)
create or replace function public._job_alert_sub_guard()
 returns trigger language plpgsql set search_path = public as $f$
begin
  if OLD.livemode and OLD.ended_at is null and not OLD.cancel_at_period_end
     and OLD.status in ('active', 'trialing', 'past_due', 'unpaid', 'paused') then
    raise exception 'You have a Job alerts subscription. Cancel it first on yoodle.ca (Profile → Job alerts → Manage or cancel), then you can delete your account.'
      using errcode = 'P0001', hint = 'plan_active';
  end if;
  return OLD;
end;
$f$;
revoke execute on function public._job_alert_sub_guard() from public, anon, authenticated;
drop trigger if exists trg_job_alert_sub_guard on public.job_alert_subscriptions;
create trigger trg_job_alert_sub_guard before delete on public.job_alert_subscriptions for each row execute function public._job_alert_sub_guard();

commit;

-- Rollback: cancel every live subscription in Stripe first. Then run my_job_alerts(), set_my_job_alerts() and _job_alert_people()
-- from 20261230_001_job_alerts.sql again, and:
-- drop table if exists public.job_alert_subscriptions, public.job_alert_checkouts;
-- drop function if exists public._job_alert_sub_guard();
-- drop function if exists public._job_alerts_paid(uuid);
-- drop function if exists public._job_alerts_on_sale();
