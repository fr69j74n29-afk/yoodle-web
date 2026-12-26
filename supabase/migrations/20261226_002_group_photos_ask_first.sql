-- NOT YET: apply only when the live website (main) has js/chat-photos.js with "Show photos from …" (26 Dec 2026, Rhea).
-- Staging and live share this database. The older chat-photos.js has no such button, so its members couldn't open these photos.
--
-- Photos in groups and teams from someone who isn't my contact: the file isn't given out until I tapped "Show photos from …".
-- Until this is applied only the app holds them back. Needs 20261226_001.
-- Rollback: _chat_photo_allowed as in 20261226_001.

create or replace function public._chat_photo_allowed(p_path text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.chat_photos_enabled()
     and not exists (select 1 from public.suspended_users where user_id = auth.uid())
     and exists (select 1 from public.chat_photos p
                   left join public.chat_messages c on c.id = p.chat_message_id
                   left join public.chats ch on ch.id = c.chat_id
                  where p.path = p_path and p.deleted_at is null
                    and (p.sender_id = auth.uid()
                         or (not public.is_blocked_pair(auth.uid(), p.sender_id)
                             and not exists (select 1 from public.suspended_users where user_id = p.sender_id)
                             and not exists (select 1 from public.reports r where r.photo_id = p.id and r.reporter_id = auth.uid())
                             and case when p.conversation_id is not null
                                   then exists (select 1 from public.chat_photo_views v where v.profile_id = auth.uid() and v.conversation_id = p.conversation_id)
                                 when ch.kind = 'group' then p.sender_id = any (public.chat_photo_from(ch.id))
                                 else true end)));
$$;
