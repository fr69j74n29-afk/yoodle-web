-- ═════════════════════════════════════════════════════════════════
-- Admin notifications can also go out as a phone push (6 Dec 2026, Rhea: "what if it's important information").
--
-- admin_send_notification() gets one more argument, p_push (default false). With p_push = true, everyone who got
-- the notification in their bell also gets a OneSignal push (app and website, where they allowed notifications):
--   heading = the title, text = the body (or the title when there's no body).
--   Tapping the push opens Yoodle with the bell open (https://yoodle.ca/?nt=1, handled in js/main.js + js/session.js).
--   The notification's own link is not used for the push: it stays a "label ↗" in the bell (tap the link, not the notification).
-- Sent the same way as the app's other pushes (notify_assigned etc.): pg_net + _onesignal_headers(), by external_id,
-- in batches of 2,000 people. "invite:" kinds only push people who got a new row.
-- The dry run is unchanged (counts people who would get the notification).
--
-- The function body is the live one (6 Dec 2026) with the push added (marked "push").
-- The old 9-argument version is dropped (two versions would make calls ambiguous). An admin page that doesn't send
-- p_push still works: p_push defaults to false, so it sends to the bell only, as before.
-- Undo: re-run supabase/migrations/20261117_001_admin_send_notification.sql, after
--   drop function public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean);
-- Safe to re-run.
-- ═════════════════════════════════════════════════════════════════

begin;

drop function if exists public.admin_send_notification(text, text, text, text, text, text, text, text, boolean);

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
  p_push       boolean default false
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

  if p_kind is null or p_title is null then
    raise exception 'Kind and title are required';
  end if;
  if (p_link is null) <> (p_link_label is null) then
    raise exception 'Give both a link and a button label, or neither';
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
           or (p_category is not null and p_category = any(p.helper_categories)));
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

revoke execute on function public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.admin_send_notification(text, text, text, text, text, text, text, text, boolean, boolean) to authenticated;

commit;
