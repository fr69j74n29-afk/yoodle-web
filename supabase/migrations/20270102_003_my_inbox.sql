-- One small "anything new in Messages?" question (js/inbox.js). Applied to the live database 2 Jan 2027 (Roman's OK).
-- Replaces three requests in the app (get_conversations, my_chats, my_group_invites) with one. The app sends the mark (sig) of the
-- list it already has. Same list: the answer is only {"same": true}. Otherwise: the whole list and its new mark.
-- Nothing is decided here about who may see what: the three live functions do that, as today. They stay for older app versions.
-- If one of the three fails, the whole answer fails: after changing one of them, check my_inbox() too.
create or replace function public.my_inbox(p_sig text default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path to 'public'
as $function$
declare
  v_me  uuid := auth.uid();
  v_all jsonb;
  v_sig text;
begin
  if v_me is null then
    raise exception 'Not signed in';
  end if;
  select jsonb_build_object(
    'jobs',    (select coalesce(jsonb_agg(to_jsonb(c) order by c.last_msg_created_at desc nulls last, c.conversation_id), '[]'::jsonb)
                  from public.get_conversations(v_me) c),
    'chats',   (select coalesce(jsonb_agg(to_jsonb(c) order by c.last_at desc nulls last, c.chat_id), '[]'::jsonb)
                  from public.my_chats() c),
    'invites', public.my_group_invites()
  ) into v_all;
  v_sig := md5(v_me::text || v_all::text);
  if p_sig is not null and p_sig = v_sig then
    return jsonb_build_object('same', true);
  end if;
  return v_all || jsonb_build_object('sig', v_sig);
end
$function$;

revoke all on function public.my_inbox(text) from public, anon;
grant execute on function public.my_inbox(text) to authenticated;

-- UNDO (only after the app no longer calls it):
-- drop function public.my_inbox(text);
