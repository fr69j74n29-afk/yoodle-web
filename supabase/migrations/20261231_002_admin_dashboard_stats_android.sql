-- admin.html Users box: Android app members next to iOS (31 Dec 2026). Adds 'android' to admin_dashboard_stats(); nothing else changed.
-- Undo: run 20261231_001 again.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare r jsonb; v_skip uuid[];
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- Pros box: team, auto-reply and tester accounts don't count
  select array_agg(x.id) into v_skip from (
    select a.user_id as id from public.admin_protected_ids() a
    union select p.id from public.profiles p where p.is_tester
    union select auth.uid() where auth.uid() is not null
  ) x;

  select jsonb_build_object(
    'users',       (select count(*) from profiles),
    'suspended',   (select count(*) from suspended_users),
    'id_verified', (select count(*) from identity_verifications v where v.status = 'verified' and v.livemode),
    'ios',         public.admin_ios_user_count(),
    -- same rule as admin_ios_user_count(): members who signed in on the Android app, admin & demo excluded
    'android',     (select count(distinct d.profile_id) from device_signals d
                      join profiles p on p.id = d.profile_id and coalesce(p.is_demo, false) = false
                      left join auth.users u on u.id = d.profile_id
                      where d.platform = 'android'
                        and not exists (select 1 from admin_users ad where ad.email = u.email)),
    'helpers',     (select count(*) from profiles p where p.visible_on_map),
    'ready_today', (select count(*) from public.get_ready_ids() g where g.today),
    'services',    (select count(distinct o.profile_id) from helper_service_offers o
                      join profiles p on p.id = o.profile_id and p.visible_on_map where o.active),
    'jobs', (select jsonb_build_object(
                'total',    count(*),
                'agency',   count(*) filter (where t.type = 'agency_job'),
                'imported', count(*) filter (where t.type = 'community_job'),
                'partner',  count(*) filter (where t.type = 'partner_role'))
             from tasks t
             where t.status = 'open'
               and t.poster_id <> 'c89896db-b2ab-4c4c-88fa-650823e63303'
               and t.type not in ('admin_note','yoodi_chat','support_chat','direct')),
    -- same "live" rule as admin_conversation_overview()
    'conv_live', (select count(*) from conversations c join tasks t on t.id = c.task_id
                  where c.status = 'active' and t.status in ('open','claimed')
                    and not (t.status = 'open' and t.expires_at is not null and t.expires_at < now())
                    and not exists (select 1 from blocks b
                      where (b.blocker_id = c.poster_id    and b.blocked_id = c.applicant_id)
                         or (b.blocker_id = c.applicant_id and b.blocked_id = c.poster_id))),
    'pros', (select jsonb_build_object(
                'registered', count(*),
                'approved',   count(*) filter (where pp.status = 'approved'),
                'pending',    count(*) filter (where pp.status = 'pending'))
             from pro_profiles pp where pp.profile_id <> all (v_skip)),
    'subs', (select jsonb_build_object(
                'paying',  count(*) filter (where s.status in ('active','trialing')),
                'founder', count(*) filter (where s.status in ('active','trialing') and s.is_founder),
                'overdue', count(*) filter (where s.status in ('past_due','unpaid')))
             from pro_subscriptions s
             where s.livemode and s.source = 'stripe' and s.ended_at is null and s.profile_id <> all (v_skip))
  ) into r;
  return r;
end $$;
revoke all on function public.admin_dashboard_stats() from public, anon;
grant execute on function public.admin_dashboard_stats() to authenticated;
