-- Account deletion: also remove the member's Yoodi chat threads and the rows that point at them without a foreign key.
-- 1 Dec 2026 (Rhea). Apple guideline 5.1.1(v): deleting an account in the app must delete the account's data.
--
-- What delete_my_account() already removed (live since before Nov 2026, unchanged below): their jobs, messages,
-- conversations, ratings, referrals, then auth.users, which cascades the profile and every table linked to it with
-- ON DELETE CASCADE (Yoodi drafts and sends, device signals, notifications, ready-to-work, Pro tables, tutor tables, ...).
--
-- What this adds:
--   1. Yoodi chat threads: the task is posted by the Yoodi account with the member as doer and keeps the member's helper
--      location. Before, the member was only cleared from it. Now the thread is deleted (cascades its messages).
--   2. Tables with a member column but no foreign key: renew_links, pro_credentials, subcontract_offers, web_hits.
--   3. Their OneSignal user, through pg_net like the push sends (sent only if the deletion commits).
--   4. One-time cleanup of Yoodi threads already left with no member by earlier deletions (2 on 1 Dec, no messages).
--
-- Kept on purpose (unlinked from the person, ON DELETE SET NULL): feedback, service_suggestions, landing_visits,
-- identity_payments (payment records), social_posts, friend_invites.claimed_by, tasks.private_for. moderation_log is
-- kept for safety records.
--
-- Not covered here (outside the database):
--   - Sign in with Apple token revocation: needs the Sign in with Apple key, to follow in an Edge Function.
--   - Halo's copy and question log: Halo's nightly ID check removes rows deleted here; the question log is Roman's
--     (yoodle-halo repo).
--
-- Run once in the Supabase SQL editor. Safe to re-run.

CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid   uuid := auth.uid();
  v_rated uuid[];
  v_id    uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  -- Protect the two admin/auto-reply accounts
  IF v_uid IN ('c89896db-b2ab-4c4c-88fa-650823e63303','efa6b2c4-74cd-4ff7-9ce1-488156ba69b2') THEN
    RAISE EXCEPTION 'This account cannot be deleted from the app';
  END IF;

  -- NEW: suspended accounts can't delete themselves (deleting would clear the suspension and free the email)
  IF EXISTS (SELECT 1 FROM public.suspended_users WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'Your account is suspended. Contact support@yoodle.ca.' USING ERRCODE = '42501';
  END IF;

  -- 29 Oct 2026: a paid Yoodle Pros plan must be cancelled first (Roman)
  IF public.pro_plan_blocks_delete(v_uid) THEN
    RAISE EXCEPTION 'You have a paid Yoodle Pros plan. Cancel it first on pro.yoodle.ca (Profile → Plans for Pros → Cancel plan), then you can delete your account. If a payment failed, deleting on pro.yoodle.ca cancels the plan for you.'
      USING ERRCODE = 'P0001', HINT = 'plan_active';
  END IF;

  -- People whose star rating must be recalculated afterwards
  SELECT coalesce(array_agg(DISTINCT r.rated_id), '{}') INTO v_rated
  FROM ratings r
  WHERE r.rated_id <> v_uid
    AND (r.rater_id = v_uid OR r.task_id IN (SELECT id FROM tasks WHERE poster_id = v_uid));

  -- 1 Dec 2026: their Yoodi chat threads. The thread's task belongs to the Yoodi account (poster) with the member as
  -- doer, and holds the member's helper location (lat / lng): delete it (cascades its conversation and messages)
  -- instead of letting the update below keep it with the doer cleared.
  DELETE FROM tasks
   WHERE type = 'yoodi_chat' AND poster_id = public.yoodi_account_id()
     AND (doer_id = v_uid OR claimer_id = v_uid);

  -- 1 Dec 2026: rows that point at the member without a foreign key, so nothing removed them before
  DELETE FROM renew_links        WHERE profile_id = v_uid;                      -- one-time renew / edit links
  DELETE FROM pro_credentials    WHERE profile_id = v_uid;                      -- licence, insurance, phone, business email
  DELETE FROM subcontract_offers WHERE profile_id = v_uid;
  DELETE FROM web_hits           WHERE user_id = v_uid OR viewer_id = v_uid;    -- (profile_id cascades)

  -- Other people's jobs this user was helping on (doer_id → auth.users and claimer_id → profiles are NO ACTION)
  UPDATE tasks SET status = 'cancelled', doer_id = NULL, claimer_id = NULL
   WHERE poster_id <> v_uid AND (doer_id = v_uid OR claimer_id = v_uid)
     AND status IN ('open','claimed') AND type IN ('help_offer','admin_note','yoodi_chat','support_chat');

  UPDATE tasks SET status = 'open', doer_id = NULL, claimer_id = NULL
   WHERE poster_id <> v_uid AND (doer_id = v_uid OR claimer_id = v_uid)
     AND status IN ('open','claimed') AND coalesce(type,'job') NOT IN ('help_offer','admin_note','yoodi_chat','support_chat');

  UPDATE tasks SET doer_id = NULL, claimer_id = NULL
   WHERE poster_id <> v_uid AND (doer_id = v_uid OR claimer_id = v_uid);

  -- Rows that would block the profile delete (NO ACTION links)
  DELETE FROM messages        WHERE sender_id = v_uid OR receiver_id = v_uid;
  DELETE FROM conversations   WHERE poster_id = v_uid OR applicant_id = v_uid;   -- cascades their messages
  DELETE FROM ratings         WHERE rater_id  = v_uid OR rated_id     = v_uid;
  DELETE FROM referrals       WHERE referrer_id = v_uid OR referred_id = v_uid;
  DELETE FROM business_events WHERE viewer_id = v_uid;

  -- Their own jobs (cascades applications, conversations, messages, ratings, acknowledgements on those jobs)
  DELETE FROM tasks WHERE poster_id = v_uid;

  -- 1 Dec 2026: their OneSignal user (push subscriptions on every device; external_id = profile id). Same key and
  -- headers as the push sends (Vault onesignal_rest_key). pg_net sends it only if this deletion commits.
  -- Never blocks the deletion: a pg_net problem only skips this step.
  BEGIN
    PERFORM net.http_delete(
      url     := 'https://api.onesignal.com/apps/258cf4ad-768d-4775-a8ce-4f79a5c2de04/users/by/external_id/' || v_uid::text,
      headers := public._onesignal_headers());
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'delete_my_account: OneSignal delete not queued: %', SQLERRM;
  END;

  -- Login account → cascades profiles → cascades applications, reports, blocks, acknowledgements
  DELETE FROM auth.users WHERE id = v_uid;

  -- Keep everyone else's stars correct
  FOREACH v_id IN ARRAY v_rated LOOP
    PERFORM update_profile_rating(v_id);
  END LOOP;

  RETURN json_build_object('ok', true);
END;
$function$;


-- Same grants as live: signed-in members and the service role only
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated, service_role;

-- 4. Yoodi threads left by earlier deletions (member already gone, doer cleared); messages and conversations cascade
delete from public.tasks
 where type = 'yoodi_chat' and poster_id = public.yoodi_account_id()
   and doer_id is null and claimer_id is null;
