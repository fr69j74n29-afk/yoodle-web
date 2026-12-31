-- 👍 👎 show at once for the other people in the chat (Roman, 31 Dec 2026). Before: only when the chat was opened again.
-- App code: js/reactions.js, js/new-chats.js. Goes with 20261231_003.
--   Private chats, groups and teams: over the live channel they already have ('chat:<id>').
--   Job, support and Yoodle team chats: over a new private channel 'job:<conversation id>', only for the two people in it.
-- The channels carry ids only, never who reacted or how: each phone then reads the reaction through the normal access rules.
-- Only adds things. App versions without the new code ignore it. Rollback: at the end.

begin;

-- Who may listen to a job chat's channel: the two people in it
create or replace function public._job_topic_ok(p_topic text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when p_topic ~ '^job:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then exists (select 1 from public.conversations c
                            where c.id = substr(p_topic, 5)::uuid and auth.uid() in (c.poster_id, c.applicant_id)) else false end;
$$;
revoke all on function public._job_topic_ok(text) from public, anon;
grant execute on function public._job_topic_ok(text) to authenticated;

drop policy if exists "yoodle job chats: the two people listen" on realtime.messages;
create policy "yoodle job chats: the two people listen" on realtime.messages for select to authenticated
  using (extension = 'broadcast' and public._job_topic_ok((select realtime.topic())));

-- A reaction was added, changed or taken back
create or replace function public._reaction_broadcast()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_msg uuid := coalesce(new.message_id, old.message_id); v_who uuid := coalesce(new.user_id, old.user_id); v_topic text;
begin
  if public._is_shadow_banned(v_who) then return null; end if;
  if tg_table_name = 'chat_message_reactions' then
    select 'chat:' || chat_id into v_topic from public.chat_messages where id = v_msg;
  else
    select 'job:' || conversation_id into v_topic from public.messages where id = v_msg;
  end if;
  if v_topic is not null then -- null: the message itself was deleted
    perform realtime.send(jsonb_build_object('message_id', v_msg), 'reaction', v_topic, true);
  end if;
  return null;
exception when others then
  raise warning 'reaction not sent live: %', sqlerrm; -- never blocks the reaction itself
  return null;
end $$;
revoke all on function public._reaction_broadcast() from public, anon, authenticated;

drop trigger if exists trg_reaction_broadcast on public.message_reactions;
create trigger trg_reaction_broadcast after insert or update or delete on public.message_reactions
  for each row execute function public._reaction_broadcast();
drop trigger if exists trg_reaction_broadcast on public.chat_message_reactions;
create trigger trg_reaction_broadcast after insert or update or delete on public.chat_message_reactions
  for each row execute function public._reaction_broadcast();

commit;

-- Rollback:
--   begin;
--   drop trigger trg_reaction_broadcast on public.message_reactions;
--   drop trigger trg_reaction_broadcast on public.chat_message_reactions;
--   drop function public._reaction_broadcast();
--   drop policy "yoodle job chats: the two people listen" on realtime.messages;
--   drop function public._job_topic_ok(text);
--   commit;
