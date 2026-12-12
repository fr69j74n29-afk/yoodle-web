-- ═════════════════════════════════════════════════════════════════
-- Send notifications to members by device (11 Dec 2026, Rhea: Apple vs Android, app or website).
--
-- 1. public.member_devices: which kinds of device each member has used Yoodle on recently.
--    device  = 'ios' (iPhone or iPad), 'android', 'mac', 'windows', 'other' (Linux, Chromebook, unknown)
--    surface = 'app' (the iOS / Android app), 'pwa' (website added to the home screen), 'web' (browser)
--    One row per member, device and surface; last_seen is refreshed at most once an hour.
--    Written only by member_device_seen() below, called by js/member-device.js about once a day.
--    Not public.device_signals on purpose: that table is for fraud prevention only (privacy policy section 1,
--    App Review 5.1.2(iii)). This one is for choosing who gets an announcement, and stores no device ID.
--    Private: RLS on, no policies, no grants. Rows go when the account is deleted (cascade) or after 6 months unused.
--
-- 2. admin_send_notification() gets one more argument, p_device (default null = any device):
--    'ios'      → members who used Yoodle on an iPhone or iPad in the last 90 days (app or website)
--    'android'  → the same for Android phones and tablets
--    'computer' → the same for Mac, Windows and other computers
--    Only for the 'all' and 'helpers' audiences; ignored for one member by email.
--    Someone who uses several kinds of device counts in each of them. A push still goes to all their devices
--    (OneSignal sends by person, not by device).
--    The function body is the live one (11 Dec 2026, from 20261206_002) with the device filter added (marked "device").
--    The 10-argument version is dropped (two versions would make calls ambiguous). An admin page that doesn't send
--    p_device still works: it means any device, as before.
--
-- 3. pg_cron job 'member-devices-purge', monthly: deletes rows not seen for 6 months.
--
-- Run it in the Supabase SQL editor BEFORE the code that uses it reaches staging or yoodle.ca.
-- Safe to re-run. Undo: the rollback at the bottom.
-- ═════════════════════════════════════════════════════════════════

begin;

-- ── 1. member_devices ──
create table if not exists public.member_devices (
  profile_id uuid        not null references public.profiles(id) on delete cascade,
  device     text        not null check (device in ('ios', 'android', 'mac', 'windows', 'other')),
  surface    text        not null check (surface in ('app', 'pwa', 'web')),
  last_seen  timestamptz not null default now(),
  primary key (profile_id, device, surface)
);
alter table public.member_devices enable row level security;
revoke all on public.member_devices from public, anon, authenticated;
create index if not exists member_devices_device_seen on public.member_devices (device, last_seen);

-- The signed-in member reports the device they're on. Nothing to read back.
create or replace function public.member_device_seen(p_device text, p_surface text)
 returns void language plpgsql security definer set search_path = public as $f$
begin
  if auth.uid() is null then
    return;
  end if;
  if p_device is null or p_device not in ('ios', 'android', 'mac', 'windows', 'other')
     or p_surface is null or p_surface not in ('app', 'pwa', 'web') then
    raise exception 'Unknown device';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    return;   -- profile not created yet (first sign-in): the next call records it
  end if;
  insert into public.member_devices (profile_id, device, surface, last_seen)
  values (auth.uid(), p_device, p_surface, now())
  on conflict (profile_id, device, surface) do update set last_seen = now()
    where public.member_devices.last_seen < now() - interval '1 hour';
end;
$f$;

revoke execute on function public.member_device_seen(text, text) from public, anon;
grant execute on function public.member_device_seen(text, text) to authenticated;

-- ── 2. admin_send_notification with p_device ──
drop function if exists public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean);

create or replace function public.admin_send_notification(
  p_audience   text,
  p_kind       text,
  p_title      text,
  p_body       text default null,
  p_link       text default null,
  p_link_label text default null,
  p_email      text default null,
  p_category   text default null,
  p_dry_run    boolean default false,
  p_push       boolean default false,
  p_device     text default null
) returns integer
language plpgsql security definer set search_path = public as $function$
declare
  v_ids  uuid[];
  v_new  uuid[];
  v_n    integer;
  v_i    integer;
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;

  p_kind       := nullif(trim(p_kind), '');
  p_title      := nullif(trim(p_title), '');
  p_body       := nullif(trim(p_body), '');
  p_link       := nullif(trim(p_link), '');
  p_link_label := nullif(trim(p_link_label), '');
  p_category   := nullif(trim(p_category), '');
  p_device     := nullif(trim(p_device), '');   -- device

  if p_kind is null or p_title is null then
    raise exception 'Kind and title are required';
  end if;
  if (p_link is null) <> (p_link_label is null) then
    raise exception 'Give both a link and a button label, or neither';
  end if;
  if p_device is not null and p_device not in ('ios', 'android', 'computer') then   -- device
    raise exception 'Unknown device %', p_device;
  end if;

  if p_audience = 'user' then
    select array_agg(u.id) into v_ids
    from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = lower(trim(coalesce(p_email, '')));
    if v_ids is null then
      raise exception 'No member with the email %', p_email;
    end if;
  elsif p_audience in ('all', 'helpers') then
    select array_agg(p.id) into v_ids
    from public.profiles p
    where not coalesce(p.is_tester, false)
      and not coalesce(p.is_demo, false)
      and not exists (select 1 from public.suspended_users s where s.user_id = p.id)
      and (p_audience = 'all'
           or (p_category is null and coalesce(cardinality(p.helper_categories), 0) > 0)
           or (p_category is not null and p_category = any(p.helper_categories)))
      -- device: used Yoodle on that kind of device in the last 90 days
      and (p_device is null or exists (
            select 1 from public.member_devices d
            where d.profile_id = p.id
              and d.last_seen > now() - interval '90 days'
              and case p_device
                    when 'computer' then d.device in ('mac', 'windows', 'other')
                    else d.device = p_device
                  end));
  else
    raise exception 'Unknown audience %', p_audience;
  end if;

  if v_ids is null then
    return 0;
  end if;

  if p_dry_run then
    -- Count people who would actually get a new row (an invite: kind skips people who already have it).
    select count(*) into v_n from unnest(v_ids) as t(id)
    where p_kind not like 'invite:%'
       or not exists (select 1 from public.notifications n where n.profile_id = t.id and n.kind = p_kind);
    return v_n;
  end if;

  with ins as (
    insert into public.notifications (profile_id, kind, title, body, link, link_label)
    select t.id, p_kind, p_title, p_body, p_link, p_link_label
    from unnest(v_ids) as t(id)
    on conflict do nothing
    returning profile_id
  )
  select array_agg(profile_id) into v_new from ins;
  v_n := coalesce(cardinality(v_new), 0);

  -- push: the people who just got it, 2,000 per OneSignal request
  if p_push and v_n > 0 then
    v_i := 1;
    while v_i <= v_n loop
      perform net.http_post(
        url := 'https://api.onesignal.com/notifications?c=push',
        headers := public._onesignal_headers(),
        body := jsonb_build_object(
          'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
          'include_aliases', jsonb_build_object('external_id',
             (select jsonb_agg(x::text) from unnest(v_new[v_i : v_i + 1999]) as x)),
          'target_channel', 'push',
          'headings', jsonb_build_object('en', p_title),
          'contents', jsonb_build_object('en', coalesce(p_body, p_title)),
          'url', 'https://yoodle.ca/?nt=1',
          'data', jsonb_build_object('kind', p_kind),
          'ttl', 86400
        )
      );
      v_i := v_i + 2000;
    end loop;
  end if;

  return v_n;
end;
$function$;

revoke execute on function public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean, text) to authenticated;

-- ── 3. monthly clean-up ──
select cron.unschedule(jobid) from cron.job where jobname = 'member-devices-purge';
select cron.schedule('member-devices-purge', '43 7 1 * *',
  $$delete from public.member_devices where last_seen < now() - interval '6 months'$$);

commit;

-- ═════════════════════════════════════════════════════════════════
-- ROLLBACK (run by hand). Put the admin page back first, or it sends p_device to a function without it.
--   begin;
--   select cron.unschedule(jobid) from cron.job where jobname = 'member-devices-purge';
--   drop function if exists public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean, text);
--   drop function if exists public.member_device_seen(text, text);
--   drop table if exists public.member_devices;
--   commit;
-- then re-run supabase/migrations/20261206_002_admin_notification_push.sql (the 10-argument version).
-- ═════════════════════════════════════════════════════════════════
