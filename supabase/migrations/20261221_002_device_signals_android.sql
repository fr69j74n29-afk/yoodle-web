-- Android app (21 Dec 2026, Rhea): device and safety signals accept platform 'android'.
-- js/device-signals.js already sends Capacitor.getPlatform() in the app ('ios' or 'android'). Until now the table only
-- allowed web / pwa / ios and log_device_signal() saved anything else as 'web', so Android phones would have been
-- recorded as the website. Run this before the first Android build reaches anyone. Readers (admin_ios_user_count,
-- email_announce_recipients) only look for 'ios', so they're unchanged.

alter table public.device_signals drop constraint device_signals_platform_check;
alter table public.device_signals add constraint device_signals_platform_check
  check (platform = any (array['web'::text, 'pwa'::text, 'ios'::text, 'android'::text]));

-- log_device_signal: live definition of 21 Dec 2026, only the platform list changed
CREATE OR REPLACE FUNCTION public.log_device_signal(p_device_id text, p_fp_hash text, p_time_zone text, p_tz_offset integer, p_language text, p_screen text, p_platform text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid  uuid := auth.uid();
  v_hdr  json;
  v_ip   text;
  v_ua   text;
begin
  if v_uid is null then return; end if;
  if not exists (select 1 from profiles where id = v_uid) then return; end if;
  if (select count(*) from device_signals
       where profile_id = v_uid and created_at > now() - interval '24 hours') >= 40 then return; end if;

  begin v_hdr := current_setting('request.headers', true)::json; exception when others then v_hdr := null; end;
  v_ip := btrim(split_part(coalesce(v_hdr->>'x-forwarded-for', ''), ',', 1));
  v_ua := left(v_hdr->>'user-agent', 400);

  insert into device_signals (profile_id, device_id, fp_hash, time_zone, tz_offset_min, language, screen,
                              platform, reason, ip, user_agent)
  values (
    v_uid,
    case when p_device_id ~ '^[A-Za-z0-9-]{8,64}$' then p_device_id end,
    case when p_fp_hash   ~ '^[0-9a-f]{16,64}$'     then p_fp_hash   end,
    nullif(left(btrim(coalesce(p_time_zone, '')), 64), ''),
    case when p_tz_offset between -900 and 900 then p_tz_offset end,
    nullif(left(btrim(coalesce(p_language, '')), 35), ''),
    nullif(left(btrim(coalesce(p_screen, '')), 30), ''),
    case when p_platform in ('web','pwa','ios','android') then p_platform else 'web' end  -- 'android' (21 Dec 2026),
    case when p_reason in ('signin','daily','changed') then p_reason else 'daily' end,
    case when v_ip ~ '^[0-9a-fA-F:.]{3,45}$' then v_ip::inet end,
    v_ua
  );
exception when others then
  return;
end $function$;
