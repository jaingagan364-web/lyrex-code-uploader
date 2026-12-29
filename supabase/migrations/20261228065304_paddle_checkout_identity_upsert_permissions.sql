-- PostgREST upsert performs an UPDATE of every supplied column on conflict.
-- The authenticated checkout endpoint upserts email_hmac, user_id, and expires_at.
-- The initial ownership migration granted UPDATE only on expires_at, causing
-- SQLSTATE 42501 when an intent already existed or the request was retried.
-- Keep the grant limited to the exact three columns submitted by that upsert.
grant update (email_hmac, user_id, expires_at)
  on table public.paddle_checkout_identity_intents
  to service_role;
