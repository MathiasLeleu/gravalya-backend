BEGIN;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS email_verified BOOLEAN
        NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS email_verification_token_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS email_verification_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pending_email VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS users_pending_email_unique_idx
    ON public.users (LOWER(pending_email))
    WHERE pending_email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_verification_token_hash_unique_idx
    ON public.users (email_verification_token_hash)
    WHERE email_verification_token_hash IS NOT NULL;

COMMIT;