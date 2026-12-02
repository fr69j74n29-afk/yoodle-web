-- No em dashes from Yoodi (2 Dec 2026, Rhea). Her chat replies and the helper bios she drafts are written by the AI
-- (Halo) and were saved as-is. Both now go through public._no_em_dash_text() (the listings rule: a comma in place of
-- an em dash). Her 3 earlier replies are rewritten too. Members' own text isn't changed.
-- Same functions as live on 2 Dec, with only the marked line changed in each.
begin;

CREATE OR REPLACE FUNCTION public.yoodi_reply(p_conversation uuid, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c_yoodi constant uuid := public.yoodi_account_id();
  -- No em dashes in Yoodi's replies (2 Dec 2026): same rule as listings, a comma in their place
  v_body text := btrim(public._no_em_dash_text(coalesce(p_body, '')));
  v_task uuid; v_member uuid; v_msg uuid;
begin
  if auth.uid() is not null then raise exception 'not authorized' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'Reply is empty'; end if;
  if length(v_body) > 4000 then raise exception 'Reply is too long (max 4000 characters)'; end if;

  select t.id, c.applicant_id into v_task, v_member
    from public.conversations c join public.tasks t on t.id = c.task_id
   where c.id = p_conversation and c.status = 'active'
     and t.type = 'yoodi_chat' and t.poster_id = c_yoodi and t.status = 'claimed';
  if v_task is null then raise exception 'Not an open Yoodi chat'; end if;

  insert into public.messages (conversation_id, task_id, sender_id, receiver_id, body)
  values (p_conversation, v_task, c_yoodi, v_member, v_body)
  returning id into v_msg;
  update public.conversations set poster_last_read_at = now() where id = p_conversation;
  return v_msg;
end $function$;

CREATE OR REPLACE FUNCTION public.yoodi_save(p_token text, p_name text, p_categories text[], p_bio text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  y record; p record;
  allowed constant text[] := array['Yard & Garden','Snow & Seasonal','Cleaning','Moving & Lifting','Handyman','Pet Care',
                                   'Errands','Tech Help','Childcare','Tutoring','General Labour'];
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  -- No em dashes in bios saved from Yoodi's draft (2 Dec 2026), before the length checks
  v_bio text := btrim(regexp_replace(public._no_em_dash_text(coalesce(p_bio, '')), '[ \t]+', ' ', 'g'));
  v_cats text[];
  v_changed text[] := array[]::text[];
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into y from yoodi_sends where token_hash = encode(digest(p_token, 'sha256'), 'hex') for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if y.saved_at is not null then return jsonb_build_object('ok', false, 'reason', 'used', 'url', 'https://yoodle.ca/helpers/' || y.profile_id); end if;
  if y.token_expires_at < now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;

  if not _yoodi_name_ok(v_name) then
    return jsonb_build_object('ok', false, 'reason', 'name', 'message', 'Please enter your first name and last initial, like "Maria K.", using letters only.');
  end if;
  v_cats := array(select distinct c from unnest(coalesce(p_categories, '{}')) c where c = any(allowed));
  if cardinality(v_cats) < 1 or cardinality(v_cats) > 6 then
    return jsonb_build_object('ok', false, 'reason', 'skills', 'message', 'Pick between 1 and 6 skills.');
  end if;
  if length(v_bio) < 30 or length(v_bio) > 600 then
    return jsonb_build_object('ok', false, 'reason', 'bio', 'message', 'Your bio should be between 30 and 600 characters.');
  end if;
  if v_bio ~* '(https?://|www\.|@|[0-9]{3}[\s.()-]*[0-9]{3}[\s.-]*[0-9]{4})' then
    return jsonb_build_object('ok', false, 'reason', 'bio', 'message', 'Please leave out phone numbers, emails and links. Neighbours contact you through Yoodle.');
  end if;
  if contains_banned_words(v_name) or contains_banned_words(v_bio) then
    return jsonb_build_object('ok', false, 'reason', 'words', 'message', 'Your profile contains words that aren''t allowed on Yoodle.');
  end if;

  select name, helper_bio, helper_categories into p from profiles where id = y.profile_id;
  if 'Other' = any(coalesce(p.helper_categories, '{}')) then v_cats := array_append(v_cats, 'Other'::text); end if;
  if v_name is distinct from p.name then v_changed := array_append(v_changed, 'name'::text); end if;
  if v_bio is distinct from p.helper_bio then v_changed := array_append(v_changed, 'bio'::text); end if;
  if (select array_agg(c order by c) from unnest(v_cats) c) is distinct from (select array_agg(c order by c) from unnest(p.helper_categories) c) then
    v_changed := array_append(v_changed, 'skills'::text);
  end if;

  update profiles set name = v_name, helper_bio = v_bio, helper_categories = v_cats, name_confirmed_at = now()
   where id = y.profile_id;
  update yoodi_sends set saved_at = now(), changed = v_changed, bio_len_after = length(v_bio)
   where profile_id = y.profile_id;
  return jsonb_build_object('ok', true, 'url', 'https://yoodle.ca/helpers/' || y.profile_id);
end $function$;

-- Yoodi's earlier replies (23 and 28 Nov): rewritten directly, with the message triggers off for this one update
set local session_replication_role = replica;
update public.messages set body = public._no_em_dash_text(body)
 where sender_id = public.yoodi_account_id() and body like '%'||chr(8212)||'%';
set local session_replication_role = origin;

commit;
