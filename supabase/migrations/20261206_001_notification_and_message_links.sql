-- ═════════════════════════════════════════════════════════════════
-- Links in notifications and messages (6 Dec 2026, Rhea).
--
-- 1. Admin notifications (admin.html → Send notification) can link to any website, e.g. a Facebook post.
--    Only admins can write notifications (admin_send_notification checks is_admin(); members have no insert
--    rights), so the old yoodle.ca-only rule wasn't protecting against members. Still http(s) only, so a
--    "javascript:" link can't be stored.
-- 2. Messages from members may only link to yoodle.ca (and *.yoodle.ca). Any other link
--    (http://, https:// or www.) is refused when the message is sent:
--    "Messages can only include links to yoodle.ca."
--    Not checked: messages sent by an admin, Yoodi or the support team, and messages to the support team
--    (so a member can paste a scam link when reporting it) or to Yoodi (a member asking about a site).
--    Bare domains without http/www ("facebook.com/x") aren't checked: the app doesn't make them tappable.
--    Messages already sent aren't changed; the app no longer makes their outside links tappable (js/chat.js).
--
-- guard_message() below is the live function from 20261205_002_banned_words_filter.sql with one check added
-- (marked "6 Dec 2026"). If guard_message has been changed on live since 5 Dec, merge by hand.
-- Undo: see the bottom of this file.
-- Safe to re-run.
-- ═════════════════════════════════════════════════════════════════

begin;

-- 1. Notifications: any http(s) link
alter table public.notifications drop constraint if exists notifications_link_check;
alter table public.notifications add constraint notifications_link_check
  check (link is null or link ~* '^https?://[^[:space:]]+$');

-- 2. Messages: true when the text has a link (http://, https://, www.) to anywhere other than yoodle.ca / *.yoodle.ca.
--    The host is what comes after any "user@" part, so "https://yoodle.ca@evil.com" counts as evil.com. Punctuation right
--    after a link is ignored, so "www.yoodle.ca, it's free" and "(https://yoodle.ca)" are fine; any other odd character
--    in the host (e.g. "yoodle.ca%2eevil.com", which browsers read as yoodle.ca.evil.com) counts as an outside link.
create or replace function public.has_outside_link(p_text text)
 returns boolean
 language sql
 immutable
 set search_path to 'public'
as $function$
  select p_text is not null and exists (
    select 1
    from regexp_matches(p_text, '(?:https?://|www\.)[^[:space:]<>"]*', 'gi') as m(x),
         lateral (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(
                           substring(lower(m.x[1]) from '^(?:https?://)?([^/?#\\]*)'),
                         '^.*@', ''),                     -- user@ part
                         '[.,;:!?)\]}''"]+$', ''),        -- punctuation after the link: "www.yoodle.ca," "(https://yoodle.ca)"
                         ':[0-9]*$', ''),                 -- port
                         '\.+$', '') as host) h           -- anything else odd ("%2e", ")evil.com") fails the yoodle.ca test
    where h.host !~ '^([a-z0-9-]+\.)*yoodle\.ca$'
  );
$function$;
revoke execute on function public.has_outside_link(text) from public, anon;
grant execute on function public.has_outside_link(text) to authenticated;

CREATE OR REPLACE FUNCTION public.guard_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.suspended_users WHERE user_id = NEW.sender_id) THEN
    RAISE EXCEPTION 'Your account is suspended.' USING HINT = 'yoodle_suspended';
  END IF;
  IF NEW.conversation_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = NEW.conversation_id AND c.status <> 'active') THEN
    RAISE EXCEPTION 'This chat is closed.' USING HINT = 'yoodle_chat_closed';
  END IF;
  IF NEW.receiver_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.suspended_users WHERE user_id = NEW.receiver_id)
     AND NOT public.is_admin_profile(NEW.sender_id) THEN
    RAISE EXCEPTION 'This member isn''t available right now.' USING HINT = 'yoodle_receiver_suspended';
  END IF;
  IF NEW.receiver_id IS NOT NULL AND public.is_blocked_pair(NEW.sender_id, NEW.receiver_id) THEN
    RAISE EXCEPTION 'You can''t message this user.' USING HINT = 'yoodle_blocked';
  END IF;
  IF NEW.receiver_id IS NOT NULL AND public.is_tester(NEW.sender_id) <> public.is_tester(NEW.receiver_id)
     AND NOT (public.is_admin_profile(NEW.sender_id) OR public.is_admin_profile(NEW.receiver_id) OR public.yoodi_account_id() IN (NEW.sender_id, NEW.receiver_id) OR public.support_team_id() IN (NEW.sender_id, NEW.receiver_id)) THEN
    RAISE EXCEPTION 'Test accounts can only interact with other test accounts.' USING HINT = 'yoodle_tester';
  END IF;
  IF public.contains_banned_words(NEW.body) THEN
    RAISE EXCEPTION 'Your message contains words that aren''t allowed on Yoodle.' USING HINT = 'yoodle_banned_words';
  END IF;
  -- Links (6 Dec 2026): members may only link to yoodle.ca. Admins, Yoodi and the support team may link anywhere;
  -- messages to the support team or Yoodi aren't checked. coalesce / IS NOT DISTINCT FROM: a NULL from any of these
  -- functions must not switch the check off.
  IF public.has_outside_link(NEW.body)
     AND NOT coalesce(public.is_admin_profile(NEW.sender_id), false)
     AND NOT (NEW.sender_id IS NOT DISTINCT FROM public.yoodi_account_id()
              OR NEW.sender_id IS NOT DISTINCT FROM public.support_team_id()
              OR NEW.receiver_id IS NOT DISTINCT FROM public.support_team_id()
              OR NEW.receiver_id IS NOT DISTINCT FROM public.yoodi_account_id()) THEN
    RAISE EXCEPTION 'Messages can only include links to yoodle.ca.' USING HINT = 'yoodle_outside_link';
  END IF;
  RETURN NEW;
END $function$;

commit;

-- Quick check after running (each line should say true):
--   select public.has_outside_link('see https://facebook.com/x'), public.has_outside_link('www.evil.com'),
--          public.has_outside_link('https://yoodle.ca@evil.com'), public.has_outside_link('https://yoodle.ca.evil.com'),
--          public.has_outside_link('https://yoodle.ca%2eevil.com'),
--          not public.has_outside_link('https://yoodle.ca/helpers/1'), not public.has_outside_link('https://pro.yoodle.ca'),
--          not public.has_outside_link('www.yoodle.ca'), not public.has_outside_link('call me at 416 555 0100'),
--          not public.has_outside_link('Sign up at www.yoodle.ca, it''s free'), not public.has_outside_link('(https://yoodle.ca)');
--
-- Undo:
--   1. alter table public.notifications drop constraint notifications_link_check;
--      alter table public.notifications add constraint notifications_link_check
--        check (link is null or link ~ '^https://([a-z0-9-]+\.)*yoodle\.ca(/|$)');
--      (fails if a notification with an outside link exists: delete or clear those links first)
--   2. re-run the guard_message() from 20261205_002_banned_words_filter.sql.
