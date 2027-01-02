-- ═════════════════════════════════════════════════════════════════
-- Job alerts (30 Dec 2026, Rhea; asked for by a member): a free push the moment a job is posted in one of up to
-- 2 categories the member picked, within 10, 25 or 50 km. Screen: js/job-alerts.js (Profile).
--
-- 1. public.job_alerts: one row per member with alerts on. Private: RLS on, no policies, no grants. Goes with the account.
-- 2. my_job_alerts() / set_my_job_alerts(): the signed-in member's own choice. No categories = off.
-- 3. notify_job_alerts(): new triggers on tasks (posted, or a private offer made public). A problem in it never stops a job from being posted.
-- 4. notify_new_job() ("New job nearby", 5 km, helpers on the map): the live function of 30 Dec 2026 with one line added,
--    marked "job alerts": someone who gets the alert doesn't get the second push for the same job.
--    Brought up to date with live on 1 Jan 2027: the push opens the job, and shows no price when none is set.
--
-- Not sent to: the poster, suspended members, either side of a block, members without a saved area. Test accounts only
-- hear about test jobs. Run it BEFORE the code reaches yoodle.ca (until then the card is hidden). Safe to re-run,
-- but then run 20261230_002_job_alerts_paid.sql again too: it replaces three of the functions here (paid members only).
-- Undo: the rollback at the bottom.
-- ═════════════════════════════════════════════════════════════════

begin;

create table if not exists public.job_alerts (
  profile_id uuid        primary key references public.profiles(id) on delete cascade,
  categories text[]      not null check (cardinality(categories) between 1 and 2),
  radius_km  integer     not null default 25 check (radius_km in (10, 25, 50)),
  updated_at timestamptz not null default now()
);
alter table public.job_alerts enable row level security;
revoke all on public.job_alerts from public, anon, authenticated;

create or replace function public.my_job_alerts()
 returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'categories', coalesce(to_jsonb(a.categories), '[]'::jsonb),
    'radius_km', coalesce(a.radius_km, 25),
    'has_place', coalesce(p.helper_lat, p.last_lat) is not null and coalesce(p.helper_lng, p.last_lng) is not null)
  from public.profiles p left join public.job_alerts a on a.profile_id = p.id
  where p.id = auth.uid();
$f$;
revoke execute on function public.my_job_alerts() from public, anon;
grant execute on function public.my_job_alerts() to authenticated;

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
  if cardinality(v_cats) > 2 then
    raise exception 'Pick up to 2 categories';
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

-- Who gets the alert for a job. Server only. Area: the home base (helper_lat/lng: every member's), as the contacts functions do;
-- last_lat/lng alone is only filled in for helpers.
create or replace function public._job_alert_people(p_poster uuid, p_category text, p_lat double precision, p_lng double precision)
 returns setof uuid language sql stable security definer set search_path = public as $f$
  select a.profile_id
  from public.job_alerts a join public.profiles p on p.id = a.profile_id
  where exists (select 1 from unnest(a.categories) c where lower(c) = lower(p_category))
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

create or replace function public.notify_job_alerts()
 returns trigger language plpgsql security definer set search_path = public as $f$
declare
  v_ids jsonb;
begin
  if NEW.status is distinct from 'open' or coalesce(NEW.type, 'job') <> 'job'
     or public._is_shadow_banned(NEW.poster_id) or public._is_quiet_poster(NEW.poster_id) then
    return NEW;
  end if;
  select jsonb_agg(x::text) into v_ids from public._job_alert_people(NEW.poster_id, NEW.category, NEW.lat, NEW.lng) x;
  if v_ids is null then
    return NEW;
  end if;
  perform net.http_post(
    url := 'https://api.onesignal.com/notifications?c=push',
    headers := public._onesignal_headers(),
    body := jsonb_build_object(
      'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
      'include_aliases', jsonb_build_object('external_id', v_ids), 'target_channel', 'push',
      'headings', jsonb_build_object('en', '📣 New job: ' || NEW.category || case when NEW.price > 0 then ' · $' || NEW.price::text else '' end),
      'contents', jsonb_build_object('en', left(NEW.title, 120)),
      'data', jsonb_build_object('task_id', NEW.id),
      'url', 'https://yoodle.ca/?task_id=' || NEW.id::text,
      'ttl', 86400));
  return NEW;
exception when others then
  raise warning 'notify_job_alerts: %', sqlerrm;   -- the job is posted anyway
  return NEW;
end;
$f$;
revoke execute on function public.notify_job_alerts() from public, anon, authenticated;
drop trigger if exists trg_notify_job_alerts on public.tasks;
create trigger trg_notify_job_alerts after insert on public.tasks for each row execute function public.notify_job_alerts();
-- A private offer the poster makes public (offer_make_public) is new to everyone else. Not renewals or unclaims: those were alerted already.
drop trigger if exists trg_notify_job_alerts_public on public.tasks;
create trigger trg_notify_job_alerts_public after update of status on public.tasks for each row
  when (OLD.status = 'offered' and NEW.status = 'open') execute function public.notify_job_alerts();

create or replace function public.notify_new_job()
 returns trigger language plpgsql security definer set search_path = public as $function$
declare
  helper record;
  player_ids jsonb := '[]'::jsonb;
  dist_km float;
begin
  if public._is_shadow_banned(NEW.poster_id) or public._is_quiet_poster(NEW.poster_id) then return NEW; end if;  -- shadow ban (21 Dec 2026)
  if NEW.status != 'open' or coalesce(NEW.type,'') in ('agency_job','community_job') or NEW.lat is null or NEW.lng is null then
    return NEW;
  end if;
  for helper in
    select id, onesignal_id, last_lat, last_lng
    from profiles
    where visible_on_map = true
      and is_tester = public.is_tester(NEW.poster_id)
      and id != NEW.poster_id
      and last_lat is not null
      and last_lng is not null
      and not (coalesce(NEW.type, 'job') = 'job' and id in (select public._job_alert_people(NEW.poster_id, NEW.category, NEW.lat, NEW.lng)))  -- job alerts (30 Dec 2026)
  loop
    dist_km := 6371 * 2 * asin(sqrt(
      power(sin((radians(helper.last_lat) - radians(NEW.lat))/2), 2) +
      cos(radians(NEW.lat)) * cos(radians(helper.last_lat)) *
      power(sin((radians(helper.last_lng) - radians(NEW.lng))/2), 2)
    ));
    if dist_km <= 5 then
      player_ids := player_ids || jsonb_build_array(helper.id::text);
    end if;
  end loop;
  if jsonb_array_length(player_ids) = 0 then
    return NEW;
  end if;
  perform net.http_post(
    url := 'https://api.onesignal.com/notifications?c=push',
    headers := public._onesignal_headers(),
    body := jsonb_build_object(
      'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
      'include_aliases', jsonb_build_object('external_id', player_ids), 'target_channel', 'push',
      'headings', jsonb_build_object('en', '✨ New job nearby' || case when NEW.price > 0 then ': $' || NEW.price::text else '' end),
      'contents', jsonb_build_object('en', NEW.title || ' · ' || coalesce(split_part(NEW.address,',',1),'Nearby')),
      'data', jsonb_build_object('task_id', NEW.id),
      'url', 'https://yoodle.ca/?task_id=' || NEW.id::text,
      'ttl', 86400
    )
  );
  return NEW;
end;
$function$;

commit;

-- Rollback: first run notify_new_job() above again without the line marked "job alerts", then:
-- drop trigger if exists trg_notify_job_alerts on public.tasks;
-- drop trigger if exists trg_notify_job_alerts_public on public.tasks;
-- drop function if exists public.notify_job_alerts();
-- drop function if exists public._job_alert_people(uuid, text, double precision, double precision);
-- drop function if exists public.set_my_job_alerts(text[], integer);
-- drop function if exists public.my_job_alerts();
-- drop table if exists public.job_alerts;
