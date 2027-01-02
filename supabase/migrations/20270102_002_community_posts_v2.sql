-- Community feed, version 2 (2 Jan 2027, Rhea). Goes with js/community-feed.js. Needs 20270102_001_community_feed.
--   The feed holds only what members choose to post: nothing is added by itself any more.
--   * A post always has words, and can have a photo. It has a kind: update, fun, news, finished job, skill, or a card of
--     my own active job or helper profile. The card is read live, so it says so when the job is closed.
--   * 👍 on a post (community_likes): one for each member.
--   * My own posts, from every town I posted in (community_posts_list with p_mine).
-- Town, comments, delete, report and photos: the functions of 001. Those of version 1 (community_feed, community_post) stay
-- and are not used by version 2. Same switch: feature_flags 'community_feed'. Rollback: at the end.

begin;

alter table public.community_posts add column kind text not null default 'update'
  check (kind in ('update', 'fun', 'news', 'done', 'skill', 'job', 'helper'));
alter table public.community_posts add column task_id uuid references public.tasks(id) on delete set null;  -- kind 'job'
create index community_posts_task on public.community_posts (task_id) where task_id is not null;

create table public.community_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);
create index community_likes_profile on public.community_likes (profile_id);
alter table public.community_likes enable row level security;
revoke all on public.community_likes from anon, authenticated;

-- A job anyone may see: open, public, not expired
create function public._community_job_public(t public.tasks) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select t.status = 'open' and coalesce(t.type, 'job') = 'job' and t.private_for is null and not coalesce(t.from_offer, false)
     and coalesce(t.show_on_map, true) and (t.expires_at is null or t.expires_at > now());
$$;

-- Newest first. p_before: the 'at' of the last post already shown. p_mine: only my own, whatever the town.
create function public.community_posts_list(p_before timestamptz default null, p_mine boolean default false, p_limit integer default 10) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_t record; v_n int := least(greatest(coalesce(p_limit, 10), 1), 30); v_items jsonb; v_admin boolean; v_mine boolean := coalesce(p_mine, false);
begin
  if not public.community_enabled() then return jsonb_build_object('enabled', false); end if;
  select * into v_t from public._community_town(v_me);
  if v_t.town is null and not v_mine then return jsonb_build_object('enabled', true, 'town', null); end if;
  v_admin := coalesce(public.is_admin_profile(v_me), false);
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.created_at, 'kind', p.kind, 'by', p.author_id, 'name', a.name, 'color', a.avatar_color,
      'town', initcap(replace(split_part(p.town, '/', 3), '-', ' ')), 'body', p.body, 'photo', p.photo_path, 'w', p.width, 'h', p.height,
      'mine', p.author_id = v_me, 'can_delete', p.author_id = v_me or v_admin,
      'likes', (select count(*) from public.community_likes l where l.post_id = p.id and public._community_sees(l.profile_id)),
      'liked', exists (select 1 from public.community_likes l where l.post_id = p.id and l.profile_id = v_me),
      'comments', (select count(*) from public.community_comments c where c.post_id = p.id and c.deleted_at is null and public._community_sees(c.author_id)
                     and not exists (select 1 from public.community_reports r where r.comment_id = c.id and r.reporter_id = v_me)),
      'card', case
        when p.kind = 'job' then coalesce((select jsonb_build_object('open', true, 'id', t.id, 'title', t.title, 'price', t.price)
                                             from public.tasks t where t.id = p.task_id and public._community_job_public(t)), '{"open": false}'::jsonb)
        when p.kind = 'helper' then case when a.visible_on_map then jsonb_build_object('open', true, 'skills', to_jsonb(a.helper_categories), 'rating', a.rating, 'done', a.task_count)
                                         else '{"open": false}'::jsonb end
      end) order by p.created_at desc, p.id), '[]'::jsonb) into v_items
    from (select x.* from public.community_posts x
           where x.deleted_at is null and (p_before is null or x.created_at < p_before)
             and case when v_mine then x.author_id = v_me
                      else x.town = v_t.town and public._community_sees(x.author_id)
                           and not exists (select 1 from public.community_reports r where r.post_id = x.id and r.comment_id is null and r.reporter_id = v_me) end
           order by x.created_at desc, x.id limit v_n + 1) p
    join public.profiles a on a.id = p.author_id;
  return jsonb_build_object('enabled', true, 'town', v_t.town_name, 'from_address', v_t.from_address,
    'more', jsonb_array_length(v_items) > v_n,
    'items', case when jsonb_array_length(v_items) > v_n then v_items - v_n else v_items end);
end $$;

-- p_id comes from the phone: a retry after a lost answer doesn't post twice
create function public.community_publish(p_id uuid, p_kind text, p_body text, p_task uuid default null,
  p_photo boolean default false, p_width integer default null, p_height integer default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid := auth.uid(); v_t record; v_body text := btrim(coalesce(p_body, ''), E' \n\r\t'); v_path text;
begin
  if not public.community_enabled() then raise exception 'The community feed isn''t available yet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('community:' || v_me::text, 0)); -- one at a time, so the limit holds
  if exists (select 1 from public.community_posts where id = p_id and author_id = v_me) then return p_id; end if;
  select * into v_t from public._community_town(v_me);
  if v_t.town is null then raise exception 'Choose your town first.'; end if;
  if p_kind is null or p_kind not in ('update', 'fun', 'news', 'done', 'skill', 'job', 'helper') then raise exception 'Choose what kind of post this is.'; end if;
  if v_body = '' then raise exception 'Write something first.'; end if;
  if char_length(v_body) > 1000 then raise exception 'Please keep it under 1000 characters.'; end if;
  perform public._community_check_text(v_body);
  if p_kind = 'job' and not exists (select 1 from public.tasks t where t.id = p_task and t.poster_id = v_me and public._community_job_public(t)) then
    raise exception 'Choose one of your open jobs.';
  end if;
  if p_kind = 'helper' and not exists (select 1 from public.profiles where id = v_me and visible_on_map) then
    raise exception 'Turn on your helper profile first.';
  end if;
  if p_photo then
    v_path := v_me::text || '/' || p_id::text || '.jpg';
    if not exists (select 1 from storage.objects where bucket_id = 'community-photos' and name = v_path) then
      raise exception 'The photo didn''t arrive. Please try again.';
    end if;
  end if;
  if (select count(*) from public.community_posts where author_id = v_me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve posted a lot today. Please try again tomorrow.';
  end if;
  insert into public.community_posts (id, author_id, town, body, kind, task_id, photo_path, width, height)
  values (p_id, v_me, v_t.town, v_body, p_kind, case when p_kind = 'job' then p_task end, v_path, case when p_photo then p_width end, case when p_photo then p_height end);
  return p_id;
end $$;

-- 👍 on or off. Returns how many there are now.
create function public.community_like(p_post uuid, p_on boolean) returns integer
language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(public._community_post_open(p_post), false) then raise exception 'This post is no longer available.'; end if;
  if p_on then insert into public.community_likes (post_id, profile_id) values (p_post, auth.uid()) on conflict do nothing;
  else delete from public.community_likes where post_id = p_post and profile_id = auth.uid(); end if;
  return (select count(*) from public.community_likes l where l.post_id = p_post and public._community_sees(l.profile_id));
end $$;

revoke all on function public._community_job_public(public.tasks), public.community_posts_list(timestamptz, boolean, integer),
  public.community_publish(uuid, text, text, uuid, boolean, integer, integer), public.community_like(uuid, boolean) from public, anon, authenticated;
grant execute on function public.community_posts_list(timestamptz, boolean, integer),
  public.community_publish(uuid, text, text, uuid, boolean, integer, integer), public.community_like(uuid, boolean) to authenticated;

commit;

-- Rollback (before that of 001):
-- begin;
-- drop function public.community_posts_list, public.community_publish, public.community_like, public._community_job_public;
-- drop table public.community_likes;
-- alter table public.community_posts drop column task_id, drop column kind;
-- commit;
