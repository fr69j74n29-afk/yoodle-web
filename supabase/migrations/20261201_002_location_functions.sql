-- Location privacy: shifted map locations, and the functions the site uses for exact ones.
-- 1 Dec 2026 (Rhea). Matches privacy.html section 3: pins on the map are shifted by up to about 80 metres.
--
-- Safe to run before the site change: the live site keeps working (same function names, arguments and columns).
--
-- What this does:
--   - get_open_jobs_near / get_helpers_near return each pin shifted by a fixed, secret offset of up to ~80 m
--     (the same offset every time, so pins don't jump and can't be averaged out). Distances and the radius filter
--     use the shifted spot. Neighbour jobs return only the area of the address (no street or number) unless you are
--     the poster. Imported employer (community) jobs keep their exact worksite and address, as today.
--   - task_location(ids): exact lat / lng / address of jobs you take part in (poster, helper on the job, private offer,
--     assigned applicant) or any job for admins.
--   - task_public_location(ids): the shifted spot and area for public jobs (also signed out, for job.html).
--   - profile_location(ids): your own exact location fields (helper home, last map spot, helper address, phone),
--     or anyone's for admins.
--   - helper_public_location(id): a visible helper's shifted spot and area (profile card, "Ask for help").
--
-- Run once in the Supabase SQL editor. Safe to re-run.

-- ── Secret for the fixed offset (Vault) ──────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'map_shift_salt') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'map_shift_salt',
                                'Fixed ~80 m map pin shift (location privacy, 1 Dec 2026). Changing it moves every pin.');
  end if;
end $$;

create or replace function public._map_salt()
 returns text language sql stable security definer set search_path to 'public', 'vault' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'map_shift_salt' limit 1
$$;

-- Offset in degrees from a key (job poster or helper id): lat ±0.0007 (~78 m), lng ±0.0009 (~72 m at Toronto).
-- Keyed on the person, not the job, so several jobs at one address share one offset (can't be averaged out).
create or replace function public._shift_lat(p_key uuid, p_salt text, p_lat double precision)
 returns double precision language sql immutable set search_path to 'public', 'extensions' as $$
  select p_lat + ((get_byte(h, 0) * 256 + get_byte(h, 1)) / 65536.0 - 0.5) * 0.0014
    from (select extensions.hmac(p_key::text, coalesce(p_salt, ''), 'sha256') h) x
$$;
create or replace function public._shift_lng(p_key uuid, p_salt text, p_lng double precision)
 returns double precision language sql immutable set search_path to 'public', 'extensions' as $$
  select p_lng + ((get_byte(h, 2) * 256 + get_byte(h, 3)) / 65536.0 - 0.5) * 0.0018
    from (select extensions.hmac(p_key::text, coalesce(p_salt, ''), 'sha256') h) x
$$;

-- Address without the street part: drops pieces that start with a number, name a street, or are a postal code.
-- '12 Main St, Leaside, Toronto, ON, CA' → 'Leaside, Toronto, ON, CA'. Same idea as get_guest_map_preview.
create or replace function public._area_label(p_address text)
 returns text language sql immutable set search_path to 'public' as $$
  select nullif(string_agg(p, ', ' order by i), '')
    from (select btrim(p) p, i from unnest(string_to_array(coalesce(p_address, ''), ',')) with ordinality u(p, i)) s
   where p <> ''
     and p !~ '^\d'
     and p !~* '^[A-Z]\d[A-Z]\s?\d[A-Z]\d$'
     and p !~* '\m(st|street|rd|road|ave|avenue|dr|drive|blvd|boulevard|cres|crescent|ct|court|way|lane|ln|pl|place|terrace|trail|cir|circle|hwy|highway|pkwy|parkway|sq|square|gate|gdns|gardens)\.?$'
     and p !~* '\m(rd|road|hwy|highway|route|line|sideroad|concession)\s+\d'   -- numbered rural roads ('Regional Road 25')
$$;

-- Haversine distance in km (same formula the map functions used)
create or replace function public._km(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
 returns double precision language sql immutable set search_path to 'public' as $$
  select 6371 * 2 * asin(sqrt(
    power(sin((radians(b_lat) - radians(a_lat)) / 2), 2) +
    cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin((radians(b_lng) - radians(a_lng)) / 2), 2)))
$$;

revoke execute on function public._map_salt() from public, anon, authenticated;
revoke execute on function public._shift_lat(uuid, text, double precision), public._shift_lng(uuid, text, double precision)
  from public, anon, authenticated;

-- Community (imported employer) jobs show their public worksite exactly, as on the site today (js/listings.js isCommunityJob)
create or replace function public._is_community_job(p_type text, p_poster uuid)
 returns boolean language sql immutable set search_path to 'public' as $$
  select p_type = 'community_job' or p_poster = '3aa7ad98-895c-4d67-bd83-f467b755d8d4'::uuid
$$;

-- ── Map: jobs near a point ───────────────────────────────────────────────────────────────────────────────────
-- Was SECURITY INVOKER (read the table under RLS). Now DEFINER, so it can read the exact columns after step 2; the
-- tasks_read_public_jobs rule is repeated in the WHERE so it returns the same jobs as before.
create or replace function public.get_open_jobs_near(user_lat double precision, user_lng double precision, radius_km double precision,
  lim integer default 50, exclude_user_id uuid default null::uuid)
 returns table(id uuid, poster_id uuid, title text, description text, price numeric, category text, lat double precision,
   lng double precision, address text, status text, doer_id uuid, claimer_id uuid, expires_at timestamp with time zone,
   location_verified boolean, completed_at timestamp with time zone, created_at timestamp with time zone, show_on_map boolean,
   url text, distance_km double precision, profiles jsonb)
 language sql stable security definer set search_path to 'public' as $function$
  with k as (select public._map_salt() s),
  j as (
    select t.*, p.name p_name, p.rating p_rating, p.avatar_color p_avatar,
           case when public._is_community_job(t.type, t.poster_id) then t.lat else public._shift_lat(t.poster_id, k.s, t.lat) end s_lat,
           case when public._is_community_job(t.type, t.poster_id) then t.lng else public._shift_lng(t.poster_id, k.s, t.lng) end s_lng
      from tasks t join profiles p on p.id = t.poster_id cross join k
     where t.status = 'open'
       and (t.expires_at is null or t.expires_at > now())
       and coalesce(t.type, 'job') <> all (array['help_offer', 'admin_note', 'direct', 'yoodi_chat', 'support_chat'])
       and not coalesce(t.from_offer, false)
       and (exclude_user_id is null or t.poster_id <> exclude_user_id)
       and t.poster_id not in (select public.my_blocked_ids())
       and (not p.is_tester or public.is_tester(auth.uid()))
       and t.lat is not null and t.lng is not null
  )
  select j.id, j.poster_id, j.title, j.description, j.price, j.category, j.s_lat, j.s_lng,
         case when public._is_community_job(j.type, j.poster_id) or j.type = 'agency_job' or j.poster_id = auth.uid()
              then j.address else public._area_label(j.address) end,
         j.status, j.doer_id, j.claimer_id, j.expires_at, j.location_verified, j.completed_at, j.created_at, j.show_on_map, j.url,
         public._km(user_lat, user_lng, j.s_lat, j.s_lng) as distance_km,
         jsonb_build_object('id', j.poster_id, 'name', j.p_name, 'rating', j.p_rating, 'avatar_color', j.p_avatar)
    from j
   where public._km(user_lat, user_lng, j.s_lat, j.s_lng) <= radius_km
   order by 19
   limit lim
$function$;

revoke execute on function public.get_open_jobs_near(double precision, double precision, double precision, integer, uuid) from public, anon;
grant execute on function public.get_open_jobs_near(double precision, double precision, double precision, integer, uuid) to authenticated;

-- ── Map: helpers near a point ────────────────────────────────────────────────────────────────────────────────
create or replace function public.get_helpers_near(user_lat double precision, user_lng double precision, radius_km double precision default 75,
  lim integer default 300, exclude_user_id uuid default null::uuid)
 returns table(id uuid, name text, rating numeric, last_lat double precision, last_lng double precision, avatar_color text,
   helper_categories text[], helper_bio text, helper_rate numeric, helper_rate_type text, show_on_map boolean, is_tester boolean,
   distance_km double precision)
 language sql stable security definer set search_path to 'public' as $function$
  select * from (
    select p.id, p.name, p.rating,
           case when p.id = auth.uid() then p.last_lat else public._shift_lat(p.id, k.s, p.last_lat) end s_lat,
           case when p.id = auth.uid() then p.last_lng else public._shift_lng(p.id, k.s, p.last_lng) end s_lng,
           p.avatar_color, p.helper_categories, p.helper_bio, p.helper_rate, p.helper_rate_type, p.show_on_map, p.is_tester
      from public.profiles p cross join (select public._map_salt() s) k
     where p.visible_on_map = true
       and p.last_lat is not null and p.last_lng is not null
       and (exclude_user_id is null or p.id <> exclude_user_id)
       and (not coalesce(p.is_tester, false) or public.is_tester(auth.uid()))
  ) h
  cross join lateral (select public._km(user_lat, user_lng, h.s_lat, h.s_lng) d) x
  where x.d <= radius_km
  order by x.d
  limit least(greatest(coalesce(lim, 300), 1), 500)
$function$;
-- (select * gives the columns in the declared order: id … is_tester from h, then the distance d)

revoke execute on function public.get_helpers_near(double precision, double precision, double precision, integer, uuid) from public, anon;
grant execute on function public.get_helpers_near(double precision, double precision, double precision, integer, uuid) to authenticated;

-- ── Exact job locations for the people on the job (and admins) ───────────────────────────────────────────────
create or replace function public.task_location(p_ids uuid[])
 returns table(id uuid, lat double precision, lng double precision, address text)
 language sql stable security definer set search_path to 'public' as $function$
  select t.id, t.lat, t.lng, t.address
    from tasks t
   where t.id = any(p_ids)
     and auth.uid() is not null
     and (t.poster_id = auth.uid() or t.doer_id = auth.uid() or t.claimer_id = auth.uid() or t.private_for = auth.uid()
          or exists (select 1 from applications a where a.task_id = t.id and a.applicant_id = auth.uid() and a.status = 'assigned')
          or public.is_admin())
$function$;
revoke execute on function public.task_location(uuid[]) from public, anon;
grant execute on function public.task_location(uuid[]) to authenticated;

-- ── Shifted spot and area for public jobs (job.html works signed out) ────────────────────────────────────────
create or replace function public.task_public_location(p_ids uuid[])
 returns table(id uuid, lat double precision, lng double precision, address text)
 language sql stable security definer set search_path to 'public' as $function$
  select t.id,
         case when public._is_community_job(t.type, t.poster_id) then t.lat else public._shift_lat(t.poster_id, k.s, t.lat) end,
         case when public._is_community_job(t.type, t.poster_id) then t.lng else public._shift_lng(t.poster_id, k.s, t.lng) end,
         case when public._is_community_job(t.type, t.poster_id) or t.type = 'agency_job' then t.address else public._area_label(t.address) end
    from tasks t cross join (select public._map_salt() s) k
   where t.id = any(p_ids)
     and coalesce(t.type, 'job') <> all (array['help_offer', 'admin_note', 'direct', 'yoodi_chat', 'support_chat'])
     and coalesce(t.status, 'open') <> 'offered'
     and not coalesce(t.from_offer, false)
$function$;
revoke execute on function public.task_public_location(uuid[]) from public;
grant execute on function public.task_public_location(uuid[]) to anon, authenticated;

-- ── Your own exact location fields (or anyone's for admins) ──────────────────────────────────────────────────
create or replace function public.profile_location(p_ids uuid[])
 returns table(id uuid, helper_lat double precision, helper_lng double precision, helper_address text,
   last_lat double precision, last_lng double precision, phone text)
 language sql stable security definer set search_path to 'public' as $function$
  select p.id, p.helper_lat, p.helper_lng, p.helper_address, p.last_lat, p.last_lng, p.phone
    from profiles p
   where p.id = any(p_ids)
     and auth.uid() is not null
     and (p.id = auth.uid() or public.is_admin())
$function$;
revoke execute on function public.profile_location(uuid[]) from public, anon;
grant execute on function public.profile_location(uuid[]) to authenticated;

-- ── A visible helper's shifted spot and area (profile card share text, "Ask for help" anchor) ────────────────
create or replace function public.helper_public_location(p_id uuid)
 returns table(id uuid, lat double precision, lng double precision, area text)
 language sql stable security definer set search_path to 'public' as $function$
  select p.id,
         public._shift_lat(p.id, k.s, coalesce(p.last_lat, p.helper_lat)),
         public._shift_lng(p.id, k.s, coalesce(p.last_lng, p.helper_lng)),
         public._area_label(p.helper_address)
    from profiles p cross join (select public._map_salt() s) k
   where p.id = p_id and auth.uid() is not null
     and (p.visible_on_map or p.id = auth.uid())
$function$;
revoke execute on function public.helper_public_location(uuid) from public, anon;
grant execute on function public.helper_public_location(uuid) to authenticated;
