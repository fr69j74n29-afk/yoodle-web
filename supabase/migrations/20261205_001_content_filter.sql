-- ═════════════════════════════════════════════════════════════════
-- Objectionable content filter, 5 Dec 2026 (App Review guideline 1.2: apps with user content need
-- "a method for filtering objectionable material from being posted", on top of Terms, Report and Block).
--
-- What it does: members can't save a job (title, description), a chat message (body) or a profile
-- (name, bio, helper_bio) containing a word from public.moderation_terms. The member sees
-- "Please remove offensive language and try again." (the app and site show the error text as a toast).
--
-- Only member actions are checked (auth.role() is 'authenticated' or 'anon'). Edge Functions, Halo's
-- imported jobs (own database access), admin SQL and database jobs are not.
-- On an update, a column is only checked when its text changes, so an older job or profile that already
-- contains a listed word can still be assigned, completed, hidden or edited elsewhere.
--
-- Matching: whole words (and a plural "s"), case-insensitive, with common character swaps
-- (0→o, 1→i, 3→e, 4→a, 5→s, @→a, $→s). "grape", "assist" or "Scunthorpe" never match.
-- Terms are letters, digits and spaces only (no regex characters), checked by the table.
-- Handyman words with innocent meanings (screw, cock as in stopcock, coon as in raccoon) are left out on purpose.
--
-- Add a word (SQL editor, admin):    insert into public.moderation_terms (term) values ('word');
-- Remove a word:                     delete from public.moderation_terms where term = 'word';
-- Turn the filter off for a table:   alter table public.messages disable trigger messages_content_filter;
-- Undo all of it:                    see the bottom of this file.
-- Safe to re-run.
-- ═════════════════════════════════════════════════════════════════

create table if not exists public.moderation_terms (
  term     text primary key check (term ~ '^[a-z0-9]+( [a-z0-9]+)*$' and length(term) between 2 and 40),
  added_at timestamptz not null default now()
);
alter table public.moderation_terms enable row level security;
-- No policies: members can't read or change the list. Admins use the SQL editor; the check runs as definer.
revoke all on public.moderation_terms from anon, authenticated;

-- Lower case and undo common character swaps, so "Sh1t" and "$hit" are checked as "shit"
create or replace function public.moderation_normalize(p text) returns text
language sql immutable set search_path = public as $$
  select translate(lower(coalesce(p, '')), '0134@$5', 'oieaass');
$$;

create or replace function public.text_is_objectionable(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p, '') <> '' and exists (
    select 1 from public.moderation_terms m
    where public.moderation_normalize(p) ~ ('\m' || replace(m.term, ' ', '\s+') || 's?\M')
  );
$$;
revoke all on function public.text_is_objectionable(text) from public, anon, authenticated;

-- Trigger: TG_ARGV lists the text columns to check
create or replace function public.reject_objectionable_text() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  col text;
  v   text;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  foreach col in array tg_argv loop
    v := to_jsonb(new) ->> col;
    if tg_op = 'UPDATE' and v is not distinct from (to_jsonb(old) ->> col) then
      continue;
    end if;
    if public.text_is_objectionable(v) then
      raise exception using errcode = 'P0001',
        message = 'Please remove offensive language and try again.',
        hint = 'objectionable_content';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.reject_objectionable_text() from public, anon, authenticated;

drop trigger if exists tasks_content_filter on public.tasks;
create trigger tasks_content_filter
  before insert or update of title, description on public.tasks
  for each row execute function public.reject_objectionable_text('title', 'description');

drop trigger if exists messages_content_filter on public.messages;
create trigger messages_content_filter
  before insert or update of body on public.messages
  for each row execute function public.reject_objectionable_text('body');

drop trigger if exists profiles_content_filter on public.profiles;
create trigger profiles_content_filter
  before insert or update of name, bio, helper_bio on public.profiles
  for each row execute function public.reject_objectionable_text('name', 'bio', 'helper_bio');

-- Starting list: slurs and explicit terms. Kept short on purpose; add more from real reports.
insert into public.moderation_terms (term) values
  ('nigger'), ('nigga'), ('faggot'), ('fag'), ('retard'), ('retarded'), ('tranny'), ('chink'), ('gook'),
  ('spic'), ('kike'), ('wetback'), ('beaner'), ('paki'), ('raghead'), ('towelhead'), ('dyke'),
  ('fuck'), ('fucking'), ('fucker'), ('fucked'), ('motherfucker'), ('shit'), ('bullshit'), ('cunt'),
  ('bitch'), ('whore'), ('slut'), ('porn'), ('porno'), ('blowjob'), ('handjob'), ('nudes'),
  ('rape'), ('rapist'), ('onlyfans'), ('kill yourself'), ('kys')
on conflict (term) do nothing;

-- Undo:
--   drop trigger if exists tasks_content_filter on public.tasks;
--   drop trigger if exists messages_content_filter on public.messages;
--   drop trigger if exists profiles_content_filter on public.profiles;
--   drop function if exists public.reject_objectionable_text();
--   drop function if exists public.text_is_objectionable(text);
--   drop function if exists public.moderation_normalize(text);
--   drop table if exists public.moderation_terms;
