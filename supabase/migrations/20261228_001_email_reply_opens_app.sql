-- NOT APPLIED YET. For Roman's review first (yoodle-docs #114, step 4).
-- Unread-message emails: "Reply" and "Open the chat" use https://yoodle.ca/chat/?task_id=…&conv_id=…, which opens the Yoodle app on phones
-- that have it. Only the three links in send_unread_message_emails() change; the rest of the function stays exactly as it is now.
--
-- Run it only when all of these are done, or people land on the map or a missing page instead of their chat:
--   1. yoodle.ca/chat/ and yoodle.ca/.well-known/apple-app-site-association with /chat/ are live
--   2. the live update with chatAppLink() (js/session.js) has gone to everyone
--   3. click tracking is off in Resend for these emails (it replaces the link with one on another domain)
do $$
declare
  f constant regprocedure := 'public.send_unread_message_emails()'::regprocedure;
  a constant text := 'https://yoodle.ca/?task_id=';
  b constant text := 'https://yoodle.ca/chat/?task_id=';
  d text := pg_get_functiondef(f);
  n int := (length(d) - length(replace(d, a, ''))) / length(a);
begin
  if n <> 3 then raise exception 'Expected 3 chat links in send_unread_message_emails(), found %. Changed since 28 Dec 2026? Nothing was changed.', n; end if;
  execute replace(d, a, b);
end $$;

-- Rollback: the same block with a and b swapped.
