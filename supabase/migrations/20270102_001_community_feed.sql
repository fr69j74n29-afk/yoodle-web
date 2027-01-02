-- Community feed (2 Jan 2027, Rhea). Goes with js/community-feed.js.
--   A member sees the feed of their own town only: posts (photo and/or words) with comments, open jobs, and helpers'
--   skills. Jobs and helpers are read from tasks and profiles: nothing is copied.
--   * Town: from the helper address (helper_place_parts). Without one the member chooses it once (community_towns).
--   * Switch: feature_flags 'community_feed', off. While it's off only admins and test accounts have the feed.
--   * Everything goes through the functions below: the tables can't be read or written directly.
--   * Hidden from me: suspended and shadow-banned members, either side of a block, test accounts, what I reported.
--   * Photos: private bucket community-photos, opened with the member's own sign-in. No public links.
--   * A post's town is the one its author had when posting. Deleted posts keep their row (deleted_at) so that a report
--     can still be checked; their photo goes too, unless a report about it is open.
-- New objects only, nothing that exists is changed. Rollback: at the end.

begin;

create table public.community_towns (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  town text not null,        -- 'ca/ontario/toronto'
  town_name text not null,   -- 'Toronto'
  updated_at timestamptz not null default now()
);
create table public.community_posts (
  id uuid primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  town text not null,
  body text not null default '' check (char_length(body) <= 1000),
  photo_path text unique,
  width integer check (width between 1 and 5000),
  height integer check (height between 1 and 5000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (body <> '' or photo_path is not null)
);
create table public.community_comments (
  id uuid primary key,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  comment_id uuid references public.community_comments(id) on delete cascade,  -- null: the post itself
  report_id uuid references public.reports(id) on delete set null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (reporter_id, post_id, comment_id)
);
create index community_posts_town on public.community_posts (town, created_at desc) where deleted_at is null;
create index community_posts_author on public.community_posts (author_id, created_at desc);
create index community_comments_post on public.community_comments (post_id, created_at) where deleted_at is null;
create index community_comments_author on public.community_comments (author_id, created_at desc);
create index community_reports_post on public.community_reports (post_id);
create index community_reports_comment on public.community_reports (comment_id);
create index community_reports_report on public.community_reports (report_id);

alter table public.community_towns enable row level security;
alter table public.community_posts enable row level security;
alter table public.community_comments enable row level security;
alter table public.community_reports enable row level security;
revoke all on public.community_towns, public.community_posts, public.community_comments, public.community_reports from anon, authenticated;

insert into public.feature_flags (key, enabled) values ('community_feed', false) on conflict (key) do nothing;

-- ---------- who and where ----------
create function public.community_enabled() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() is not null
     and not exists (select 1 from public.suspended_users where user_id = auth.uid())
     and (coalesce((select enabled from public.feature_flags where key = 'community_feed'), false)
          or public.is_tester(auth.uid()) or coalesce(public.is_admin_profile(auth.uid()), false));
$$;

create function public._community_town(p uuid, out town text, out town_name text, out from_address boolean)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  select h.country || '/' || h.prov_slug || '/' || h.city_slug, h.city_name, true into town, town_name, from_address
    from public.profiles pr cross join lateral public.helper_place_parts(pr.helper_address) h
   where pr.id = p and h.city_slug is not null;
  if town is null then
    select t.town, t.town_name, false into town, town_name, from_address from public.community_towns t where t.profile_id = p;
  end if;
end $$;

-- May I see what this member posted? (town and reports are checked separately)
create function public._community_sees(p_author uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select p_author = auth.uid()
      or (not public._shadow_hidden(p_author)
          and not exists (select 1 from public.suspended_users where user_id = p_author)
          and not public.is_blocked_pair(auth.uid(), p_author)
          and (not public.is_tester(p_author) or public.is_tester(auth.uid()) or coalesce(public.is_admin_profile(auth.uid()), false)));
$$;

-- A post I can open: in my town, not deleted, not reported by me
create function public._community_post_open(p_post uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select public.community_enabled() and exists (
    select 1 from public.community_posts p
     where p.id = p_post and p.deleted_at is null
       and (p.author_id = auth.uid() or p.town = (select t.town from public._community_town(auth.uid()) t))
       and public._community_sees(p.author_id)
       and not exists (select 1 from public.community_reports r where r.post_id = p.id and r.comment_id is null and r.reporter_id = auth.uid()));
$$;

create function public._community_check_text(p_text text) returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if public.contains_banned_words(p_text) then
    raise exception 'That contains words that aren''t allowed on Yoodle.' using hint = 'yoodle_banned_words';
  end if;
  if public.has_outside_link(p_text) and not coalesce(public.is_admin_profile(auth.uid()), false) then
    raise exception 'You can only include links to yoodle.ca.' using hint = 'yoodle_outside_link';
  end if;
end $$;

create function public.community_set_town(p_place text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare h record;
begin
  if not public.community_enabled() then raise exception 'The community feed isn''t available yet.' using errcode = '42501'; end if;
  if char_length(coalesce(p_place, '')) > 300 then raise exception 'Choose a town or city.'; end if;
  select * into h from public.helper_place_parts(p_place);
  if h.city_slug is null then raise exception 'Choose a town or city.'; end if;
  insert into public.community_towns (profile_id, town, town_name)
  values (auth.uid(), h.country || '/' || h.prov_slug || '/' || h.city_slug, left(h.city_name, 80))
  on conflict (profile_id) do update set town = excluded.town, town_name = excluded.town_name, updated_at = now();
end $$;

-- ---------- the feed ----------
-- Newest first. p_before: the 'at' of the last item already shown.
create function public.community_feed(p_before timestamptz default null, p_limit integer default 15) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_t record; v_n int := least(greatest(coalesce(p_limit, 15), 1), 30); v_items jsonb; v_admin boolean;
begin
  if not public.community_enabled() then return jsonb_build_object('enabled', false); end if;
  select * into v_t from public._community_town(v_me);
  if v_t.town is null then return jsonb_build_object('enabled', true, 'town', null); end if;
  v_admin := coalesce(public.is_admin_profile(v_me), false);
  select coalesce(jsonb_agg(q.item || jsonb_build_object('at', q.at) order by q.at desc, q.id), '[]'::jsonb) into v_items from (
    select u.* from (
      (select p.created_at as at, p.id,
              jsonb_build_object('kind', 'post', 'id', p.id, 'by', p.author_id, 'name', a.name, 'color', a.avatar_color, 'body', p.body,
                'photo', p.photo_path, 'w', p.width, 'h', p.height, 'mine', p.author_id = v_me, 'can_delete', p.author_id = v_me or v_admin,
                'comments', (select count(*) from public.community_comments c where c.post_id = p.id and c.deleted_at is null and public._community_sees(c.author_id)
                               and not exists (select 1 from public.community_reports r where r.comment_id = c.id and r.reporter_id = v_me))) as item
         from public.community_posts p join public.profiles a on a.id = p.author_id
        where p.town = v_t.town and p.deleted_at is null and (p_before is null or p.created_at < p_before)
          and public._community_sees(p.author_id)
          and not exists (select 1 from public.community_reports r where r.post_id = p.id and r.comment_id is null and r.reporter_id = v_me)
        order by p.created_at desc limit v_n + 1)
      union all
      (select t.created_at, t.id,
              jsonb_build_object('kind', 'job', 'id', t.id, 'by', t.poster_id, 'name', a.name, 'color', a.avatar_color, 'title', t.title,
                'price', t.price, 'category', t.category, 'mine', t.poster_id = v_me)
         from public.tasks t join public.profiles a on a.id = t.poster_id
              cross join lateral public.helper_place_parts(t.address) h
        where t.status = 'open' and coalesce(t.type, 'job') = 'job' and t.private_for is null and not coalesce(t.from_offer, false)
          and coalesce(t.show_on_map, true) and (t.expires_at is null or t.expires_at > now())
          and (p_before is null or t.created_at < p_before)
          and h.country || '/' || h.prov_slug || '/' || h.city_slug = v_t.town
          and public._community_sees(t.poster_id)
        order by t.created_at desc limit v_n + 1)
      union all
      (select a.helper_updated_at, a.id,
              jsonb_build_object('kind', 'helper', 'id', a.id, 'by', a.id, 'name', a.name, 'color', a.avatar_color,
                'skills', to_jsonb(a.helper_categories), 'bio', left(a.helper_bio, 200), 'rating', a.rating, 'done', a.task_count)
         from public.profiles a
        where a.visible_on_map and a.id <> v_me and not coalesce(a.is_demo, false) and a.helper_updated_at is not null
          and a.place_country || '/' || a.place_province || '/' || a.place_city = v_t.town
          and cardinality(coalesce(a.helper_categories, '{}')) > 0
          and (p_before is null or a.helper_updated_at < p_before)
          and public._community_sees(a.id)
        order by a.helper_updated_at desc limit v_n + 1)
    ) u order by u.at desc, u.id limit v_n + 1) q;
  return jsonb_build_object('enabled', true, 'town', v_t.town_name, 'from_address', v_t.from_address,
    'more', jsonb_array_length(v_items) > v_n,
    'items', case when jsonb_array_length(v_items) > v_n then v_items - v_n else v_items end);
end $$;

-- p_id comes from the phone: a retry after a lost answer doesn't post twice
create function public.community_post(p_id uuid, p_body text, p_photo boolean default false, p_width integer default null, p_height integer default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_t record; v_body text := btrim(coalesce(p_body, '')); v_path text;
begin
  if not public.community_enabled() then raise exception 'The community feed isn''t available yet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('community:' || v_me::text, 0)); -- one at a time, so the limit holds
  if exists (select 1 from public.community_posts where id = p_id and author_id = v_me) then return p_id; end if;
  select * into v_t from public._community_town(v_me);
  if v_t.town is null then raise exception 'Choose your town first.'; end if;
  if char_length(v_body) > 1000 then raise exception 'Please keep it under 1000 characters.'; end if;
  perform public._community_check_text(v_body);
  if p_photo then
    v_path := v_me::text || '/' || p_id::text || '.jpg';
    if not exists (select 1 from storage.objects where bucket_id = 'community-photos' and name = v_path) then
      raise exception 'The photo didn''t arrive. Please try again.';
    end if;
  elsif v_body = '' then raise exception 'Add a photo or write something.';
  end if;
  if (select count(*) from public.community_posts where author_id = v_me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve posted a lot today. Please try again tomorrow.';
  end if;
  insert into public.community_posts (id, author_id, town, body, photo_path, width, height)
  values (p_id, v_me, v_t.town, v_body, v_path, case when p_photo then p_width end, case when p_photo then p_height end);
  return p_id;
end $$;

create function public.community_comments_of(p_post uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_admin boolean := coalesce(public.is_admin_profile(auth.uid()), false);
begin
  if not coalesce(public._community_post_open(p_post), false) then raise exception 'This post is no longer available.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'by', x.author_id, 'name', x.name, 'color', x.avatar_color, 'body', x.body,
                   'at', x.created_at, 'mine', x.author_id = v_me, 'can_delete', x.author_id = v_me or v_admin) order by x.created_at, x.id), '[]'::jsonb)
    from (select c.*, a.name, a.avatar_color from public.community_comments c join public.profiles a on a.id = c.author_id
           where c.post_id = p_post and c.deleted_at is null and public._community_sees(c.author_id)
             and not exists (select 1 from public.community_reports r where r.comment_id = c.id and r.reporter_id = v_me)
           order by c.created_at desc limit 200) x);
end $$;

create function public.community_comment(p_id uuid, p_post uuid, p_body text) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_body text := btrim(coalesce(p_body, ''));
begin
  if not coalesce(public._community_post_open(p_post), false) then raise exception 'This post is no longer available.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('community:' || v_me::text, 0));
  if exists (select 1 from public.community_comments where id = p_id and author_id = v_me) then return p_id; end if;
  if v_body = '' then raise exception 'Write a comment first.'; end if;
  if char_length(v_body) > 500 then raise exception 'Please keep it under 500 characters.'; end if;
  perform public._community_check_text(v_body);
  if (select count(*) from public.community_comments where author_id = v_me and created_at > now() - interval '1 day') >= 100 then
    raise exception 'You''ve commented a lot today. Please try again tomorrow.';
  end if;
  insert into public.community_comments (id, post_id, author_id, body) values (p_id, p_post, v_me, v_body);
  return p_id;
end $$;

-- My own, or any as an admin. Returns the photo to delete from the bucket, if there is one and no open report needs it.
create function public.community_delete(p_kind text, p_id uuid) returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_admin boolean := coalesce(public.is_admin_profile(auth.uid()), false); v_path text;
begin
  if v_me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_kind = 'post' then
    update public.community_posts set deleted_at = coalesce(deleted_at, now()) where id = p_id and (author_id = v_me or v_admin) returning photo_path into v_path;
  elsif p_kind = 'comment' then
    update public.community_comments set deleted_at = coalesce(deleted_at, now()) where id = p_id and (author_id = v_me or v_admin);
  end if;
  if p_kind is null or p_kind not in ('post', 'comment') or not found then raise exception 'You can''t delete this.' using errcode = '42501'; end if;
  return case when public._community_photo_free(v_path) then v_path end;
end $$;

-- Goes to the normal reports list and email, and hides it for the person who reported it
create function public.community_report(p_kind text, p_id uuid, p_reason text, p_details text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_post uuid; v_comment uuid; v_by uuid; v_text text; v_photo boolean := false; v_row uuid; v_report uuid;
begin
  if p_kind = 'post' then
    select id, author_id, body, photo_path is not null into v_post, v_by, v_text, v_photo from public.community_posts where id = p_id and deleted_at is null;
  elsif p_kind = 'comment' then
    select post_id, id, author_id, body into v_post, v_comment, v_by, v_text from public.community_comments where id = p_id and deleted_at is null;
  end if;
  if v_post is null or not coalesce(public._community_post_open(v_post), false) then raise exception 'This is no longer available.'; end if;
  if v_by = v_me then raise exception 'That''s your own.'; end if;
  if coalesce(btrim(p_reason), '') = '' or char_length(p_reason) > 100 then raise exception 'Choose a reason.'; end if;
  insert into public.community_reports (reporter_id, post_id, comment_id) values (v_me, v_post, v_comment)
  on conflict do nothing returning id into v_row;
  if v_row is null then return; end if; -- sent twice: one report
  insert into public.reports (reporter_id, reported_id, reason, details)
  values (v_me, v_by, btrim(p_reason), left(concat_ws(' | ', 'Community ' || p_kind || ' ' || p_id || case when v_photo then ' (with a photo)' else '' end,
          nullif(btrim(coalesce(p_details, '')), ''), 'It says: ' || nullif(left(v_text, 300), '')), 1000))
  returning id into v_report;
  update public.community_reports set report_id = v_report where id = v_row;
end $$;

-- ---------- photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-photos', 'community-photos', false, 1048576, array['image/jpeg']) on conflict (id) do nothing;

-- No open report about the post it belongs to
create function public._community_photo_free(p_path text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select p_path is not null and not exists (
    select 1 from public.community_posts p join public.community_reports c on c.post_id = p.id and c.comment_id is null join public.reports r on r.id = c.report_id
     where p.photo_path = p_path and r.status = 'open');
$$;
create function public._community_photo_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path to 'public' as $$
declare v_me text := auth.uid()::text; u constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if v_me is null or p_name is null or p_name !~ ('^' || u || '/' || u || '\.jpg$') or split_part(p_name, '/', 1) <> v_me then return false; end if;
  if not public.community_enabled() then return false; end if;
  return (select count(*) from storage.objects o
           where o.bucket_id = 'community-photos' and starts_with(o.name, v_me || '/') and o.created_at > now() - interval '1 day') < 30;
end $$;
create function public._community_photo_allowed(p_path text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select split_part(p_path, '/', 1) = auth.uid()::text
      or coalesce(public.is_admin_profile(auth.uid()), false)
      or exists (select 1 from public.community_posts p where p.photo_path = p_path and public._community_post_open(p.id));
$$;
create function public._community_photo_delete_ok(p_path text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select (split_part(p_path, '/', 1) = auth.uid()::text or coalesce(public.is_admin_profile(auth.uid()), false))
     and not exists (select 1 from public.community_posts p where p.photo_path = p_path and p.deleted_at is null)
     and public._community_photo_free(p_path);
$$;
create policy community_photos_open on storage.objects for select to authenticated
  using (case when bucket_id = 'community-photos' then public._community_photo_allowed(name) else false end);
create policy community_photos_upload on storage.objects for insert to authenticated
  with check (case when bucket_id = 'community-photos' then public._community_photo_upload_ok(name) else false end);
create policy community_photos_delete on storage.objects for delete to authenticated
  using (case when bucket_id = 'community-photos' then public._community_photo_delete_ok(name) else false end);

-- ---------- who may call what ----------
revoke all on function public.community_enabled(), public._community_town(uuid), public._community_sees(uuid), public._community_post_open(uuid),
  public._community_check_text(text), public.community_set_town(text), public.community_feed(timestamptz, integer),
  public.community_post(uuid, text, boolean, integer, integer), public.community_comments_of(uuid), public.community_comment(uuid, uuid, text),
  public.community_delete(text, uuid), public.community_report(text, uuid, text, text), public._community_photo_free(text),
  public._community_photo_upload_ok(text), public._community_photo_allowed(text), public._community_photo_delete_ok(text) from public, anon, authenticated;
grant execute on function public.community_enabled(), public.community_set_town(text), public.community_feed(timestamptz, integer),
  public.community_post(uuid, text, boolean, integer, integer), public.community_comments_of(uuid), public.community_comment(uuid, uuid, text),
  public.community_delete(text, uuid), public.community_report(text, uuid, text, text),
  public._community_photo_upload_ok(text), public._community_photo_allowed(text), public._community_photo_delete_ok(text) to authenticated;

commit;

-- Rollback (empty the bucket community-photos in the dashboard first):
-- begin;
-- drop policy community_photos_open on storage.objects; drop policy community_photos_upload on storage.objects; drop policy community_photos_delete on storage.objects;
-- drop function public.community_enabled, public._community_town, public._community_sees, public._community_post_open, public._community_check_text,
--   public.community_set_town, public.community_feed, public.community_post, public.community_comments_of, public.community_comment,
--   public.community_delete, public.community_report, public._community_photo_free, public._community_photo_upload_ok,
--   public._community_photo_allowed, public._community_photo_delete_ok;
-- drop table public.community_reports, public.community_comments, public.community_posts, public.community_towns;
-- delete from public.feature_flags where key = 'community_feed';
-- commit;
