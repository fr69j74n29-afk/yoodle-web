-- One-off copy (NOT a migration: run by hand only after Roman approves the privacy policy change, and after
-- that change is live on yoodle.ca).
--
-- Fills public.member_devices (migration 20261211_001) from the last 90 days of WEBSITE device signals, so the
-- admin Device filter (Apple / Android / computer) works now instead of filling up over the next days.
--   • Website and home-screen (pwa) rows only. Rows from the iOS app (platform 'ios') are NOT used, so nothing
--     the app collected is used for this (Apple's privacy answers stay as they are).
--   • Only the kind of device is taken, from the browser's user agent: iPhone/iPad/iPod → 'ios', Android → 'android',
--     Mac → 'mac', Windows → 'windows', anything else → 'other'. No device ID, fingerprint, IP address or screen
--     is copied. An iPad whose Safari reports itself as a Mac lands under 'mac' (computer); the new code tells them
--     apart from now on.
--   • last_seen = the member's latest signal of that kind, so the 90-day window and the 6-month clean-up apply as usual.
--   • A row the new code already wrote keeps its newer last_seen.
-- Deleted accounts are skipped (their signals have no profile any more).
--
-- Expected (11 Dec 2026): about 240 members, e.g. ~105 iPhone/iPad, ~82 Android, ~60 computers (some members in more than one).

-- 1. Preview: run this first. It changes nothing.
with k as (
  select s.profile_id,
         case when s.user_agent ~* 'iphone|ipad|ipod' then 'ios'
              when s.user_agent ~* 'android'          then 'android'
              when s.user_agent ~* 'macintosh'        then 'mac'
              when s.user_agent ~* 'windows'          then 'windows'
              else 'other' end as device
  from public.device_signals s
  join public.profiles p on p.id = s.profile_id
  where s.platform in ('web', 'pwa')
    and s.created_at > now() - interval '90 days'
)
select device, count(distinct profile_id) as members from k group by device order by members desc;

-- 2. The copy.
begin;

insert into public.member_devices (profile_id, device, surface, last_seen)
select s.profile_id,
       case when s.user_agent ~* 'iphone|ipad|ipod' then 'ios'
            when s.user_agent ~* 'android'          then 'android'
            when s.user_agent ~* 'macintosh'        then 'mac'
            when s.user_agent ~* 'windows'          then 'windows'
            else 'other' end,
       case when s.platform = 'pwa' then 'pwa' else 'web' end,
       max(s.created_at)
from public.device_signals s
join public.profiles p on p.id = s.profile_id
where s.platform in ('web', 'pwa')
  and s.created_at > now() - interval '90 days'
group by 1, 2, 3
on conflict (profile_id, device, surface) do update
  set last_seen = greatest(public.member_devices.last_seen, excluded.last_seen);

commit;

-- 3. Check: members per device kind now in the table.
select device, count(distinct profile_id) as members from public.member_devices group by device order by members desc;

-- UNDO (by hand): the table started on 12 Dec 2026 at about 02:56 UTC. Rows from the copy have older last_seen
-- times, unless the member has opened Yoodle since (then the row is theirs anyway). Removes the copied rows only:
--   delete from public.member_devices where last_seen < '2026-12-12 02:50:00+00';
