-- ═════════════════════════════════════════════════════════════════
-- Where chats are opened from (29 Dec 2026, Rhea): Activity, Messages, a notification or link, or somewhere else.
-- Shown in admin.html → WHERE CHATS ARE OPENED. Counted by js/chat-source.js.
--
-- 1. public.chat_open_counts: one number per Toronto day and place. No member, chat or message is stored, so there is
--    nothing to remove when an account is deleted. Private: RLS on, no policies, no grants.
-- 2. log_chat_open(p_src): the signed-in member's app adds 1 for today. Admin, test and demo accounts don't count.
-- 3. admin_chat_opens(): admins only. Totals for today, 7 and 30 days.
--
-- New objects only: nothing existing changes. Until it has run, the app only leaves a console warning and the admin
-- section says it could not load. Safe to re-run. Undo: the rollback at the bottom.
-- ═════════════════════════════════════════════════════════════════

begin;

create table if not exists public.chat_open_counts (
  day   date    not null,
  src   text    not null check (src in ('activity', 'messages', 'link', 'other')),
  opens integer not null default 0,
  primary key (day, src)
);
alter table public.chat_open_counts enable row level security;
revoke all on public.chat_open_counts from public, anon, authenticated;

create or replace function public.log_chat_open(p_src text)
 returns void language plpgsql security definer set search_path = public as $f$
begin
  if auth.uid() is null or p_src is null or p_src not in ('activity', 'messages', 'link', 'other') then
    return;
  end if;
  if public.is_admin() or not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and not coalesce(p.is_tester, false) and not coalesce(p.is_demo, false)) then
    return;
  end if;
  insert into public.chat_open_counts as c (day, src, opens)
  values ((now() at time zone 'America/Toronto')::date, p_src, 1)
  on conflict (day, src) do update set opens = c.opens + 1;
end;
$f$;
revoke execute on function public.log_chat_open(text) from public, anon;
grant execute on function public.log_chat_open(text) to authenticated;

create or replace function public.admin_chat_opens()
 returns table (src text, d1 bigint, d7 bigint, d30 bigint, first_day date)
 language plpgsql stable security definer set search_path = public as $f$
declare
  v_today date := (now() at time zone 'America/Toronto')::date;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  select c.src,
         coalesce(sum(c.opens) filter (where c.day = v_today), 0)::bigint,
         coalesce(sum(c.opens) filter (where c.day > v_today - 7), 0)::bigint,
         coalesce(sum(c.opens) filter (where c.day > v_today - 30), 0)::bigint,
         min(c.day)
  from public.chat_open_counts c
  group by c.src;
end;
$f$;
revoke execute on function public.admin_chat_opens() from public, anon;
grant execute on function public.admin_chat_opens() to authenticated;

commit;

-- Rollback:
-- drop function if exists public.admin_chat_opens();
-- drop function if exists public.log_chat_open(text);
-- drop table if exists public.chat_open_counts;
