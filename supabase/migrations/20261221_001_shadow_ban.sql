-- Shadow ban (21 Dec 2026, Rhea). An admin can shadow-ban an account from admin.html, next to Suspend.
-- A shadow-banned member sees Yoodle as normal, but nothing they do reaches anyone else:
--   * their messages are saved but only they can read them: no push, no unread email, no reminder
--     (messages to the Yoodle team / Yoodi / admins still arrive, so support chats keep working)
--   * their helper pin, spotlight, Ready to Work entry, jobs, applications, ratings and reactions are hidden from others
--   * other members' inboxes, contacts and job lists hide them (my_blocked_ids, which the app treats as "hidden everywhere")
--   * no pushes for their new jobs, applications or assignments, no bell notices to others, no invite emails
-- Lifting the ban deletes the messages they sent while banned (Rhea: "drop them"). Earlier messages show again.
-- Not covered here: Halo's copy (role yoodle_sweep bypasses RLS) still includes them, so Yoodi may still suggest
-- their helper profile or jobs until yoodle-halo filters shadow_banned_users too; tutor.yoodle.ca tables.
-- Functions below are the live definitions of 21 Dec 2026 with only the shadow-ban lines added.

-- 1. The list (admins only, through the RPCs at the end; RLS on, no policies, like suspended_users)
create table if not exists public.shadow_banned_users (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  reason    text,
  banned_at timestamptz not null default now()
);
alter table public.shadow_banned_users enable row level security;
revoke all on table public.shadow_banned_users from anon, authenticated; -- live already has no grants (checked 23 Dec 2026)

-- For triggers and SECURITY DEFINER code only (no auth context needed)
create or replace function public._is_shadow_banned(p uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.shadow_banned_users where user_id = p);
$$;
revoke all on function public._is_shadow_banned(uuid) from public, anon, authenticated;

-- For RLS: true when p is shadow-banned AND isn't the person asking, so a banned member asking about themselves
-- always gets false (their own content stays visible to them and the check can't reveal the ban)
create or replace function public._shadow_hidden(p uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select p is distinct from auth.uid() and exists (select 1 from public.shadow_banned_users where user_id = p);
$$;
revoke all on function public._shadow_hidden(uuid) from public;
grant execute on function public._shadow_hidden(uuid) to anon, authenticated;

-- 2. Hide them from everyone else's reads (restrictive: added on top of the existing policies).
--    is_admin() can't be run by anon, so policies that use it are for signed-in members only
--    (anon can't read messages, reactions or applications anyway).
drop policy if exists shadow_ban_messages on public.messages;
create policy shadow_ban_messages on public.messages as restrictive for select to authenticated
  using (not public._shadow_hidden(sender_id) or public.is_admin()
         or receiver_id = public.support_team_id() or receiver_id = public.yoodi_account_id());

drop policy if exists shadow_ban_reactions on public.message_reactions;
create policy shadow_ban_reactions on public.message_reactions as restrictive for select to authenticated
  using (not public._shadow_hidden(user_id) or public.is_admin());

-- tasks: signed-out visitors (guest map, job.html) can't run is_admin(), so they get their own policy
drop policy if exists shadow_ban_tasks on public.tasks;
drop policy if exists shadow_ban_tasks_anon on public.tasks;
create policy shadow_ban_tasks_anon on public.tasks as restrictive for select to anon
  using (not public._shadow_hidden(poster_id));
create policy shadow_ban_tasks on public.tasks as restrictive for select to authenticated
  using (not public._shadow_hidden(poster_id) or public.is_admin()
         or coalesce(type, 'job') in ('support_chat', 'yoodi_chat')
         or doer_id = auth.uid() or claimer_id = auth.uid());

drop policy if exists shadow_ban_applications on public.applications;
create policy shadow_ban_applications on public.applications as restrictive for select to authenticated
  using (not public._shadow_hidden(applicant_id) or public.is_admin());

drop policy if exists shadow_ban_ratings on public.ratings;
create policy shadow_ban_ratings on public.ratings as restrictive for select to public
  using (not public._shadow_hidden(rater_id));

-- 3. Bell notices to other members caused by a shadow-banned member's own action are dropped
--    (contact requests, offers, ...). Cron jobs and admins (auth.uid() not banned) are unaffected.
create or replace function public._shadow_ban_drop_notification()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null and new.profile_id is distinct from auth.uid() and public._is_shadow_banned(auth.uid()) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists shadow_ban_drop_notification on public.notifications;
create trigger shadow_ban_drop_notification before insert on public.notifications
  for each row execute function public._shadow_ban_drop_notification();

-- 4. Functions changed (live definitions + shadow-ban lines)

-- my_blocked_ids: the "hidden everywhere" list (inbox, contacts, open jobs, and the app's hiddenUserIds)
CREATE OR REPLACE FUNCTION public.my_blocked_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT blocked_id FROM public.blocks WHERE blocker_id = auth.uid()
  UNION
  SELECT blocker_id FROM public.blocks WHERE blocked_id = auth.uid()
  UNION
  SELECT user_id FROM public.shadow_banned_users WHERE user_id IS DISTINCT FROM auth.uid();  -- shadow ban (21 Dec 2026)
$function$;

-- get_helpers_near: no map pin
CREATE OR REPLACE FUNCTION public.get_helpers_near(user_lat double precision, user_lng double precision, radius_km double precision DEFAULT 75, lim integer DEFAULT 300, exclude_user_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, name text, rating numeric, last_lat double precision, last_lng double precision, avatar_color text, helper_categories text[], helper_bio text, helper_rate numeric, helper_rate_type text, show_on_map boolean, is_tester boolean, distance_km double precision)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
    select p.id, p.name, p.rating,
           case when p.id = auth.uid() then p.last_lat else public._shift_lat(p.id, k.s, p.last_lat) end s_lat,
           case when p.id = auth.uid() then p.last_lng else public._shift_lng(p.id, k.s, p.last_lng) end s_lng,
           p.avatar_color, p.helper_categories, p.helper_bio, p.helper_rate, p.helper_rate_type, p.show_on_map, p.is_tester
      from public.profiles p cross join (select public._map_salt() s) k
     where p.visible_on_map = true
       and not public._shadow_hidden(p.id)  -- shadow ban (21 Dec 2026)
       and p.last_lat is not null and p.last_lng is not null
       and (exclude_user_id is null or p.id <> exclude_user_id)
       and (not coalesce(p.is_tester, false) or public.is_tester(auth.uid()))
  ) h
  cross join lateral (select public._km(user_lat, user_lng, h.s_lat, h.s_lng) d) x
  where x.d <= radius_km
  order by x.d
  limit least(greatest(coalesce(lim, 300), 1), 500)
$function$;

-- pick_spotlight_helper: never in the spotlight
CREATE OR REPLACE FUNCTION public.pick_spotlight_helper()
 RETURNS TABLE(profile_id uuid, area_label text, skills text[])
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  WITH h AS (
    SELECT p.id, p.helper_address,
           array_remove(p.helper_categories, 'Childcare') AS cats
    FROM profiles p
    WHERE p.helper_lat IS NOT NULL
      AND p.show_on_map AND NOT p.is_tester
      AND p.visible_on_map IS NOT FALSE
      AND NOT EXISTS (SELECT 1 FROM suspended_users su WHERE su.user_id = p.id)
      AND NOT public._is_shadow_banned(p.id)  -- shadow ban (21 Dec 2026)
      AND EXISTS (
        SELECT 1 FROM unnest(string_to_array(p.helper_address, ',')) AS a(part)
        WHERE btrim(a.part) IN ('Ontario','Quebec','Québec','British Columbia','Alberta',
          'Manitoba','Saskatchewan','Nova Scotia','New Brunswick',
          'Newfoundland and Labrador','Prince Edward Island','Yukon',
          'Northwest Territories','Nunavut'))
      AND (p.helper_expires_at IS NULL OR p.helper_expires_at > now())
  ),
  parts AS (
    SELECT h.id, h.cats,
           array_agg(t ORDER BY ord) FILTER (
             WHERE t !~ '^\d'
               AND t !~* '^[A-Z]\d[A-Z]\s?\d[A-Z]\d$'
               AND t <> 'Canada'
           ) AS keep
    FROM h,
         unnest(string_to_array(h.helper_address, ',')) WITH ORDINALITY AS u(raw, ord),
         btrim(raw) AS t
    GROUP BY h.id, h.cats
  )
  SELECT x.id,
         array_to_string(x.keep[greatest(1, cardinality(x.keep) - 2):], ', '),
         x.cats
  FROM parts x
  WHERE cardinality(x.cats) > 0
    AND cardinality(x.keep) > 0
  ORDER BY (SELECT max(s.created_at) FROM social_posts s WHERE s.profile_id = x.id
              AND s.status IN ('posted','partial')) NULLS FIRST,
           random()
  LIMIT 1;
$function$;

-- get_ready_ids: not in Ready to Work for others
CREATE OR REPLACE FUNCTION public.get_ready_ids()
 RETURNS TABLE(profile_id uuid, today boolean, tomorrow boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select (now() at time zone 'America/Toronto')::date as t)
  select r.profile_id,
         bool_or(r.work_date = d.t)     as today,
         bool_or(r.work_date = d.t + 1) as tomorrow
    from public.ready_to_work r cross join d
    join public.profiles p on p.id = r.profile_id
   where public._ff('ready_to_work')
     and r.work_date in (d.t, d.t + 1)
     and p.visible_on_map
     and public._rtw_cat_ok(p.helper_categories)
     and not exists (select 1 from public.suspended_users s where s.user_id = r.profile_id)
     and not public._shadow_hidden(r.profile_id)  -- shadow ban (21 Dec 2026)
   group by r.profile_id;
$function$;

-- notify_new_message: no push for their messages (except to the Yoodle team and admins)
CREATE OR REPLACE FUNCTION public.notify_new_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sender_name text;
  v_receiver_token text;
  v_sender_token text;
  v_task_title text;
  v_app_status text;
begin
  if NEW.sender_id = NEW.receiver_id then return NEW; end if;
  if public._is_shadow_banned(NEW.sender_id) and NEW.receiver_id is distinct from public.support_team_id()
     and not public.is_admin_profile(NEW.receiver_id) then return NEW; end if;  -- shadow ban (21 Dec 2026)
  if NEW.receiver_id = public.yoodi_account_id() then return NEW; end if;  -- Yoodi never gets pushes
  if NEW.sender_id = public.yoodi_account_id() and exists (select 1 from public.messages mm where mm.conversation_id = NEW.conversation_id and mm.sender_id = NEW.receiver_id and mm.created_at > now() - interval '3 minutes') then return NEW; end if;  -- member is in the chat
  if NEW.sender_id = public.support_team_id() and exists (select 1 from public.tasks tt where tt.id = NEW.task_id and tt.type = 'support_chat') and exists (select 1 from public.messages mm where mm.conversation_id = NEW.conversation_id and mm.sender_id = NEW.receiver_id and mm.created_at > now() - interval '3 minutes') then return NEW; end if;  -- member is in the support chat (26 Nov 2026)

  select onesignal_id into v_receiver_token from profiles where id = NEW.receiver_id;
  -- targets the user (external_id), not a single device

  select onesignal_id into v_sender_token from profiles where id = NEW.sender_id;
  if v_sender_token = v_receiver_token then return NEW; end if;

  select status into v_app_status from applications
  where task_id = NEW.task_id and applicant_id = NEW.receiver_id;
  if v_app_status in ('withdrawn', 'rejected') then return NEW; end if;

  select name into v_sender_name from profiles where id = NEW.sender_id;
  select title into v_task_title from tasks where id = NEW.task_id;

  perform net.http_post(
    url := 'https://api.onesignal.com/notifications?c=push',
    headers := public._onesignal_headers(),
    body := jsonb_build_object(
      'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
      'include_aliases', jsonb_build_object('external_id', jsonb_build_array(NEW.receiver_id::text)), 'target_channel', 'push',
      'headings', jsonb_build_object('en', '💬 ' || coalesce(v_sender_name, 'Someone')),
      'contents', jsonb_build_object('en', coalesce(v_task_title, 'Job') || ': ' || left(NEW.body, 80)),
      'url', 'https://yoodle.ca/?task_id=' || NEW.task_id::text || '&conv_id=' || NEW.conversation_id::text,
      'ttl', 86400,
      'data', jsonb_build_object(
        'task_id', NEW.task_id::text,
        'conversation_id', NEW.conversation_id::text
      )
    )
  );
  return NEW;
end;
$function$;

-- send_unread_message_emails / send_unread_message_reminders: no emails about their messages
CREATE OR REPLACE FUNCTION public.send_unread_message_emails()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public' -- added 23 Dec 2026 (site check); every call inside is schema-qualified or built in
AS $function$
DECLARE
  r RECORD;
  v_recipient_email text;
  v_recipient_name  text;
  v_greeting        text;
  v_subject         text;
  v_link            text;
  v_tip_html        text;
  v_tip_text        text;
  v_why             text;
BEGIN
  FOR r IN
    SELECT m.receiver_id,
           count(*) AS unread_count,
           count(DISTINCT m.sender_id) AS sender_count,
           min(coalesce(p_sender.name, 'A neighbour')) AS first_sender_name,
           bool_and(t.type = 'help_offer' AND m.receiver_id = c.applicant_id) AS all_requests,
           bool_and(t.type = 'admin_note') AS all_team,
           min(m.created_at) AS oldest_unread,
           array_agg(m.id) AS message_ids,
           (array_agg(m.task_id ORDER BY m.created_at DESC))[1] AS latest_task,
           (array_agg(m.conversation_id ORDER BY m.created_at DESC))[1] AS latest_conv,
           string_agg(
             '<li style="margin-bottom:10px"><strong>' || public._esc(coalesce(p_sender.name, 'Someone')) || '</strong>' ||
             CASE WHEN t.type = 'help_offer' AND m.receiver_id = c.applicant_id
                  THEN ' sent you a job request'
                  WHEN t.type = 'admin_note' THEN ''
                  ELSE ' on "' || public._esc(coalesce(t.title, 'a job')) || '"' END ||
             CASE WHEN t.type = 'admin_note'
                  THEN ':<br>' || replace(public._esc(left(replace(m.body, E'\r', ''), 1500)), E'\n', '<br>') || CASE WHEN length(m.body) > 1500 THEN '…' ELSE '' END
                  ELSE ': ' || replace(public._esc(left(replace(m.body, E'\r', ''), 140)), E'\n', '<br>') || CASE WHEN length(m.body) > 140 THEN '…' ELSE '' END END ||
             '<br><a href="https://yoodle.ca/?task_id=' || m.task_id || '&conv_id=' || m.conversation_id || '">Reply →</a></li>',
             '' ORDER BY m.created_at DESC
           ) AS threads_html,
           string_agg(
             '- ' || coalesce(p_sender.name, 'Someone') ||
             CASE WHEN t.type = 'help_offer' AND m.receiver_id = c.applicant_id
                  THEN ' sent you a job request' WHEN t.type = 'admin_note' THEN ''
                  ELSE ' on "' || coalesce(t.title, 'a job') || '"' END ||
             CASE WHEN t.type = 'admin_note' THEN E':\n' || left(m.body, 1500) || CASE WHEN length(m.body) > 1500 THEN '…' ELSE '' END
                  ELSE ': ' || left(m.body, 140) || CASE WHEN length(m.body) > 140 THEN '…' ELSE '' END END || E'\n  Reply: https://yoodle.ca/?task_id=' || m.task_id || '&conv_id=' || m.conversation_id,
             E'\n' ORDER BY m.created_at DESC
           ) AS threads_text
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    JOIN tasks t ON t.id = m.task_id
    JOIN profiles p_sender ON p_sender.id = m.sender_id
    WHERE m.sender_id <> m.receiver_id
      AND m.email_sent_at IS NULL
      AND c.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.suspended_users s WHERE s.user_id = m.sender_id)
      AND NOT EXISTS (SELECT 1 FROM public.shadow_banned_users sb WHERE sb.user_id = m.sender_id)  -- shadow ban (21 Dec 2026)
      AND t.status NOT IN ('completed', 'cancelled', 'expired')
      AND (
        (m.receiver_id = c.poster_id    AND c.poster_last_read_at    < m.created_at)
        OR
        (m.receiver_id = c.applicant_id AND c.applicant_last_read_at < m.created_at)
      )
    GROUP BY m.receiver_id
    HAVING min(m.created_at) <= now() - interval '30 minutes'
  LOOP
    SELECT email INTO v_recipient_email FROM auth.users WHERE id = r.receiver_id;
    IF v_recipient_email IS NULL THEN
      CONTINUE;
    END IF;

    SELECT name INTO v_recipient_name FROM profiles WHERE id = r.receiver_id;
    v_greeting := CASE WHEN coalesce(trim(v_recipient_name), '') = '' THEN 'Hi there,'
                       ELSE 'Hi ' || v_recipient_name || ',' END;

    IF r.all_team THEN
      v_subject := 'A message from the Yoodle team';
    ELSIF r.sender_count = 1 AND r.all_requests THEN
      v_subject := r.first_sender_name || ' has a job request for you on Yoodle';
    ELSIF r.sender_count = 1 AND r.unread_count = 1 THEN
      v_subject := r.first_sender_name || ' sent you a message on Yoodle';
    ELSIF r.sender_count = 1 THEN
      v_subject := r.first_sender_name || ' sent you ' || r.unread_count || ' messages on Yoodle';
    ELSE
      v_subject := r.unread_count || ' new messages from your Yoodle neighbours';
    END IF;

    v_link := 'https://yoodle.ca/?task_id=' || r.latest_task || '&conv_id=' || r.latest_conv;
    v_why := CASE WHEN r.all_team THEN 'You''re getting this because the Yoodle team messaged you on Yoodle, '
                  ELSE 'You''re getting this because a neighbour messaged you on Yoodle, ' END;
    IF r.all_requests THEN
      v_tip_html := '<p>Neighbours often ask a few helpers at once, so a quick reply gives you the best chance at the job. Not available? A short "Sorry, I can''t this time" helps them too.</p>';
      v_tip_text := E'Neighbours often ask a few helpers at once, so a quick reply gives you the best chance at the job. Not available? A short "Sorry, I can''t this time" helps them too.\n\n';
    ELSE
      v_tip_html := '';
      v_tip_text := '';
    END IF;

    PERFORM net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'resend_api_key'),
        'Idempotency-Key', 'unread-batch/' || (r.message_ids)[1]::text
      ),
      body := jsonb_build_object(
        'from', 'Yoodle <notifications@yoodle.ca>',
        'to', v_recipient_email,
        'reply_to', 'support@yoodle.ca',
        'headers', jsonb_build_object('List-Unsubscribe', '<mailto:unsubscribe@yoodle.ca?subject=unsubscribe>'),
        'subject', v_subject,
        'html', CASE WHEN r.all_team THEN '' ELSE '<p>' || public._esc(v_greeting) || '</p>' END ||
                CASE WHEN r.all_team THEN '<ul style="padding-left:18px;list-style:none">' ELSE '<p>You have unread messages waiting on Yoodle:</p><ul style="padding-left:18px">' END ||
                r.threads_html || '</ul>' || v_tip_html ||
                '<p><a href="' || v_link || '" style="display:inline-block;padding:10px 18px;background:#178A52;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Open the chat</a></p>' ||
                '<hr><p style="font-size:12px;color:#666">' ||
                public._esc(v_why) ||
                'the neighbourhood help app. To stop these emails, reply with "unsubscribe".</p>',
        'text', CASE WHEN r.all_team THEN '' ELSE v_greeting || E'\n\nYou have unread messages waiting on Yoodle:\n\n' END || r.threads_text || E'\n\n' ||
                v_tip_text || 'Open the chat: ' || v_link ||
                E'\n\n--\n' || v_why || 'the neighbourhood help app. To stop these emails, reply with "unsubscribe".'
      )
    );

    UPDATE messages SET email_sent_at = now() WHERE id = ANY(r.message_ids);
    PERFORM pg_sleep(0.2);
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_unread_message_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  r record;
  v_key text;
  v_local timestamp := now() at time zone 'America/Toronto';
  v_first text;
  v_subject text;
  v_link text;
begin
  if v_local::time < time '09:00' or v_local::time >= time '20:00' then return; end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then raise exception 'resend_api_key missing in Vault'; end if;

  for r in
    select m.receiver_id,
           count(*) as unread_count,
           count(distinct m.sender_id) as sender_count,
           min(coalesce(ps.name, 'A neighbour')) as first_sender_name,
           array_agg(m.id) as message_ids,
           (array_agg(m.task_id order by m.created_at desc))[1] as latest_task,
           (array_agg(m.conversation_id order by m.created_at desc))[1] as latest_conv,
           string_agg('<li><strong>' || public._esc(coalesce(ps.name, 'Someone')) || '</strong>: ' ||
                      public._esc(left(m.body, 100)) || '</li>', '' order by m.created_at desc) as threads_html,
           string_agg('- ' || coalesce(ps.name, 'Someone') || ': ' || left(m.body, 100), E'\n' order by m.created_at desc) as threads_text
      from messages m
      join conversations c on c.id = m.conversation_id
      join tasks t on t.id = m.task_id
      join profiles ps on ps.id = m.sender_id
      join profiles pr on pr.id = m.receiver_id
     where m.sender_id <> m.receiver_id
       and m.reminder_sent_at is null
       and t.type <> 'admin_note'
       and m.email_sent_at between now() - interval '7 days' and now() - interval '24 hours'
       and c.status = 'active'
       and t.status not in ('completed', 'cancelled', 'expired')
       and ((m.receiver_id = c.poster_id    and c.poster_last_read_at    < m.created_at)
         or (m.receiver_id = c.applicant_id and c.applicant_last_read_at < m.created_at))
       and not coalesce(pr.email_opt_out, false)
       and not exists (select 1 from suspended_users s where s.user_id in (m.receiver_id, m.sender_id))
       and not exists (select 1 from shadow_banned_users sb where sb.user_id = m.sender_id)  -- shadow ban (21 Dec 2026)
       and m.body not like '❌ %' and m.body not like '✅ %'
     group by m.receiver_id
  loop
    select nullif(split_part(trim(coalesce(name, '')), ' ', 1), '') into v_first from profiles where id = r.receiver_id;
    if v_first ~ '[0-9_@.]' then v_first := null; end if;

    v_subject := case when r.sender_count = 1
                      then 'Reminder: ' || r.first_sender_name || ' is waiting for your reply on Yoodle'
                      else 'Reminder: ' || r.sender_count || ' neighbours are waiting for your reply on Yoodle' end;
    v_link := 'https://yoodle.ca/?task_id=' || r.latest_task || '&conv_id=' || r.latest_conv;

    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'Authorization', 'Bearer ' || v_key,
                                    'Idempotency-Key', 'unread-reminder/' || (r.message_ids)[1]::text),
      body := jsonb_build_object(
        'from', 'Yoodle <notifications@yoodle.ca>',
        'to', (select email from auth.users where id = r.receiver_id),
        'reply_to', 'support@yoodle.ca',
        'headers', jsonb_build_object('List-Unsubscribe', '<mailto:unsubscribe@yoodle.ca?subject=unsubscribe>'),
        'subject', v_subject,
        'html', '<p>Hi ' || coalesce(public._esc(v_first), 'there') || ',</p>' ||
                '<p>Just a reminder: you still have unread messages on Yoodle.</p><ul style="padding-left:18px">' ||
                r.threads_html || '</ul>' ||
                '<p>Even a quick "yes" or "sorry, not this time" helps your neighbour plan.</p>' ||
                '<p><a href="' || v_link || '" style="display:inline-block;padding:10px 18px;background:#178A52;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Open the chat</a></p>' ||
                '<hr><p style="font-size:12px;color:#666">This is the only reminder we send for these messages. ' ||
                'To stop Yoodle emails, reply with "unsubscribe".</p>',
        'text', 'Hi ' || coalesce(v_first, 'there') || E',\n\nJust a reminder: you still have unread messages on Yoodle.\n\n' ||
                r.threads_text || E'\n\nEven a quick "yes" or "sorry, not this time" helps your neighbour plan.\n\nOpen the chat: ' || v_link ||
                E'\n\n--\nThis is the only reminder we send for these messages. To stop Yoodle emails, reply with "unsubscribe".'
      )
    );

    update messages set reminder_sent_at = now() where id = any(r.message_ids);
    perform pg_sleep(0.2);
  end loop;
end
$function$;

-- notify_new_job: no "new job near you" push for their jobs
CREATE OR REPLACE FUNCTION public.notify_new_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  helper record;
  player_ids jsonb := '[]'::jsonb;
  dist_km float;
begin
  if public._is_shadow_banned(NEW.poster_id) then return NEW; end if;  -- shadow ban (21 Dec 2026)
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
      'headings', jsonb_build_object('en', '✨ New job nearby: $' || NEW.price::text),
      'contents', jsonb_build_object('en', NEW.title || ' · ' || coalesce(split_part(NEW.address,',',1),'Nearby')),
      'url', 'https://yoodle.ca',
      'ttl', 86400
    )
  );
  return NEW;
end;
$function$;

-- notify_applied: no "new applicant" push
CREATE OR REPLACE FUNCTION public.notify_applied()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_task record;
  v_applicant_name text;
  v_poster_token text;
begin
  if NEW.status != 'pending' then return NEW; end if;
  if public._is_shadow_banned(NEW.applicant_id) then return NEW; end if;  -- shadow ban (21 Dec 2026)
  select title, poster_id into v_task from tasks where id = NEW.task_id;
  select name into v_applicant_name from profiles where id = NEW.applicant_id;
  select onesignal_id into v_poster_token from profiles where id = v_task.poster_id;
  -- targets the user (external_id)
  perform net.http_post(
    url := 'https://api.onesignal.com/notifications?c=push',
    headers := public._onesignal_headers(),
    body := jsonb_build_object(
      'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
      'include_aliases', jsonb_build_object('external_id', jsonb_build_array(v_task.poster_id::text)), 'target_channel', 'push',
      'headings', jsonb_build_object('en', '🙋 New applicant!'),
      'contents', jsonb_build_object('en', coalesce(v_applicant_name,'Someone') || ' is interested in "' || v_task.title || '"'),
      'url', 'https://yoodle.ca',
      'ttl', 86400
    )
  );
  return NEW;
end;
$function$;

-- notify_assigned: no "you got the job" push from a shadow-banned poster
CREATE OR REPLACE FUNCTION public.notify_assigned()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_doer_token text;
begin
  if NEW.status != 'claimed' or OLD.status = 'claimed' or OLD.status = 'offered' or NEW.doer_id is null then
    return NEW;
  end if;
  if public._is_shadow_banned(NEW.poster_id) then return NEW; end if;  -- shadow ban (21 Dec 2026)
  select onesignal_id into v_doer_token from profiles where id = NEW.doer_id;
  perform net.http_post(
    url := 'https://api.onesignal.com/notifications?c=push',
    headers := public._onesignal_headers(),
    body := jsonb_build_object(
      'app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
      'include_aliases', jsonb_build_object('external_id', jsonb_build_array(NEW.doer_id::text)), 'target_channel', 'push',
      'headings', jsonb_build_object('en', '🎉 You got the job!'),
      'contents', jsonb_build_object('en', 'You''ve been assigned to "' || NEW.title || '". Open Yoodle to coordinate.'),
      'url', 'https://yoodle.ca',
      'ttl', 86400
    )
  );
  return NEW;
end;
$function$;

-- friend_invite: no invite email (the member is still told it was sent)
CREATE OR REPLACE FUNCTION public.friend_invite(p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me     uuid := auth.uid();
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_name   text;
  v_id     uuid;
  v_key    text;
  v_send   bigint;
begin
  if v_me is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.suspended_users where user_id = v_me) then
    raise exception 'Your account is suspended.' using hint = 'yoodle_suspended';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or char_length(v_email) > 254 then
    return jsonb_build_object('result', 'invalid');
  end if;
  if exists (select 1 from auth.users where id = v_me and lower(email) = v_email) then
    return jsonb_build_object('result', 'self');
  end if;
  if exists (select 1 from public.friend_invites where inviter_id = v_me and email = v_email) then
    return jsonb_build_object('result', 'already_invited');   -- same answer for members and non-members
  end if;
  if (select count(*) from public.friend_invite_sends
       where inviter_id = v_me and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('result', 'too_many');
  end if;

  insert into public.friend_invites (inviter_id, email) values (v_me, v_email)
  on conflict (inviter_id, email) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('result', 'already_invited'); end if;
  insert into public.friend_invite_sends (inviter_id, email) values (v_me, v_email) returning id into v_send;

  -- Already a member (including ones we don't reveal: blocked, suspended, test accounts): no email, same answer.
  if exists (select 1 from auth.users where lower(email) = v_email) then
    return jsonb_build_object('result', 'sent');
  end if;

  select coalesce(nullif(trim(name), ''), 'A friend') into v_name from public.profiles where id = v_me;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';

  -- One invite email per address per 30 days (cancelled invites count), never with a name that fails the word filter.
  if v_key is not null
     and not public._is_shadow_banned(v_me)  -- shadow ban (21 Dec 2026)
     and not public.contains_banned_words(v_name)
     and not exists (select 1 from public.friend_invite_sends
                      where email = v_email and emailed and created_at > now() - interval '30 days') then
    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key,
                                    'Idempotency-Key', 'friend-invite/' || v_id::text),
      body := jsonb_build_object(
        'from', 'Yoodle <notifications@yoodle.ca>',
        'to', v_email,
        'reply_to', 'support@yoodle.ca',
        'headers', jsonb_build_object('List-Unsubscribe', '<mailto:unsubscribe@yoodle.ca?subject=unsubscribe>'),
        'subject', left(v_name, 60) || ' invited you to Yoodle',
        'html', '<p>Hi there,</p>' ||
                '<p><strong>' || public._esc(v_name) || '</strong> wants to add you as a contact on Yoodle, the neighbourhood app ' ||
                'for finding local help and earning money helping neighbours.</p>' ||
                '<p>Join with this email address (<strong>' || public._esc(v_email) || '</strong>) and you''ll find ' ||
                public._esc(v_name) || '''s request waiting in <strong>Messages → Contacts</strong>. Accept it to start chatting.</p>' ||
                '<p><a href="https://yoodle.ca/?s=invite" style="display:inline-block;padding:10px 18px;background:#178A52;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">Join ' ||
                public._esc(left(v_name, 40)) || ' on Yoodle</a></p>' ||
                '<hr><p style="font-size:12px;color:#666">You got this email because ' || public._esc(v_name) ||
                ', a Yoodle member, entered your address. It''s a one-time invite: we won''t email you again unless another friend invites you. ' ||
                'Not interested? Just ignore it, or reply "unsubscribe".</p>',
        'text', 'Hi there,' || E'\n\n' || v_name || ' wants to add you as a contact on Yoodle, the neighbourhood app for finding local help and earning money helping neighbours.' ||
                E'\n\nJoin with this email address (' || v_email || ') and you''ll find ' || v_name || '''s request waiting in Messages → Contacts. Accept it to start chatting.' ||
                E'\n\nJoin: https://yoodle.ca/?s=invite' ||
                E'\n\n--\nYou got this email because ' || v_name || ', a Yoodle member, entered your address. It''s a one-time invite: we won''t email you again unless another friend invites you. Not interested? Just ignore it, or reply "unsubscribe".'
      )
    );
    update public.friend_invites set emailed_at = now() where id = v_id;
    update public.friend_invite_sends set emailed = true where id = v_send;
  end if;
  return jsonb_build_object('result', 'sent');
end $function$;


-- 5. Admin RPCs (admin.html)
create or replace function public.admin_shadowban_user(p_user_id uuid, p_ban boolean, p_reason text default null)
returns void language plpgsql security definer set search_path to 'public', 'auth' as $$
declare v_since timestamptz;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  -- same protected accounts as suspend_user_core
  if p_user_id in ('c89896db-b2ab-4c4c-88fa-650823e63303','efa6b2c4-74cd-4ff7-9ce1-488156ba69b2')
     or exists (select 1 from auth.users u join public.admin_users a on a.email = u.email where u.id = p_user_id) then
    raise exception 'cannot shadow-ban an admin account';
  end if;
  if p_ban then
    insert into public.shadow_banned_users (user_id, reason) values (p_user_id, p_reason)
      on conflict (user_id) do update set reason = coalesce(excluded.reason, shadow_banned_users.reason);
  else
    select banned_at into v_since from public.shadow_banned_users where user_id = p_user_id;
    if v_since is not null then
      -- Drop the messages they sent while banned, so they never arrive late
      -- (not the ones to the Yoodle team, Yoodi or admins: those were delivered)
      delete from public.messages m
       where m.sender_id = p_user_id and m.created_at >= v_since
         and m.receiver_id is distinct from public.support_team_id()
         and m.receiver_id is distinct from public.yoodi_account_id()
         and not public.is_admin_profile(m.receiver_id);
    end if;
    delete from public.shadow_banned_users where user_id = p_user_id;
  end if;
end $$;
revoke all on function public.admin_shadowban_user(uuid, boolean, text) from public, anon;
grant execute on function public.admin_shadowban_user(uuid, boolean, text) to authenticated;

create or replace function public.admin_list_shadowbanned()
returns table(user_id uuid, name text, email text, reason text, banned_at timestamptz, held_messages bigint)
language plpgsql stable security definer set search_path to 'public', 'auth' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
    select s.user_id, p.name::text, u.email::text, s.reason, s.banned_at,
           (select count(*) from public.messages m where m.sender_id = s.user_id and m.created_at >= s.banned_at
              and m.receiver_id is distinct from public.support_team_id()
              and m.receiver_id is distinct from public.yoodi_account_id())
      from public.shadow_banned_users s
      left join public.profiles p on p.id = s.user_id
      left join auth.users u on u.id = s.user_id
     order by s.banned_at desc;
end $$;
revoke all on function public.admin_list_shadowbanned() from public, anon;
grant execute on function public.admin_list_shadowbanned() to authenticated;

-- Follow-up, 23 Dec 2026 (site check on PR #66): the live send_unread_message_emails had no search_path (copied from
-- the live definition above). Run once on the live database; the CREATE above already includes it for fresh installs:
--   alter function public.send_unread_message_emails() set search_path = public;
-- Check: select proconfig from pg_proc where proname = 'send_unread_message_emails';  → {search_path=public}
