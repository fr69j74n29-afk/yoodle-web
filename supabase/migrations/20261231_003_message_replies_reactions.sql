-- Message menu, steps 2 and 3 (Roman, 31 Dec 2026): 👍 👎 in contact, group and team chats, and Reply in every chat.
-- App code: js/message-menu.js, js/reactions.js. Job chats already have reactions (20261125_001).
--   1. chat_message_reactions: one per person per message. Read by whoever can read the message; added only on someone
--      else's written message in a chat I'm in; changed and removed only by the person who made it.
--   2. reply_to on messages and chat_messages: the message this one answers, always from the same chat.
--   3. chat_reply(): chat_send() plus reply_to. chat_send() itself is not changed.
-- Only adds things: the website and app versions without the menu keep working, and show a reply as an ordinary message.
-- Rollback: at the end.

begin;

-- 1. Reactions in contact, group and team chats
create table if not exists public.chat_message_reactions (
  message_id uuid        not null references public.chat_messages(id) on delete cascade,
  user_id    uuid        not null default auth.uid() references public.profiles(id) on delete cascade,
  reaction   text        not null check (reaction in ('up', 'down')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists chat_message_reactions_user_idx on public.chat_message_reactions (user_id);
alter table public.chat_message_reactions enable row level security;
revoke all on table public.chat_message_reactions from public, anon, authenticated;
grant select, insert, update, delete on table public.chat_message_reactions to authenticated;

-- May I react to this message? In the chat and not suspended (_chat_since), someone else's, written, nobody blocked or held.
create or replace function public._chat_can_react(p_message uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.chat_messages m
                  where m.id = p_message and m.kind = 'text' and m.sender_id <> auth.uid()
                    and m.created_at >= public._chat_since(m.chat_id)
                    and not public.is_blocked_pair(auth.uid(), m.sender_id)
                    and not public._chat_sender_held(m.sender_id));
$$;
revoke all on function public._chat_can_react(uuid) from public, anon;
grant execute on function public._chat_can_react(uuid) to authenticated;

drop policy if exists "chat reactions: read" on public.chat_message_reactions;
create policy "chat reactions: read" on public.chat_message_reactions for select to authenticated
  using (exists (select 1 from public.chat_messages m where m.id = message_id and not public._chat_blocked(m.chat_id, user_id))
         and not public._chat_sender_held(user_id));
drop policy if exists "chat reactions: add" on public.chat_message_reactions;
create policy "chat reactions: add" on public.chat_message_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and public._chat_can_react(message_id));
drop policy if exists "chat reactions: change your own" on public.chat_message_reactions;
create policy "chat reactions: change your own" on public.chat_message_reactions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public._chat_can_react(message_id));
drop policy if exists "chat reactions: remove your own" on public.chat_message_reactions;
create policy "chat reactions: remove your own" on public.chat_message_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- 2. Replies
alter table public.messages      add column if not exists reply_to uuid references public.messages(id) on delete set null;
alter table public.chat_messages add column if not exists reply_to uuid references public.chat_messages(id) on delete set null;
create index if not exists messages_reply_to_idx      on public.messages (reply_to) where reply_to is not null;
create index if not exists chat_messages_reply_to_idx on public.chat_messages (reply_to) where reply_to is not null;

-- Job chats insert directly. A reply to a message that isn't in this chat is sent as an ordinary message.
create or replace function public._message_reply_same_chat()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from public.messages m where m.id = new.reply_to and m.conversation_id = new.conversation_id) then
    new.reply_to := null;
  end if;
  return new;
end $$;
revoke all on function public._message_reply_same_chat() from public, anon, authenticated;
drop trigger if exists trg_message_reply_same_chat on public.messages;
create trigger trg_message_reply_same_chat before insert on public.messages
  for each row when (new.reply_to is not null) execute function public._message_reply_same_chat();

-- 3. Contact, group and team chats: every check of chat_send(), then which message it answers (only one I can see)
create or replace function public.chat_reply(p_chat uuid, p_body text, p_reply uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := public.chat_send(p_chat, p_body);
begin
  update public.chat_messages set reply_to = p_reply
   where id = v_id
     and exists (select 1 from public.chat_messages m
                  where m.id = p_reply and m.chat_id = p_chat and m.kind = 'text' and m.created_at >= public._chat_since(p_chat));
  return v_id;
end $$;
revoke all on function public.chat_reply(uuid, text, uuid) from public, anon;
grant execute on function public.chat_reply(uuid, text, uuid) to authenticated;

commit;

-- Rollback (first put the website and apps back to a version without the menu: they read reply_to):
--   begin;
--   drop function public.chat_reply(uuid, text, uuid);
--   drop trigger trg_message_reply_same_chat on public.messages;
--   drop function public._message_reply_same_chat();
--   alter table public.messages drop column reply_to;
--   alter table public.chat_messages drop column reply_to;
--   drop table public.chat_message_reactions;
--   drop function public._chat_can_react(uuid);
--   commit;
