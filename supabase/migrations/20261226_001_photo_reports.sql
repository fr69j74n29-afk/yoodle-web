-- Reported photos (26 Dec 2026, Rhea). Goes with js/chat-photos.js, js/report-block.js and admin.html.
--   1. A report can be about one photo (chat_photo_report). That photo is then hidden for the person who reported it.
--   2. A reported photo's file is kept until every report about it is closed, then deleted by the weekly cleanup.
--   3. Admins see the reported photo and can remove it: hidden for everyone at once. The file itself stays until the
--      report is closed, so what was reported can still be checked (or given to the police).
--   4. A push to the admins with admin_users.photo_alerts, besides the email to support that every report already sends.
--   5. Groups and teams: which people's photos I see right away (my contacts, and those I tapped "Show photos from").
--   6. A reported photo survives the sender or the reporter deleting their account, until the report is closed.
-- Safe with the website and apps that don't have the new screens yet: nothing they use changes.
-- The server-side check for 5 is 20261226_002, applied later (see there).
-- No photo checker: Roman's decision of 25 Dec 2026 stands. This is about what members report.
-- Rollback: at the end. Functions marked "live" are the live definitions of 26 Dec 2026 plus the lines marked "reported photos".

begin;

-- 1. Reports about one photo. The path is kept too: the chat_photos row goes when its message is deleted.
alter table public.reports add column if not exists photo_id uuid references public.chat_photos(id) on delete set null;
alter table public.reports add column if not exists photo_path text;
create unique index if not exists reports_one_per_photo on public.reports (reporter_id, photo_id) where photo_id is not null;
create index if not exists reports_photo_path on public.reports (photo_path) where photo_path is not null;

-- Only through chat_photo_report(): otherwise anyone could keep any file from being deleted
drop policy if exists "reports: photos through chat_photo_report" on public.reports;
create policy "reports: photos through chat_photo_report" on public.reports as restrictive for insert to anon, authenticated
  with check (photo_id is null and photo_path is null and reporter_id is not null and reported_id is not null);

-- 6. Deleting an account used to delete the reports by and about that person, so someone could send a photo, delete their
-- account and take the evidence with them. An open photo report now stays. Every other report goes with the account, as before,
-- and so does a photo report once it is closed.
alter table public.reports alter column reporter_id drop not null, alter column reported_id drop not null;
alter table public.reports drop constraint reports_reporter_id_fkey, drop constraint reports_reported_id_fkey;
alter table public.reports
  add constraint reports_reporter_id_fkey foreign key (reporter_id) references public.profiles(id) on delete set null,
  add constraint reports_reported_id_fkey foreign key (reported_id) references public.profiles(id) on delete set null;

create or replace function public._report_account_gone()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if (new.reporter_id is null or new.reported_id is null) and (new.photo_path is null or new.status <> 'open') then
    delete from public.reports where id = new.id;
  end if;
  return null;
end $$;
revoke all on function public._report_account_gone() from public, anon, authenticated;
drop trigger if exists zz_report_account_gone on public.reports;
create trigger zz_report_account_gone after update of reporter_id, reported_id, status on public.reports
  for each row execute function public._report_account_gone();

-- Who they were, for when the account is gone. Not in reports: people can read their own reports, and this has the other's email.
create table if not exists public.report_photo_people (
  report_id uuid primary key references public.reports(id) on delete cascade,
  reporter_id uuid, reporter_name text, reporter_email text,
  reported_id uuid, reported_name text, reported_email text
);
alter table public.report_photo_people enable row level security; -- no policies: only through admin_list_reports()
revoke all on table public.report_photo_people from anon, authenticated;

create or replace function public.chat_photo_report(p_photo uuid, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_p public.chat_photos; v_task uuid; v_chat uuid; v_report uuid;
begin
  if v_me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into v_p from public.chat_photos where id = p_photo;
  if found and v_p.message_id is not null then
    select task_id into v_task from public.messages where id = v_p.message_id and receiver_id = v_me;
    if not found then v_p := null; end if;
  elsif found then
    select chat_id into v_chat from public.chat_messages where id = v_p.chat_message_id and created_at >= public._chat_since(chat_id);
    if not found then v_p := null; end if;
  end if;
  if v_p.id is null then raise exception 'You''re not in this chat.' using errcode = '42501'; end if;
  if v_p.sender_id = v_me then raise exception 'That''s your own photo.'; end if;
  if coalesce(btrim(p_reason), '') = '' or char_length(p_reason) > 100 then raise exception 'Choose a reason.'; end if;
  if v_p.deleted_at is not null then raise exception 'This photo was already deleted.'; end if;
  insert into public.reports (reporter_id, reported_id, reason, details, task_id, conversation_id, chat_id, photo_id, photo_path)
  values (v_me, v_p.sender_id, btrim(p_reason), nullif(btrim(p_details), ''), v_task, v_p.conversation_id, v_chat, v_p.id, v_p.path)
  on conflict (reporter_id, photo_id) where photo_id is not null do nothing -- sent twice: one report
  returning id into v_report;
  if v_report is not null then
    insert into public.report_photo_people
    select v_report, v_me, (select name from public.profiles where id = v_me), (select email from auth.users where id = v_me),
           v_p.sender_id, (select name from public.profiles where id = v_p.sender_id), (select email from auth.users where id = v_p.sender_id);
  end if;
end $$;
revoke all on function public.chat_photo_report(uuid, text, text) from public, anon;
grant execute on function public.chat_photo_report(uuid, text, text) to authenticated;

-- live
create or replace function public._chat_photo_allowed(p_path text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.chat_photos_enabled()
     and not exists (select 1 from public.suspended_users where user_id = auth.uid())
     and exists (select 1 from public.chat_photos p
                  where p.path = p_path and p.deleted_at is null
                    and (p.sender_id = auth.uid()
                         or (not public.is_blocked_pair(auth.uid(), p.sender_id)
                             and not exists (select 1 from public.suspended_users where user_id = p.sender_id)
                             and not exists (select 1 from public.reports r where r.photo_id = p.id and r.reporter_id = auth.uid()) -- reported photos
                             and (p.conversation_id is null
                                  or exists (select 1 from public.chat_photo_views v where v.profile_id = auth.uid() and v.conversation_id = p.conversation_id)))));
$$;

-- 2. live. Kept while a report is open. A photo an admin removed doesn't wait for the 21 days.
create or replace function public.chat_photos_due(p_limit integer default 500)
returns setof text language sql stable security definer set search_path to 'public' as $$
  select o.name from storage.objects o
   where o.bucket_id = 'chat-photos'
     and not exists (select 1 from public.reports r where r.photo_path = o.name and r.status = 'open') -- reported photos
     and (o.created_at < now() - interval '21 days'
          or exists (select 1 from public.chat_photos p where p.path = o.name and p.deleted_at is not null) -- reported photos
          or (o.created_at < now() - interval '1 day' and not exists (select 1 from public.chat_photos p where p.path = o.name)))
   order by o.created_at limit least(greatest(coalesce(p_limit, 500), 1), 1000);
$$;

-- 3. live. Admins can also open a reported photo after it was removed from the chat, as long as the file is there.
create or replace function public._chat_photo_admin(p_path text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.is_admin(), false) and (
    exists (select 1 from public.reports r where r.photo_path = p_path) -- reported photos
    or exists (
    select 1 from public.chat_photos p
      left join public.messages m on m.id = p.message_id
      left join public.chat_messages c on c.id = p.chat_message_id
     where p.path = p_path and p.deleted_at is null
       and (exists (select 1 from public.tasks t where t.id = m.task_id
                and ((t.type = 'support_chat' and t.poster_id = public.support_team_id()) or (t.type = 'admin_note' and public.is_admin_profile(t.poster_id))))
         or exists (select 1 from public.reports r where r.chat_id = c.chat_id
              or (r.chat_id is null and r.conversation_id = p.conversation_id)
              or (r.chat_id is null and r.conversation_id is null and r.task_id = m.task_id
                  and m.sender_id in (r.reporter_id, r.reported_id) and m.receiver_id in (r.reporter_id, r.reported_id))))));
$$;

create or replace function public.admin_reported_photos(p_reports uuid[])
returns table (report_id uuid, path text, sent_at timestamptz, removed boolean, has_file boolean)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
    select r.id, r.photo_path, p.created_at, (p.id is null or p.deleted_at is not null),
           exists (select 1 from storage.objects o where o.bucket_id = 'chat-photos' and o.name = r.photo_path)
      from public.reports r left join public.chat_photos p on p.path = r.photo_path
     where r.id = any (p_reports) and r.photo_path is not null;
end $$;
revoke all on function public.admin_reported_photos(uuid[]) from public, anon;
grant execute on function public.admin_reported_photos(uuid[]) to authenticated;

-- live. 'photos': only reports about a photo, open ones first, so the 200 newest reports of every kind can't push them out.
create or replace function public.admin_list_reports(p_status text default 'open'::text)
returns table(id uuid, created_at timestamptz, reason text, details text, status text, admin_note text, resolved_at timestamptz, reporter_id uuid, reporter_name text, reporter_email text, reported_id uuid, reported_name text, reported_email text, reported_suspended boolean, reported_report_count bigint, task_id uuid, task_title text, task_status text, conversation_id uuid, recent_messages jsonb)
language plpgsql stable security definer set search_path to 'public', 'auth' as $$
#variable_conflict use_column
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT r.id, r.created_at, r.reason, r.details, r.status, r.admin_note, r.resolved_at,
         r.reporter_id, coalesce(rp.name, pp.reporter_name), coalesce(ru.email::text, pp.reporter_email), -- reported photos
         r.reported_id, coalesce(dp.name, pp.reported_name), coalesce(du.email::text, pp.reported_email), -- reported photos
         EXISTS (SELECT 1 FROM public.suspended_users s WHERE s.user_id = r.reported_id),
         (SELECT count(*) FROM public.reports r2 WHERE r2.reported_id = r.reported_id),
         r.task_id, coalesce(t.title, CASE WHEN r.chat_id IS NOT NULL THEN coalesce(ch.name, 'Contact chat') END), t.status, r.conversation_id,
         (SELECT coalesce(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
            SELECT y.created_at, y.body, sp.name AS sender_name, (y.sender_id = coalesce(r.reported_id, pp.reported_id)) AS from_reported -- reported photos
            FROM (SELECT m.created_at, m.body, m.sender_id FROM public.messages m
                   WHERE r.chat_id IS NULL
                     AND ((r.conversation_id IS NOT NULL AND m.conversation_id = r.conversation_id)
                       OR (r.conversation_id IS NULL AND r.task_id IS NOT NULL AND m.task_id = r.task_id
                           AND m.sender_id IN (r.reporter_id, r.reported_id) AND m.receiver_id IN (r.reporter_id, r.reported_id)))
                  UNION ALL
                  SELECT cm.created_at, cm.body, cm.sender_id FROM public.chat_messages cm WHERE cm.chat_id = r.chat_id) y
            LEFT JOIN public.profiles sp ON sp.id = y.sender_id
            ORDER BY y.created_at DESC LIMIT 10) x)
  FROM public.reports r
  LEFT JOIN public.profiles rp ON rp.id = r.reporter_id
  LEFT JOIN auth.users      ru ON ru.id = r.reporter_id
  LEFT JOIN public.profiles dp ON dp.id = r.reported_id
  LEFT JOIN auth.users      du ON du.id = r.reported_id
  LEFT JOIN public.tasks    t  ON t.id  = r.task_id
  LEFT JOIN public.chats    ch ON ch.id = r.chat_id
  LEFT JOIN public.report_photo_people pp ON pp.report_id = r.id -- reported photos
  WHERE p_status = 'all' OR r.status = p_status OR (p_status = 'photos' AND r.photo_path IS NOT NULL) -- reported photos
  ORDER BY (p_status = 'photos' AND r.status = 'open') DESC, r.created_at DESC -- reported photos
  LIMIT 200;
END $$;

create or replace function public.admin_remove_photo(p_report uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.chat_photos p set deleted_at = coalesce(p.deleted_at, now())
    from public.reports r where r.id = p_report and p.path = r.photo_path;
  if not found then raise exception 'This photo is already gone from the chat.'; end if;
end $$;
revoke all on function public.admin_remove_photo(uuid) from public, anon;
grant execute on function public.admin_remove_photo(uuid) to authenticated;

-- 4. Who gets the push. Set by hand, not here (this repository is public).
alter table public.admin_users add column if not exists photo_alerts boolean not null default false;

-- live. The push is in its own block: if it fails, the email still goes out.
create or replace function public.notify_new_report()
returns trigger language plpgsql security definer set search_path to 'public', 'auth' as $$
DECLARE v_reporter text; v_reported text; v_reported_email text; v_task text; v_count int; v_to jsonb;
BEGIN
  if NEW.photo_path is not null then -- reported photos
    begin
      select jsonb_agg(u.id::text) into v_to from public.admin_users a join auth.users u on lower(u.email) = lower(a.email) where a.photo_alerts;
      if v_to is not null then
        perform net.http_post(
          url := 'https://api.onesignal.com/notifications?c=push', headers := public._onesignal_headers(),
          body := jsonb_build_object('app_id', '258cf4ad-768d-4775-a8ce-4f79a5c2de04',
            'include_aliases', jsonb_build_object('external_id', v_to), 'target_channel', 'push',
            'headings', jsonb_build_object('en', 'A photo was reported'),
            'contents', jsonb_build_object('en', 'Please review it within 24 hours: admin, Reports, Photos.'),
            'url', 'https://yoodle.ca/admin.html', 'ttl', 86400));
      end if;
    exception when others then raise warning 'photo report push not queued: %', sqlerrm;
    end;
  end if;
  SELECT name INTO v_reporter FROM public.profiles WHERE id = NEW.reporter_id;
  SELECT p.name, u.email INTO v_reported, v_reported_email
    FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id WHERE p.id = NEW.reported_id;
  SELECT title INTO v_task FROM public.tasks WHERE id = NEW.task_id;
  SELECT count(*) INTO v_count FROM public.reports WHERE reported_id = NEW.reported_id;
  PERFORM net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'resend_api_key'),
      'Idempotency-Key', 'report/' || NEW.id::text),
    body    := jsonb_build_object(
      'from', 'Yoodle <notifications@yoodle.ca>',
      'to', 'support@yoodle.ca',
      'subject', case when NEW.photo_path is not null then '[Yoodle photo report] ' else '[Yoodle report] ' end || NEW.reason || ' - ' || coalesce(v_reported, 'a user'), -- reported photos
      'html',
        '<p><strong>New report on Yoodle</strong> - please review within 24 hours.</p><ul>' ||
        case when NEW.photo_path is not null then '<li><b>About:</b> a photo sent in a chat</li>' else '' end || -- reported photos
        '<li><b>Reason:</b> '   || public._esc(NEW.reason) || '</li>' ||
        '<li><b>Details:</b> '  || public._esc(coalesce(NEW.details, '-')) || '</li>' ||
        '<li><b>Reported:</b> ' || public._esc(coalesce(v_reported, '?')) || ' (' || public._esc(coalesce(v_reported_email, '?')) || ') - ' || v_count || ' report(s) total</li>' ||
        '<li><b>Reported by:</b> ' || public._esc(coalesce(v_reporter, '?')) || '</li>' ||
        '<li><b>Job:</b> '      || public._esc(coalesce(v_task, '-')) || '</li></ul>' ||
        '<p><a href="https://yoodle.ca/admin.html">Open the admin dashboard to act</a></p>'
    )
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- 5. Groups and teams: people whose photos I chose to see, although they aren't my contacts
create table if not exists public.chat_photo_people (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  chat_id    uuid not null references public.chats(id) on delete cascade,
  sender_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, chat_id, sender_id)
);
alter table public.chat_photo_people enable row level security; -- no policies: only through the functions below
revoke all on table public.chat_photo_people from anon, authenticated;

create or replace function public.chat_photo_from(p_chat uuid)
returns uuid[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(x.id), '{}') from (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as id
      from public.friendships f where f.status = 'accepted' and auth.uid() in (f.requester_id, f.addressee_id)
    union
    select s.sender_id from public.chat_photo_people s where s.profile_id = auth.uid() and s.chat_id = p_chat) x
   where public._chat_since(p_chat) is not null;
$$;
revoke all on function public.chat_photo_from(uuid) from public, anon;
grant execute on function public.chat_photo_from(uuid) to authenticated;

create or replace function public.chat_photo_show_from(p_chat uuid, p_sender uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if public._chat_since(p_chat) is null or not exists (select 1 from public.chat_messages where chat_id = p_chat and sender_id = p_sender) then
    raise exception 'You''re not in this chat.' using errcode = '42501';
  end if;
  insert into public.chat_photo_people (profile_id, chat_id, sender_id) values (auth.uid(), p_chat, p_sender) on conflict do nothing;
end $$;
revoke all on function public.chat_photo_show_from(uuid, uuid) from public, anon;
grant execute on function public.chat_photo_show_from(uuid, uuid) to authenticated;

commit;

-- After applying: update public.admin_users set photo_alerts = true where email in (…);   -- Rhea and Roman

-- Rollback (first 20261226_002, if it was applied): put back _chat_photo_allowed, chat_photos_due, _chat_photo_admin, admin_list_reports and
-- notify_new_report without the lines marked "reported photos", then:
--   drop function public.chat_photo_report(uuid, text, text), public.admin_reported_photos(uuid[]), public.admin_remove_photo(uuid),
--     public.chat_photo_from(uuid), public.chat_photo_show_from(uuid, uuid);
--   drop table public.chat_photo_people, public.report_photo_people;
--   drop trigger zz_report_account_gone on public.reports; drop function public._report_account_gone();
--   delete from public.reports where reporter_id is null or reported_id is null;
--   alter table public.reports alter column reporter_id set not null, alter column reported_id set not null,
--     drop constraint reports_reporter_id_fkey, drop constraint reports_reported_id_fkey,
--     add constraint reports_reporter_id_fkey foreign key (reporter_id) references public.profiles(id) on delete cascade,
--     add constraint reports_reported_id_fkey foreign key (reported_id) references public.profiles(id) on delete cascade;
--   drop policy "reports: photos through chat_photo_report" on public.reports;
--   alter table public.reports drop column photo_id, drop column photo_path;
--   alter table public.admin_users drop column photo_alerts;
