-- ═════════════════════════════════════════════════════════════════
-- Banned-words filter: recorded from the live database, and improved, 5 Dec 2026.
--
-- The filter already ran live (made in the SQL editor, never added to this folder):
--   public.banned_words (one lowercase word per row), public.contains_banned_words(text), and the guard
--   triggers that call it: trg_guard_task (jobs: title, description, on create and when edited),
--   trg_guard_profile_text (profiles: name, bio, helper_bio, when edited), trg_guard_message (messages, when sent).
--   contact invites (20261126_004, 20261127_001) and Yoodi bio drafts (20261202_001) call it too.
-- It covers App Review guideline 1.2 ("a method for filtering objectionable material"). The members see
--   "Your post / profile / message contains words that aren't allowed on Yoodle."
-- This file replaces 20261205_001_content_filter.sql (a second filter on the same columns, never run).
--
-- Changes (checked on the live data first: no existing job or profile newly matches, so nobody is locked
-- out of editing; messages are only checked when sent):
--   1. contains_banned_words() also catches common character swaps (0→o, 1→i, 3→e, 4→a, 5→s, @→a, $→s,
--      e.g. "sh1t", "$hit") and a plural "s" ("faggots"). Still whole words only: "therapist", "grape",
--      "Scunthorpe" and "assist" don't match. No listed word is made only of o/i/e/a/s, so digits in phone
--      numbers and prices can't spell one.
--   2. More words (the list below includes the 20 that were live).
--   3. Members can no longer be granted anything on banned_words (it had RLS on and no policies, so they
--      already couldn't read or change it; this removes the unused table grants).
-- The guard functions and triggers below are copied unchanged from the live database.
--
-- Add a word (SQL editor):  insert into public.banned_words (word) values ('word');   (lowercase letters only)
-- Remove a word:            delete from public.banned_words where word = 'word';
-- Undo change 1: run the "Undo" block at the bottom.
-- Safe to re-run.
-- ═════════════════════════════════════════════════════════════════

begin;

create table if not exists public.banned_words (
  word text primary key check (word ~ '^[a-z]+$')
);
alter table public.banned_words enable row level security;
revoke all on public.banned_words from anon, authenticated;

-- 1. Character swaps and a plural "s" (was: lower(p_text) ~ ('(^|[^a-z])' || b.word || '([^a-z]|$)'))
create or replace function public.contains_banned_words(p_text text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select p_text is not null and exists (
    select 1 from public.banned_words b
    where translate(lower(p_text), '0134@$5', 'oieaass') ~ ('(^|[^a-z])' || b.word || 's?([^a-z]|$)')
  );
$function$;

-- Guard functions (unchanged, as live on 5 Dec 2026)
CREATE OR REPLACE FUNCTION public.guard_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.suspended_users WHERE user_id = NEW.poster_id) THEN
    RAISE EXCEPTION 'Your account is suspended.' USING HINT = 'yoodle_suspended';
  END IF;
  IF public.contains_banned_words(NEW.title) OR public.contains_banned_words(NEW.description) THEN
    RAISE EXCEPTION 'Your post contains words that aren''t allowed on Yoodle.' USING HINT = 'yoodle_banned_words';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_profile_text()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.contains_banned_words(NEW.name) OR public.contains_banned_words(NEW.bio)
     OR public.contains_banned_words(NEW.helper_bio) THEN
    RAISE EXCEPTION 'Your profile contains words that aren''t allowed on Yoodle.' USING HINT = 'yoodle_banned_words';
  END IF;
  RETURN NEW;
END $function$;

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
  RETURN NEW;
END $function$;

-- Guard triggers (unchanged, as live on 5 Dec 2026)
create or replace trigger trg_guard_task
  before insert or update of title, description on public.tasks
  for each row execute function public.guard_task();
create or replace trigger trg_guard_profile_text
  before update of name, bio, helper_bio on public.profiles
  for each row execute function public.guard_profile_text();
create or replace trigger trg_guard_message
  before insert on public.messages
  for each row execute function public.guard_message();

-- 2. Words (slurs, explicit and abusive terms). Kept short on purpose; add more from real reports.
-- Handyman words with innocent meanings (screw, cock as in stopcock, coon as in raccoon) are left out on purpose.
insert into public.banned_words (word) values
  ('asshole'), ('beaner'), ('bitch'), ('blowjob'), ('bullshit'), ('chink'), ('cunt'), ('dyke'), ('fag'), ('faggot'),
  ('fuck'), ('fucked'), ('fucker'), ('fucking'), ('gook'), ('handjob'), ('kike'), ('kys'), ('motherfucker'), ('nigga'),
  ('nigger'), ('nudes'), ('onlyfans'), ('paki'), ('porn'), ('porno'), ('raghead'), ('rape'), ('rapist'), ('retard'),
  ('retarded'), ('shit'), ('slut'), ('spic'), ('towelhead'), ('tranny'), ('wetback'), ('whore')
on conflict (word) do nothing;

commit;

-- Undo change 1 (back to the matching that was live before 5 Dec 2026):
--   create or replace function public.contains_banned_words(p_text text) returns boolean
--   language sql stable security definer set search_path to 'public' as $$
--     select p_text is not null and exists (select 1 from public.banned_words b
--       where lower(p_text) ~ ('(^|[^a-z])' || b.word || '([^a-z]|$)'));
--   $$;
